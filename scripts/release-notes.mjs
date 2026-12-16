#!/usr/bin/env node
// Prints GitHub release notes. An official version gets its changelog section; a test
// build (X.Y.Z-ci.N) gets what identifies the build. Both say how to install and verify.
import process from 'node:process'

import { config, readRepoFile, versionCodeFor } from './android-tools.mjs'

const [version, sha256, size, previousTag, commit, runUrl] = process.argv.slice(2)
const verify = `### Verify
- SHA-256: \`${sha256}\`
- \`sha256sum -c contri-${/-ci\./.test(version) ? version : `v${version}`}-sha256.txt\`
- Signing certificate SHA-256: \`${config.signingCertSha256}\``

const testBuild = /^(\d+\.\d+\.\d+)-ci\.(\d+)$/.exec(version)
if (testBuild) {
  const [, next, build] = testBuild
  console.log(`## Contri ${version}

**This is an automatic CI build, not a stable release.** GitHub Actions made it from the latest code on \`main\`. It passed the automated checks, but nobody has approved it as an official version. GitHub may mark it "Latest" because it is the newest build.

**Want the official version?** Get [${previousTag}](${runUrl.replace(/\/actions\/.*$/, '')}/releases/tag/${previousTag}).

### Build
- Commit: ${commit}
- Build number: ${build} ([run](${runUrl}))
- Version: ${version} (versionCode ${versionCodeFor(next)})
- Package: \`${config.packageId}\`, Android debug build, ${Number(size).toLocaleString('en-US')} bytes

### Install
- It has the same signing certificate as ${previousTag}, so it installs over it and keeps your data.
- The official ${next} will install over this build.
- It uses the live Contri service, so changes you make in it are real.

${verify}`)
  process.exit(0)
}

const section = readRepoFile('CHANGELOG.md').split(/^## /m).find((part) => part.startsWith(`${version} `))
if (!section) throw new Error(`CHANGELOG.md has no section for ${version}.`)

const origin = runUrl
  ? `GitHub Actions built, signed and checked it from commit ${commit} in [this run](${runUrl}).`
  : "It was built and checked on the maintainer's computer, not by GitHub Actions."

console.log(`## Contri v${version}

${section.slice(section.indexOf('\n')).trim()}

### Install
- **\`Contri-App-v${version}.apk\` is the official build.** ${origin}
- Android debug build, \`${config.packageId}\`, version ${version} (versionCode ${versionCodeFor(version)}), ${Number(size).toLocaleString('en-US')} bytes.
- It has the same signing certificate as ${previousTag}, so it installs over it and keeps your data.
- Have a test build from before 1.5.0 with \`-ci\` in its version? Uninstall that first: it was signed with a different key.

${verify}`)
