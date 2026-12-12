import { cn } from '../../lib/utils'

/**
 * Perforated receipt surface. Only for money records (expense detail, settlements,
 * advances), never as a general card. `accent` is accepted for compatibility but no
 * longer draws a side rail: state is shown by the amount's ink and label.
 */
// eslint-disable-next-line no-unused-vars
export const Ticket = ({ as: Component = 'div', accent, featured = false, className, children, ...props }) => (
  <Component
    className={cn('ticket border border-line', featured && 'ticket--featured border-transparent', className)}
    {...props}
  >
    {children}
  </Component>
)

export const TicketTear = ({ className }) => <div aria-hidden="true" className={cn('ticket__tear', className)} />
