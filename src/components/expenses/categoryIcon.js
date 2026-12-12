import { createElement } from 'react'
import { BedDouble, Fuel, Milestone, Package, Receipt, ShoppingBag, Ticket, TrainFront, UtensilsCrossed } from 'lucide-react'

// Presentation only: one line-icon per category, so the list never relies on emoji
// or per-category colour fills. Unknown categories fall back to a receipt.
const icons = {
  food: UtensilsCrossed,
  diesel: Fuel,
  petrol: Fuel,
  fuel: Fuel,
  toll: Milestone,
  hotel: BedDouble,
  stay: BedDouble,
  travel: TrainFront,
  transport: TrainFront,
  activity: Ticket,
  shopping: ShoppingBag,
  other: Package,
}

export const getCategoryIcon = (category = '') => icons[String(category).trim().toLowerCase()] || Receipt

/** Stable component wrapper so callers never pick a component type during render. */
export const CategoryIcon = ({ category, ...props }) => createElement(getCategoryIcon(category), props)
