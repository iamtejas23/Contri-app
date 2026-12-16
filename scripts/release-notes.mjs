#!/usr/bin/env node
// Prints GitHub release notes: this version's changelog section plus how to install and verify.
import process from 'node:process'

import { config, readRepoFile, versionCodeFor } from './android-tools.mjs'

const [version, sha256, size, previousTag, commit, runUrl] = process.argv.slice(2)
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

### Verify
- SHA-256: \`${sha256}\`
- \`sha256sum -c contri-v${version}-sha256.txt\`
- Signing certificate SHA-256: \`${config.signingCertSha256}\``)
