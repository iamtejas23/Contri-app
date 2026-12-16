import { CURRENCIES } from './constants.js'
import { formatCurrency, getCurrencyFractionDigits } from './money.js'

export { formatCurrency, getCurrencyFractionDigits }

export const getCurrencyMeta = (code = 'INR') =>
  CURRENCIES.find((currency) => currency.code === code) || CURRENCIES[0]

/** Trips saved before currencies existed have none, and have always been shown in INR. */
export const getTripCurrency = (trip) => trip?.currency || 'INR'

export const currencySymbol = (currency = 'INR') => {
  const sample = formatCurrency(0, currency)
  return sample.replace(/[0\s.,]/g, '') || currency
}
