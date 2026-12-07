import { Lock, PencilLine, Sparkles, Trash2, Wallet } from 'lucide-react'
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
        <p className="mt-0.5 text-sm text-dusk">The fewest payments that clear this trip.</p>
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
          <p className="mt-0.5 text-sm text-dusk">Who should receive and who should pay.</p>
          <div className="mt-4 space-y-2">
            {balances.map((entry) => (
              <div
                key={entry.uid}
                className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-3 sm:px-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <MemberAvatar member={membersMap[entry.uid] || { uid: entry.uid, name: entry.name }} label={`${entry.name || 'Member'} avatar`} name={entry.name} size="sm" src={membersMap[entry.uid]?.photoURL} uid={entry.uid} />
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-ink">{entry.name || 'Unknown member'}</p>
                    <p className="text-xs text-dusk">
                    Paid <span className="money">{formatCurrency(entry.paid, trip.currency)}</span> · Share <span className="money">{formatCurrency(entry.share, trip.currency)}</span>
                    </p>
                    {entry.advance ? <p className="text-xs text-dusk">Advance {formatCurrency(entry.advance, trip.currency)} · Remaining share {formatCurrency(entry.remainingContribution, trip.currency)}</p> : null}
                  </div>
                </div>
                <div className="flex-shrink-0 text-right">
                  <p className={`money font-display text-lg font-bold sm:text-xl ${entry.net > 0 ? 'text-positive' : entry.net < 0 ? 'text-negative' : 'text-dusk'}`}>
                    {formatCurrency(entry.net, trip.currency)}
                  </p>
                  <p className="text-[11px] font-medium text-dusk">{entry.net > 0 ? 'Gets back' : entry.net < 0 ? 'Owes' : 'Settled'}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Record settlement */}
        <Card ref={formCardRef} className="scroll-mt-32">
          <h3 className="font-display text-lg font-semibold text-ink">{editingSettlementId ? 'Edit settlement' : 'Record settlement'}</h3>
          <p className="mt-0.5 text-sm text-dusk">Mark a payment as done.</p>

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
                <Sparkles aria-hidden="true" className="h-4 w-4" />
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
            <div className="mt-5 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-dusk">
              <Lock aria-hidden="true" className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
              <p>Only a trip admin or a member they authorize can record settlements. Ask an admin to mark payments, or to give you access in trip settings.</p>
            </div>
          )}
        </Card>
      </div>

      {/* History */}
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-lg font-semibold text-ink">Settlement history</h3>
            <p className="mt-0.5 text-sm text-dusk">Every payment already recorded.</p>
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
          <div className="mt-4 space-y-2">
            {filteredHistory.map((s) => (
              <div key={s.id} className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-3.5 py-3 sm:flex-row sm:items-center sm:px-4">
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <MemberAvatar member={membersMap[s.from] || { uid: s.from }} label={`${membersMap[s.from]?.name || 'Payer'} payer`} name={membersMap[s.from]?.name} size="sm" src={membersMap[s.from]?.photoURL} uid={s.from} />
                    <span className="max-w-[10rem] break-words text-sm font-semibold text-ink">{membersMap[s.from]?.name || 'Unknown member'}</span>
                    <span className="text-xs text-dusk">paid</span>
                    <MemberAvatar member={membersMap[s.to] || { uid: s.to }} label={`${membersMap[s.to]?.name || 'Receiver'} receiver`} name={membersMap[s.to]?.name} size="sm" src={membersMap[s.to]?.photoURL} uid={s.to} />
                    <span className="max-w-[10rem] break-words text-sm font-semibold text-ink">{membersMap[s.to]?.name || 'Unknown member'}</span>
                  </div>
                  <p className="mt-1.5 break-words text-xs text-dusk [overflow-wrap:anywhere]">
                    {formatDate(s.settledAt || s.createdAt || s.updatedAt)} · {(s.method || 'payment').toUpperCase()}
                    {s.note ? ` · ${s.note}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 sm:shrink-0 sm:justify-end">
                  <p className="money font-display text-xl font-bold text-ink">{formatCurrency(s.amount, trip.currency)}</p>
                  {canManage ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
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
                        type="button"
                        variant="ghost"
                      >
                        <PencilLine aria-hidden="true" className="h-4 w-4" /> Edit
                      </Button>
                      <Button aria-label="Delete settlement" onClick={() => onDelete(s)} size="sm" title="Delete settlement" type="button" variant="danger-ghost">
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <EmptyState compact description={filter === 'all' ? 'Payments show up here as soon as someone records or marks one paid.' : 'No payments recorded for this member yet.'} icon={Wallet} title={filter === 'all' ? 'No settlements yet' : 'Nothing for this member'} />
          </div>
        )}
      </Card>
    </div>
  )
}
