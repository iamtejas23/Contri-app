#!/usr/bin/env node
// Fails unless every version reference in the repository is the given X.Y.Z.
import process from 'node:process'

import { versionCodeFor, versionReferences } from './android-tools.mjs'

const version = process.argv[2]
const { versionCode, ...names } = versionReferences()
const wrong = Object.entries(names).filter(([, value]) => value !== version).map(([place, value]) => `${place} says ${value}`)
if (versionCode !== versionCodeFor(version)) wrong.push(`build.gradle versionCode is ${versionCode}, expected ${versionCodeFor(version)}`)
if (wrong.length) {
  console.error(`Not ready for ${version}:\n- ${wrong.join('\n- ')}`)
  process.exit(1)
}
console.log(`Version ${version} (versionCode ${versionCode}) matches everywhere.`)
