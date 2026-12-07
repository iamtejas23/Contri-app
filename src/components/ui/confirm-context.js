import { createContext, useContext } from 'react'

const fallbackConfirm = async ({ title, description } = {}) => (
  typeof window !== 'undefined' && typeof window.confirm === 'function'
    ? window.confirm([title, description].filter(Boolean).join('\n\n'))
    : false
)

export const ConfirmContext = createContext(fallbackConfirm)

/** Returns `confirm(options) => Promise<boolean>`; falls back to window.confirm outside the provider. */
export const useConfirm = () => useContext(ConfirmContext)
