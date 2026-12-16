// Shared by the release checks: pinned versions and where the Android SDK lives.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const readRepoFile = (path) => readFileSync(join(ROOT, path), 'utf8')
export const config = JSON.parse(readRepoFile('scripts/release-config.json'))

export const run = (command, args) => execFileSync(command, args, {
  encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
})

/** The SDK Gradle uses: local.properties first, then the environment. */
export const sdkRoot = () => {
  const local = join(ROOT, 'android/local.properties')
  const configured = existsSync(local) && /^sdk\.dir=(.+)$/m.exec(readFileSync(local, 'utf8'))?.[1].trim()
  const root = configured || process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
  if (!root) throw new Error('Android SDK not found. Set ANDROID_HOME.')
  return root
}
export const buildTool = (name) => join(sdkRoot(), 'build-tools', config.toolchain.buildTools, name)

/** Official versionCode: MAJOR*1e6 + MINOR*1e3 + PATCH + 1. Minor and patch stay below 1000. */
export const versionCodeFor = (version) => {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(version)
  if (!match) throw new Error(`"${version}" is not an X.Y.Z version.`)
  const code = Number(match[1]) * 1e6 + Number(match[2]) * 1e3 + Number(match[3]) + 1
  if (code > 2_100_000_000) throw new Error(`versionCode ${code} is above Android's limit.`)
  return code
}

/** Every place the version is written, so they cannot drift apart. */
export const versionReferences = () => {
  const gradle = readRepoFile('android/app/build.gradle')
  const lock = JSON.parse(readRepoFile('package-lock.json'))
  return {
    'package.json': JSON.parse(readRepoFile('package.json')).version,
    'package-lock.json': lock.version,
    'package-lock.json root package': lock.packages[''].version,
    'build.gradle versionName': /CONTRI_VERSION_NAME'\) \?: '([^']+)'/.exec(gradle)?.[1],
    'CHANGELOG.md': /^## (\S+)/m.exec(readRepoFile('CHANGELOG.md'))?.[1],
    versionCode: Number(/CONTRI_VERSION_CODE'\) \?: '(\d+)'/.exec(gradle)?.[1]),
  }
}
