#!/usr/bin/env node
// Turns GitHub Actions secrets into the files an official Android build needs.
// Fails by naming what is wrong. Values never reach the log.
//
//   node scripts/ci-config.mjs preflight        every secret is set (reads HAS_<NAME>=true)
//   node scripts/ci-config.mjs app              writes .env and android/app/google-services.json
//   node scripts/ci-config.mjs signing <file>   writes the keystore after checking its certificate
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { config, ROOT } from './android-tools.mjs'

export const APP_SECRETS = ['ANDROID_WEB_ENV_BASE64', 'ANDROID_GOOGLE_SERVICES_BASE64']
export const SIGNING_SECRETS = ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']

export const missing = (names, isSet) => names.filter((name) => !isSet(name))

export const decode = (name, value) => {
  const text = String(value || '').replace(/\s/g, '')
  if (!text || text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw new Error(`${name} is not valid base64.`)
  return Buffer.from(text, 'base64')
}

/** Reads NAME=value lines the way Vite does for the simple values this app uses. */
export const parseWebEnv = (text) => Object.fromEntries(text.split(/\r?\n/)
  .filter((line) => line.trim() && !line.trim().startsWith('#'))
  .map((line) => {
    const at = line.indexOf('=')
    return [line.slice(0, at < 0 ? undefined : at).trim(), at < 0 ? '' : line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, '$2')]
  }))

export const REQUIRED_WEB_ENV = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_APP_ID', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']

const jwtRole = (token) => {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).role } catch { return undefined }
}

/** Everything in this file ends up readable inside the APK, so only public client settings may be in it. */
export const webEnvProblems = (env) => [
  ...Object.keys(env).filter((name) => !name.startsWith('VITE_')).map((name) => `${name} is not a VITE_ client setting`),
  ...REQUIRED_WEB_ENV.filter((name) => !env[name]).map((name) => `${name} is missing`),
  ...Object.entries(env).filter(([, value]) => /PRIVATE KEY|^sb_secret_/.test(value) || jwtRole(value) === 'service_role')
    .map(([name]) => `${name} holds a server credential`),
  ...(env.VITE_FIREBASE_EMULATOR_HOST ? ['VITE_FIREBASE_EMULATOR_HOST would point the app at an emulator'] : []),
]

export const androidClient = (services) => services?.client
  ?.find((client) => client.client_info?.android_client_info?.package_name === config.packageId)

export const servicesProblems = (services, env) => {
  if (services?.private_key || services?.type === 'service_account') return ['this is a service account, not google-services.json']
  const client = androidClient(services)
  if (!client) return [`there is no Android app ${config.packageId}`]
  const problems = []
  if (!client.client_info.mobilesdk_app_id) problems.push('the Android app ID is missing')
  if (services.project_info?.project_id !== env.VITE_FIREBASE_PROJECT_ID) problems.push('it belongs to another Firebase project than the web settings')
  return problems
}

/** SHA-256 of the certificate for one alias. The password travels in the environment, never in the arguments. */
export const keystoreCertificate = (file, { password, alias }) => {
  const der = execFileSync('keytool', ['-exportcert', '-keystore', file, '-alias', alias, '-storepass:env', 'CONTRI_STOREPASS'], {
    env: { ...process.env, CONTRI_STOREPASS: password }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  return createHash('sha256').update(der).digest('hex')
}

const refuse = (what, problems) => {
  if (problems.length) throw new Error(`${what}:\n- ${problems.join('\n- ')}`)
}

const commands = {
  preflight: (env) => {
    refuse('These GitHub Actions secrets are not set. Run scripts/setup-ci-secrets.sh on the maintainer\'s machine',
      missing([...APP_SECRETS, ...SIGNING_SECRETS], (name) => env[`HAS_${name}`] === 'true'))
    return 'All Android secrets are set.'
  },
  app: (env) => {
    refuse('Missing GitHub Actions secrets', missing(APP_SECRETS, (name) => env[name]))
    const webText = decode(APP_SECRETS[0], env[APP_SECRETS[0]]).toString('utf8')
    const web = parseWebEnv(webText)
    refuse(APP_SECRETS[0], webEnvProblems(web))
    const servicesText = decode(APP_SECRETS[1], env[APP_SECRETS[1]]).toString('utf8')
    let services
    try { services = JSON.parse(servicesText) } catch { throw new Error(`${APP_SECRETS[1]} is not JSON.`) }
    refuse(APP_SECRETS[1], servicesProblems(services, web))
    writeFileSync(join(ROOT, '.env'), webText, { mode: 0o600, flag: 'wx' })
    writeFileSync(join(ROOT, 'android/app/google-services.json'), servicesText, { mode: 0o600, flag: 'wx' })
    return 'App configuration written.'
  },
  signing: (env, file) => {
    if (!file) throw new Error('Usage: ci-config.mjs signing <file>')
    refuse('Missing GitHub Actions secrets', missing(SIGNING_SECRETS, (name) => env[name]))
    writeFileSync(file, decode('ANDROID_KEYSTORE_BASE64', env.ANDROID_KEYSTORE_BASE64), { mode: 0o600, flag: 'wx' })
    try {
      let certificate
      try {
        certificate = keystoreCertificate(file, { password: env.ANDROID_KEYSTORE_PASSWORD, alias: env.ANDROID_KEY_ALIAS })
      } catch { throw new Error('The keystore cannot be opened with ANDROID_KEYSTORE_PASSWORD and ANDROID_KEY_ALIAS.') }
      if (certificate !== config.signingCertSha256) throw new Error(`The signing certificate is ${certificate}, expected ${config.signingCertSha256}. Phones would refuse the update.`)
    } catch (error) {
      rmSync(file, { force: true })
      throw error
    }
    return `Signing certificate ${config.signingCertSha256} matches the official releases.`
  },
}

export const runCommand = (name, env, argument) => {
  if (!Object.hasOwn(commands, name)) throw new Error('Usage: ci-config.mjs preflight|app|signing <file>')
  return commands[name](env, argument)
}

export const readLocalConfig = () => ({
  env: parseWebEnv(readFileSync(join(ROOT, '.env'), 'utf8')),
  services: JSON.parse(readFileSync(join(ROOT, 'android/app/google-services.json'), 'utf8')),
})

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(runCommand(process.argv[2], process.env, process.argv[3]))
  } catch (error) {
    console.error(`REFUSED: ${error.message}`)
    process.exit(1)
  }
}
