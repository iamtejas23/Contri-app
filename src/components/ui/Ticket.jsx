import { cn } from '../../lib/utils'

/**
 * Ticket-style surface with perforated side edges. Use it selectively for
 * money records (expenses, settlements, advances), not as a general card.
 * `accent` draws a thin status rail: positive | negative | violet | teal.
 */
export const Ticket = ({ as: Component = 'div', accent, featured = false, className, children, ...props }) => (
  <div className="ticket-shadow min-w-0">
    <Component
      className={cn('ticket', featured && 'ticket--featured', className)}
      data-accent={accent || undefined}
      {...props}
    >
      {children}
    </Component>
  </div>
)

export const TicketTear = ({ className }) => <div aria-hidden="true" className={cn('ticket__tear', className)} />

/** Decorative barcode drawn from the record id. Hidden from assistive tech. */
export const TicketBarcode = ({ value = '', className }) => {
  const source = String(value || 'contri')
  const bars = []
  for (let index = 0; index < 34; index += 1) {
    const code = source.charCodeAt(index % source.length) + index * 7
    bars.push({ width: (code % 3) + 1, gap: code % 5 === 0 })
  }
  return (
    <div aria-hidden="true" className={cn('ticket-barcode', className)}>
      {bars.map((bar, index) => (
        <span key={index} style={{ width: `${bar.width}px`, opacity: bar.gap ? 0.35 : 0.9 }} />
      ))}
    </div>
  )
}
