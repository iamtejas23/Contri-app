import { ArrowRight, ListChecks, CircleCheck, Lock, PencilLine, Trash2, Wallet } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'

import { WhoOwesWhom } from './WhoOwesWhom'

import { SETTLEMENT_METHODS } from '../../lib/constants'
import { formatCurrency } from '../../lib/currency'
import { formatDate, isDateOutsideRange, toDateValue } from '../../lib/date'
import { getCurrencyFractionDigits } from '../../lib/money.js'
import { validateSettlementForWrite } from '../../lib/financialValidation.js'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { DatePicker } from '../ui/DatePicker'
import { EmptyState } from '../ui/EmptyState'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { MemberAvatar } from '../ui/MemberAvatar'
import { Ticket, TicketTear } from '../ui/Ticket'
import { ticketRef } from '../../lib/ticket'
import { staggerStyle, useFlip, useListPresence } from '../ui/listMotion'

const settlementKey = (settlement) => settlement.id

const dateForInput = (value, fallback) => {
  const date = toDateValue(value)
  return date ? date.toISOString().slice(0, 10) : fallback
}

const buildInitialForm = (trip) => ({
  from: '',
  to: '',
  amount: '',
  method: 'upi',
  settledAt: trip?.endDate || trip?.startDate || new Date().toISOString().slice(0, 10),
  note: '',
})

export const SettlementPanel = ({
  trip, balances, suggestions, settlements, membersMap, members, onSubmit, onUpdate, onDelete,
  canManage = false, currentUserId,
}) => {
  const [form, setForm]     = useState(() => buildInitialForm(trip))
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(false)
  const [editingSettlementId, setEditingSettlementId] = useState('')
  const submitLock = useRef(false)
  const formCardRef = useRef(null)
  const currencyStep = 1 / (10 ** getCurrencyFractionDigits(trip.currency))

  const filteredHistory = useMemo(() => {
    if (filter === 'all') return settlements
    return settlements.filter((s) => s.from === filter || s.to === filter)
  }, [filter, settlements])
  const allSettlementIds = useMemo(() => settlements.map(settlementKey), [settlements])
  const historyRows = useListPresence(filteredHistory, settlementKey, { allKeys: allSettlementIds })
  const historyRef = useRef(null)
  useFlip(historyRef, historyRows.map((row) => row.key))

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (loading || submitLock.current) return
    const validation = validateSettlementForWrite({
      values: form,
      currency: trip.currency,
      memberIds: trip.memberIds || members.map((member) => member.uid),
    })
    if (!validation.valid) {
      toast.error(validation.message)
      return
    }
    if (!form.settledAt) {
      toast.error('Choose a settlement date.')
      return
    }
    if (isDateOutsideRange(form.settledAt, { min: trip?.startDate, max: trip?.endDate })) {
      toast.error('Settlement date must fall within the trip dates.')
      return
    }
    submitLock.current = true
    setLoading(true)
    try {
      if (editingSettlementId) await onUpdate(editingSettlementId, form)
      else await onSubmit(form)
      setEditingSettlementId('')
      setForm(buildInitialForm(trip))
    } catch {
      /* parent shows toast */
    } finally {
      submitLock.current = false
      setLoading(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-display text-lg font-semibold text-ink">Settlement suggestions</h3>
        <p className="mt-0.5 text-sm text-ink-2">The fewest payments that clear this trip.</p>
        <div className="mt-4">
          <WhoOwesWhom
            currency={trip.currency}
            currentUserId={currentUserId}
            membersMap={membersMap}
            onMarkPaid={canManage ? async (item) => {
              const today = new Date().toISOString().slice(0, 10)
              let settledAt = today
              if (trip?.startDate && settledAt < trip.startDate) settledAt = trip.startDate
              if (trip?.endDate && settledAt > trip.endDate) settledAt = trip.endDate
              await onSubmit({
                from: item.from,
                to: item.to,
                amount: String(item.amount),
                method: trip.currency === 'INR' ? 'upi' : 'online',
                settledAt,
                note: 'Marked from who owes whom',
              })
            } : undefined}
            suggestions={suggestions}
            tripName={trip.name}
          />
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.1fr,0.9fr]">
        {/* Current balances */}
        <Card>
          <h3 className="font-display text-lg font-semibold text-ink">Current balances</h3>
          <p className="mt-0.5 text-sm text-ink-2">Who should receive and who should pay.</p>
          <div className="-mx-4 mt-3 divide-y divide-line border-t border-line sm:-mx-5">
            {balances.map((entry) => (
              <div
                key={entry.uid}
                className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <MemberAvatar member={membersMap[entry.uid] || { uid: entry.uid, name: entry.name }} label={`${entry.name || 'Member'} avatar`} name={entry.name} size="sm" src={membersMap[entry.uid]?.photoURL} uid={entry.uid} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink" title={entry.name || 'Unknown member'}>{entry.name || 'Unknown member'}</p>
                    <p className="text-xs text-ink-2">
                    <span className="whitespace-nowrap">Paid <span className="money">{formatCurrency(entry.paid, trip.currency)}</span></span> · <span className="whitespace-nowrap">Share <span className="money">{formatCurrency(entry.share, trip.currency)}</span></span>
                    </p>
                    {entry.advance ? <p className="text-xs text-ink-2">Advance {formatCurrency(entry.advance, trip.currency)} · Remaining share {formatCurrency(entry.remainingContribution, trip.currency)}</p> : null}
                  </div>
                </div>
                <div className="flex-shrink-0 text-right">
                  <p className={`money font-display text-lg font-semibold ${entry.net > 0 ? 'text-credit' : entry.net < 0 ? 'text-debit' : 'text-ink-2'}`}>
                    {formatCurrency(entry.net, trip.currency)}
                  </p>
                  <p className={`text-2xs font-medium ${entry.net > 0 ? 'text-credit' : entry.net < 0 ? 'text-debit' : 'text-ink-2'}`}>{entry.net > 0 ? 'Gets back' : entry.net < 0 ? 'Owes' : 'Settled'}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Record settlement */}
        <Card ref={formCardRef} className="scroll-mt-32">
          <h3 className="font-display text-lg font-semibold text-ink">{editingSettlementId ? 'Edit settlement' : 'Record settlement'}</h3>
          <p className="mt-0.5 text-sm text-ink-2">Mark a payment as done.</p>

          {suggestions.length && canManage ? (
            <div className="mt-4">
              <Button
                size="sm"
                variant="subtle"
                onClick={() => {
                  const next = suggestions[0]
                  setForm((current) => ({
                    ...current,
                    from: next.from,
                    to: next.to,
                    amount: String(next.amount),
                  }))
                }}
                type="button"
              >
                <ListChecks aria-hidden="true" className="h-4 w-4" />
                Fill the next payment
              </Button>
            </div>
          ) : null}

          {canManage ? (
            <form className="mt-5 space-y-3" onSubmit={handleSubmit}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select
                  label="From"
                  onChange={(e) => setForm((c) => ({ ...c, from: e.target.value }))}
                  options={[{ value: '', label: 'Select payer' }, ...members.map((m) => ({ value: m.uid, label: m.name }))]}
                  value={form.from}
                />
                <Select
                  label="To"
                  onChange={(e) => setForm((c) => ({ ...c, to: e.target.value }))}
                  options={[{ value: '', label: 'Select receiver' }, ...members.map((m) => ({ value: m.uid, label: m.name }))]}
                  value={form.to}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Input label="Amount" inputMode="decimal" min="0" onChange={(e) => setForm((c) => ({ ...c, amount: e.target.value }))} required step={currencyStep} type="number" value={form.amount} />
                <Select label="Method" onChange={(e) => setForm((c) => ({ ...c, method: e.target.value }))} options={SETTLEMENT_METHODS} value={form.method} />
                <DatePicker
                  hint={trip?.startDate && trip?.endDate ? `${formatDate(trip.startDate)} – ${formatDate(trip.endDate)}` : undefined}
                  label="Date" max={trip?.endDate} min={trip?.startDate}
                  onChange={(e) => setForm((c) => ({ ...c, settledAt: e.target.value }))}
                  required value={form.settledAt}
                />
              </div>
              <Input label="Note" onChange={(e) => setForm((c) => ({ ...c, note: e.target.value }))} placeholder="UPI ref, cash handoff…" value={form.note} />
              <div className="flex flex-wrap gap-2">
                <Button loading={loading} type="submit">{editingSettlementId ? 'Save changes' : 'Record settlement'}</Button>
                {editingSettlementId ? (
                  <Button disabled={loading} onClick={() => { setEditingSettlementId(''); setForm(buildInitialForm(trip)) }} type="button" variant="secondary">
                    Cancel edit
                  </Button>
                ) : null}
              </div>
            </form>
          ) : (
            <div className="mt-5 flex items-start gap-3 rounded-2xl border border-line bg-inset/60 px-4 py-3.5 text-sm text-ink-2">
              <Lock aria-hidden="true" className="mt-0.5 h-4 w-4 flex-shrink-0 text-ink-3" />
              <p>Only a trip admin or a member they authorize can record settlements. Ask an admin to mark payments, or to give you access in trip settings.</p>
            </div>
          )}
        </Card>
      </div>

      {/* History */}
      <section aria-label="Settlement history">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-lg font-semibold text-ink">Settlement history</h3>
            <p className="mt-0.5 text-sm text-ink-2">Every payment already recorded.</p>
          </div>
          <div className="w-full sm:w-56">
            <Select
              aria-label="Filter settlement history by member"
              onChange={(e) => setFilter(e.target.value)}
              options={[{ value: 'all', label: 'All members' }, ...members.map((m) => ({ value: m.uid, label: m.name }))]}
              value={filter}
            />
          </div>
        </div>

        {filteredHistory.length ? (
          <div ref={historyRef} className="mt-4 space-y-3">
            {historyRows.map(({ item: s, leaving, isNew }, index) => {
              const fromName = membersMap[s.from]?.name || 'Unknown member'
              const toName = membersMap[s.to]?.name || 'Unknown member'
              const received = s.to === currentUserId
              const sent = s.from === currentUserId
              return (
                <Ticket
                  accent="positive"
                  aria-hidden={leaving || undefined}
                  as="article"
                  className={`list-row ${leaving ? 'is-leaving-row' : ''} ${isNew ? 'is-new' : ''}`}
                  data-flip-key={s.id}
                  inert={leaving ? '' : undefined}
                  key={s.id}
                  style={staggerStyle(index)}
                >
                  <div className="ticket__body flex min-w-0 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
                        <MemberAvatar member={membersMap[s.from] || { uid: s.from }} label={`${fromName} payer`} name={fromName} size="sm" src={membersMap[s.from]?.photoURL} uid={s.from} />
                        <span className="min-w-0 max-w-[9rem] break-words text-sm font-semibold text-ink [overflow-wrap:anywhere]">{sent ? 'You' : fromName}</span>
                        <ArrowRight aria-label="paid" className="h-3.5 w-3.5 flex-shrink-0 text-ink-3" />
                        <MemberAvatar member={membersMap[s.to] || { uid: s.to }} label={`${toName} receiver`} name={toName} size="sm" src={membersMap[s.to]?.photoURL} uid={s.to} />
                        <span className="min-w-0 max-w-[9rem] break-words text-sm font-semibold text-ink [overflow-wrap:anywhere]">{received ? 'You' : toName}</span>
                      </div>
                      {s.note ? <p className="mt-1.5 line-clamp-2 break-words text-xs text-ink-2 [overflow-wrap:anywhere]">“{s.note}”</p> : null}
                    </div>
                    <div className="flex-shrink-0 text-right">
                      <p className="money font-display text-lg font-semibold text-ink sm:text-xl">{formatCurrency(s.amount, trip.currency)}</p>
                      <span className="settle-badge mt-1 inline-flex items-center gap-1 rounded-sm bg-credit-tint px-2 py-0.5 text-2xs font-semibold text-credit">
                        <CircleCheck aria-hidden="true" className="h-3 w-3" />
                        {received ? 'Received' : 'Paid'}
                      </span>
                    </div>
                  </div>
                  <TicketTear />
                  <div className="ticket__stub flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <p className="receipt-mono min-w-0 truncate text-ink-2">
                      {formatDate(s.settledAt || s.createdAt || s.updatedAt, 'dd MMM yyyy')} · {(s.method || 'payment').toUpperCase()} · #{ticketRef(s.id)}
                    </p>
                    {canManage ? (
                      <div className="-mr-1.5 flex flex-shrink-0 gap-0.5">
                        <Button
                          aria-label="Edit settlement"
                          className="h-11 w-11 rounded-full px-0"
                          onClick={() => {
                            setEditingSettlementId(s.id)
                            setForm({
                              from: s.from || '',
                              to: s.to || '',
                              amount: String(s.amount ?? ''),
                              method: s.method || 'upi',
                              settledAt: dateForInput(s.settledAt || s.createdAt || s.updatedAt, buildInitialForm(trip).settledAt),
                              note: s.note || '',
                            })
                            formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }}
                          size="sm"
                          title="Edit settlement"
                          type="button"
                          variant="ghost"
                        >
                          <PencilLine aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button aria-label="Delete settlement" className="h-11 w-11 rounded-full px-0" onClick={() => onDelete(s)} size="sm" title="Delete settlement" type="button" variant="danger-ghost">
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </Ticket>
              )
            })}
          </div>
        ) : (
          <div className="mt-4">
            <EmptyState compact description={filter === 'all' ? 'Payments show up here as soon as someone records or marks one paid.' : 'No payments recorded for this member yet.'} icon={Wallet} title={filter === 'all' ? 'No settlements yet' : 'Nothing for this member'} />
          </div>
        )}
      </section>
    </div>
  )
}
