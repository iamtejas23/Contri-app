/**
 * Tracks who is signed in and when the app may leave the start screen.
 *
 * The start screen waits only for the signed-in user's profile, which normally
 * comes from the device cache at once. The profile sync (refreshing the Google
 * account, the e-mail lookup and member photos) needs several network round
 * trips, so it runs alongside instead of holding the start screen.
 *
 * Every dependency is passed in so this runs without Firebase in tests.
 */
export const AUTH_RESTORE_TIMEOUT_MS = 6000

export const startAuthSession = ({
  subscribeAuth,
  syncProfile,
  subscribeProfile,
  onUser,
  onProfile,
  onLoading,
  onSignedOut,
  timeoutMs = AUTH_RESTORE_TIMEOUT_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) => {
  let unsubscribeProfile = () => {}
  let generation = 0
  let timer
  let hadUser = false

  // Never leave someone on the start screen if Firebase does not answer.
  const startFailsafe = () => {
    clearTimer(timer)
    timer = setTimer(() => onLoading(false), timeoutMs)
  }
  const finish = () => {
    clearTimer(timer)
    onLoading(false)
  }

  startFailsafe()

  const unsubscribeAuth = subscribeAuth((nextUser) => {
    const current = ++generation
    clearTimer(timer)
    unsubscribeProfile()
    unsubscribeProfile = () => {}
    onProfile(null)
    onLoading(true)

    if (!nextUser) {
      onUser(null)
      onLoading(false)
      if (hadUser) {
        hadUser = false
        onSignedOut()
      }
      return
    }

    hadUser = true
    onUser(nextUser)
    startFailsafe()

    // Errors are already shown to the person by the sync itself.
    Promise.resolve().then(() => syncProfile(nextUser)).catch(() => {})

    unsubscribeProfile = subscribeProfile(
      nextUser.uid,
      (profile) => {
        if (current !== generation) return
        onProfile(profile)
        finish()
      },
      () => {
        if (current !== generation) return
        onProfile(null)
        finish()
      },
    )
  })

  return () => {
    generation += 1
    clearTimer(timer)
    unsubscribeAuth()
    unsubscribeProfile()
  }
}
