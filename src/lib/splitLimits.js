// Firestore rules validate split entries by index (rules have no loops and may
// evaluate at most 1000 expressions per request), so the number of people one
// expense can be split between is capped. Exact-amount splits also sum every
// value and so carry a lower cap. The rule helpers are generated from these
// values by scripts/generate-split-rules.mjs.
export const MAX_SPLIT_ENTRIES = 50
export const MAX_EXACT_SPLIT_ENTRIES = 30
