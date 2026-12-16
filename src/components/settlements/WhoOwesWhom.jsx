import { ArrowRight, CheckCircle2, MessageCircle, Smartphone } from 'lucide-react'
import { useRef, useState } from 'react'
import toast from 'react-hot-toast'

import { formatCurrency } from '../../lib/currency'
import { buildPaymentMessage, openWhatsApp } from '../../lib/share'
import { buildUpiLink, openUpiPayment } from '../../lib/upi'
import { Button } from '../ui/Button'
import { MemberAvatar } from '../ui/MemberAvatar'
import { Ticket, TicketTear } from '../ui/Ticket'
import { staggerStyle, useFlip, useListPresence } from '../ui/listMotion'

const suggestionKey = (item) => `${item.from}-${item.to}-${item.amount}`

export const WhoOwesWhom = ({
  suggestions = [],
  membersMap = {},
  currency = 'INR',
  tripName = 'Trip',
  currentUserId,
  onMarkPaid,
}) => {
  const [pendingKey, setPendingKey] = useState('')
  const pendingRef = useRef(false)
  const rows = useListPresence(suggestions, suggestionKey)
  const listRef = useRef(null)
  useFlip(listRef, rows.map((row) => row.key))

  if (!suggestions.length) {
    return (
      <div className="settle-in rounded-xl border border-credit/30 bg-credit-tint/60 px-5 py-7 text-center" role="status">
        <CheckCircle2 aria-hidden="true" className="mx-auto h-8 w-8 text-credit" strokeWidth={1.75} />
        <p className="mt-2 font-display text-xl font-semibold text-ink">Sab clear hai.</p>
        <p className="mt-1 text-sm text-ink-2">Trip khatam. Hisab bhi khatam.</p>
      </div>
    )
  }

  return (
    <div ref={listRef} className="space-y-3">
      {rows.map(({ item, leaving }, index) => {
        const from = membersMap[item.from]
        const to = membersMap[item.to]
        const key = suggestionKey(item)
        const youPay = item.from === currentUserId
        const youReceive = item.to === currentUserId
        const canUpi = currency === 'INR' && Boolean(to?.upiId)
        const label = youPay
          ? `You pay ${to?.name || 'them'}`
          : youReceive
            ? `${from?.name || 'They'} pays you`
            : `${from?.name || 'Someone'} pays ${to?.name || 'someone'}`

        const shareText = buildPaymentMessage({
          fromName: from?.name || 'Someone',
          toName: to?.name || 'Someone',
          amount: item.amount,
          currency,
          upiId: to?.upiId,
          tripName,
        })

        return (
          <Ticket accent={youPay ? 'negative' : youReceive ? 'violet' : undefined} aria-hidden={leaving || undefined} as="article" className={`list-row ${leaving ? 'is-leaving-row' : ''}`} data-flip-key={key} inert={leaving ? '' : undefined} key={key} style={staggerStyle(index)}>
            <div className="ticket__body flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-sm px-2 py-0.5 text-2xs font-semibold ${youPay ? 'bg-debit-tint text-debit' : youReceive ? 'bg-credit-tint text-credit' : 'bg-inset text-ink-2'}`}>
                    {youPay ? 'You owe' : youReceive ? 'Owed to you' : 'Pending'}
                  </span>
                  <p className="min-w-0 truncate text-xs font-medium text-ink-2">{label}</p>
                </div>
                <div className="mt-2.5 flex min-w-0 items-center gap-2">
                  <span className="inline-flex min-w-0 flex-1 items-center gap-2">
                    <MemberAvatar label={`${from?.name || 'Unknown member'}, payer`} member={from || { uid: item.from }} name={from?.name || 'Unknown member'} size="sm" src={from?.photoURL} uid={item.from} />
                    <span className="min-w-0 truncate text-sm font-semibold text-ink" title={from?.name || 'Unknown member'}>{from?.name || 'Unknown member'}</span>
                  </span>
                  <ArrowRight aria-label="pays" className="h-4 w-4 flex-shrink-0 text-ink-2" />
                  <span className="inline-flex min-w-0 flex-1 items-center gap-2">
                    <MemberAvatar label={`${to?.name || 'Unknown member'}, receiver`} member={to || { uid: item.to }} name={to?.name || 'Unknown member'} size="sm" src={to?.photoURL} uid={item.to} />
                    <span className="min-w-0 truncate text-sm font-semibold text-ink" title={to?.name || 'Unknown member'}>{to?.name || 'Unknown member'}</span>
                  </span>
                </div>
              </div>
              <p className={`money font-display text-2xl font-semibold sm:text-right ${youPay ? 'text-debit' : youReceive ? 'text-credit' : 'text-ink'}`}>
                {formatCurrency(item.amount, currency)}
              </p>
            </div>

            <TicketTear />
            <div className="ticket__stub flex flex-wrap gap-2">
              {canUpi && (youPay || !currentUserId) ? (
                <Button
                  onClick={() => {
                    openUpiPayment(
                      buildUpiLink({
                        upiId: to.upiId,
                        name: to.name,
                        amount: item.amount,
                        note: `${tripName} settlement`,
                      }),
                    )
                    toast.success('Opening UPI. Mark it paid once the transfer lands.')
                  }}
                  size="sm"
                  type="button"
                >
                  <Smartphone aria-hidden="true" className="h-4 w-4" />
                  Pay with UPI
                </Button>
              ) : null}
              <Button
                onClick={() => openWhatsApp(shareText)}
                size="sm"
                type="button"
                variant="secondary"
              >
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
                WhatsApp
              </Button>
              {onMarkPaid ? (
                <Button
                  disabled={Boolean(pendingKey) && pendingKey !== key}
                  loading={pendingKey === key}
                  onClick={async () => {
                    if (pendingRef.current) return
                    pendingRef.current = true
                    setPendingKey(key)
                    try {
                      await onMarkPaid(item)
                    } catch {
                      // The service already said why.
                    } finally {
                      pendingRef.current = false
                      setPendingKey('')
                    }
                  }}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                  Mark paid
                </Button>
              ) : null}
            </div>
            {currency === 'INR' && !to?.upiId ? (
              <p className="ticket__stub -mt-1 pt-0 text-xs text-ink-2">
                {to?.name || 'They'} has no UPI ID yet. Ask on WhatsApp, or add yours in Profile.
              </p>
            ) : null}
          </Ticket>
        )
      })}
    </div>
  )
}
