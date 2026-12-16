const normalize = (value) => {
  if (value === null || typeof value !== 'object') return value
  // Firestore Timestamps, whichever SDK instance created them.
  if (Number.isFinite(value.seconds) && Number.isFinite(value.nanoseconds)) return { $time: `${value.seconds}.${value.nanoseconds}` }
  if (Array.isArray(value)) return value.map(normalize)
  return Object.fromEntries(Object.keys(value).sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => [key, normalize(value[key])]))
}

/** Same text for the same stored expense; any edit or added receipt changes it. */
export const expenseFingerprint = (expense) => JSON.stringify(normalize({ ...expense, id: undefined }))
