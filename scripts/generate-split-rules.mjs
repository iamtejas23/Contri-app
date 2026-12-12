#!/usr/bin/env node
// Generates the expense split-validation helpers embedded in firestore.rules.
//
// Firestore rules have no loops and evaluate at most 1000 expressions per
// request, and a rule function re-evaluates its argument expression on every
// reference. Split entries are therefore read by index in blocks: full blocks
// skip per-index bounds checks, the last partial block checks bounds, and empty
// blocks are skipped with a single size test.
//
// Usage:
//   node scripts/generate-split-rules.mjs          # print the block
//   node scripts/generate-split-rules.mjs --write  # replace it in firestore.rules
// tests/expenseSecurity.rules.test.js fails if firestore.rules drifts from it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { MAX_EXACT_SPLIT_ENTRIES, MAX_SPLIT_ENTRIES } from '../src/lib/splitLimits.js'

export const SPLIT_RULES_BEGIN = '    // BEGIN GENERATED SPLIT RULES (scripts/generate-split-rules.mjs)'
export const SPLIT_RULES_END = '    // END GENERATED SPLIT RULES'

const BLOCK = 10

export const generateSplitRules = (maxEntries = MAX_SPLIT_ENTRIES, maxExactEntries = MAX_EXACT_SPLIT_ENTRIES) => {
  if (maxEntries % BLOCK !== 0 || maxExactEntries % BLOCK !== 0 || maxExactEntries > maxEntries) {
    throw new Error(`Split caps must be multiples of ${BLOCK}, with the exact cap no larger than the overall cap.`)
  }
  const blocks = [...Array(maxEntries / BLOCK).keys()]
  const exactBlocks = [...Array(maxExactEntries / BLOCK).keys()]
  const slots = [...Array(BLOCK).keys()]
  const at = (block, slot) => block * BLOCK + slot
  // A negative, NaN, infinite or non-number value makes math.sqrt (and so the
  // whole sum) fail closed; otherwise the term is the value (to float error).
  // One reference per value keeps the expression count low.
  const term = (index) => `math.pow(math.sqrt(l[${index}].value), 2)`

  const blockFunctions = blocks.map((block) => {
    const end = at(block, BLOCK)
    const partialUids = slots
      .map((slot) => `(l.size() > ${at(block, slot)} ? [l[${at(block, slot)}].uid] : [])`)
      .reduce((acc, cur, index) => (index ? `${acc}\n          .concat(${cur})` : cur))
    const fullSum = slots.map((slot) => term(at(block, slot))).join('\n          + ')
    const partialSum = slots
      .map((slot) => `(l.size() > ${at(block, slot)} ? ${term(at(block, slot))} : 0)`)
      .join('\n          + ')
    const uidFunction = [
      `    function splitUidBlock${block}(l) {`,
      `      return l.size() >= ${end}`,
      `        ? [${slots.map((slot) => `l[${at(block, slot)}].uid`).join(', ')}]`,
      `        : ${partialUids};`,
      '    }',
    ]
    const sumFunction = block < exactBlocks.length ? [
      '',
      `    function splitExactSumBlock${block}(l) {`,
      `      return l.size() >= ${end}`,
      `        ? ${fullSum}`,
      `        : ${partialSum};`,
      '    }',
    ] : []
    return [...uidFunction, ...sumFunction].join('\n')
  })

  const guarded = (name, empty, list = blocks) => list.map((block) => (
    block === 0 ? `${name}${block}(l)` : `(l.size() > ${at(block, 0)} ? ${name}${block}(l) : ${empty})`
  ))

  return [
    SPLIT_RULES_BEGIN,
    `    // Split entries are read in blocks of ${BLOCK}: up to MAX_SPLIT_ENTRIES (${maxEntries}),`,
    `    // or MAX_EXACT_SPLIT_ENTRIES (${maxExactEntries}) for exact amounts, which also sum every value.`,
    ...blockFunctions.flatMap((fn) => [fn, '']),
    '    function splitUids(l) {',
    `      return ${guarded('splitUidBlock', '[]').reduce((acc, cur, index) => (index ? `${acc}\n        .concat(${cur})` : cur))};`,
    '    }',
    '',
    '    function splitExactTotal(l) {',
    `      return ${guarded('splitExactSumBlock', '0', exactBlocks).join('\n        + ')};`,
    '    }',
    '',
    '    // Every split uid must be a distinct current member: intersecting with',
    '    // memberIds keeps one copy of each valid uid, so the size matches the entry',
    '    // count only without duplicates or outsiders. Exact splits must be',
    '    // non-negative numbers adding up to the amount (math.sqrt fails closed on',
    '    // negative, NaN, infinite or non-number values). Equal, percentage and share',
    '    // values are weights the app normalises (negative weights count as 0).',
    '    function isValidSplitField(l, memberIds, splitMode, amount) {',
    '      return l is list',
    '        && l.size() > 0',
    `        && l.size() <= ${maxEntries}`,
    '        && splitUids(l).toSet().intersection(memberIds.toSet()).size() == l.size()',
    `        && (splitMode != 'exact' || (l.size() <= ${maxExactEntries} && math.abs(splitExactTotal(l) - amount) < 0.01));`,
    '    }',
    SPLIT_RULES_END,
  ].join('\n')
}

export const replaceSplitRules = (rules, block = generateSplitRules()) => {
  const start = rules.indexOf(SPLIT_RULES_BEGIN)
  const end = rules.indexOf(SPLIT_RULES_END)
  if (start < 0 || end < start) throw new Error('Generated split rules markers not found in firestore.rules.')
  return rules.slice(0, start) + block + rules.slice(end + SPLIT_RULES_END.length)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) {
    const path = new URL('../firestore.rules', import.meta.url)
    writeFileSync(path, replaceSplitRules(readFileSync(path, 'utf8')))
  } else {
    process.stdout.write(`${generateSplitRules()}\n`)
  }
}
