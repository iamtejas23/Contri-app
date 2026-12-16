#!/usr/bin/env node
// Fails unless this machine has the exact toolchain in release-config.json.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

import { buildTool, config, readRepoFile, run, sdkRoot } from './android-tools.mjs'

const want = config.toolchain
const found = {
  node: process.versions.node,
  npm: run('npm', ['--version']).trim(),
  // Gradle prefers JAVA_HOME over the java on PATH, so check that one.
  jdk: /^\s*java\.version = (\S+)/m.exec(
    (() => {
      const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : 'java'
      return run('sh', ['-c', '"$0" -XshowSettings:properties -version 2>&1', java])
    })(),
  )?.[1],
  gradle: /gradle-([\d.]+)-/.exec(readRepoFile('android/gradle/wrapper/gradle-wrapper.properties'))?.[1],
  androidGradlePlugin: /com\.android\.tools\.build:gradle:([\d.]+)/.exec(readRepoFile('android/build.gradle'))?.[1],
  androidPlatform: existsSync(join(sdkRoot(), `platforms/android-${want.androidPlatform}/android.jar`)) ? want.androidPlatform : 'missing',
  buildTools: existsSync(buildTool('aapt2')) ? want.buildTools : 'missing',
}

let ok = true
for (const [name, expected] of Object.entries(want)) {
  // JDK vendors add a fourth number for repackaged builds (21.0.13.1).
  const matches = found[name] === expected || (name === 'jdk' && found.jdk?.startsWith(`${expected}.`))
  ok &&= matches
  console.log(`${matches ? 'ok  ' : 'FAIL'} ${name}: ${found[name]}${matches ? '' : ` (needs ${expected})`}`)
}
if (!ok) {
  console.error('This toolchain is not the verified one. See "Android APK releases" in README.md.')
  process.exit(1)
}
