import { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Link2 } from 'lucide-react'

import {
  DEFAULT_EXPENSE_FORM,
  SPLIT_MODES,
} from '../../lib/constants'
import { ReceiptScanButton } from './ReceiptScanButton'
import { formatCurrency } from '../../lib/currency'
import { formatDate, isDateOutsideRange, toDateStamp } from '../../lib/date'
import { fromMinorUnits, getCurrencyFractionDigits, toMinorUnits } from '../../lib/money.js'
import {
  buildSplitAmongPayload,
  getSelectedMemberIds,
  getSplitValueMap,
  resolveSplitAmounts,
  validateSplitConfig,
} from '../../lib/splits'
import { getDisplayName, isValidUrl } from '../../lib/utils'
import { Button } from '../ui/Button'
import { DatePicker } from '../ui/DatePicker'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'
import { MemberChip } from '../ui/MemberChip'
import { CategoryPicker } from './CategoryPicker'
import { ExternalAnchor } from '../ui/ExternalAnchor'
import { Textarea } from '../ui/Textarea'

const buildInitialForm = (members, initialExpense, trip, currentUserId, canChoosePayer) => ({
  ...DEFAULT_EXPENSE_FORM,
  ...initialExpense,
  // Only trip admins may record a payment on someone else's behalf; members
  // always record what they paid themselves (enforced by Firestore rules).
  paidBy: canChoosePayer
    ? initialExpense?.paidBy || members.find((member) => member.uid === currentUserId)?.uid || members[0]?.uid || ''
    : currentUserId || '',
  amount: initialExpense?.amount ? String(initialExpense.amount) : '',
  date: initialExpense?.date || trip?.startDate || toDateStamp(),
  receiptURL: initialExpense?.receiptURL || '',
})

export const ExpenseFormModal = ({
  open,
  onClose,
  onSubmit,
  members = [],
  currency,
  currentUserId,
  initialExpense,
  trip,
  canChoosePayer = false,
}) => {
  const [form, setForm] = useState(() => buildInitialForm(members, initialExpense, trip, currentUserId, canChoosePayer))
  const [selectedMemberIds, setSelectedMemberIds] = useState(() =>
    getSelectedMemberIds(members, initialExpense?.splitAmong || []),
  )
  const [splitValues, setSplitValues] = useState(() =>
    getSplitValueMap(members, initialExpense?.splitMode || 'equal', initialExpense?.splitAmong || []),
  )
  const [loading, setLoading] = useState(false)
  const submitLock = useRef(false)
  const currencyStep = 1 / (10 ** getCurrencyFractionDigits(currency))

  const previewSplit = useMemo(() => {
    const splitAmong = buildSplitAmongPayload({ splitMode: form.splitMode, selectedMemberIds, splitValues, currency })
    if (form.splitMode === 'exact') {
      return splitAmong.map((item) => ({ uid: item.uid, amount: fromMinorUnits(toMinorUnits(item.value, currency), currency) }))
    }
    return resolveSplitAmounts({ amount: form.amount, currency, splitMode: form.splitMode, splitAmong })
  },
    [form.amount, form.splitMode, selectedMemberIds, splitValues, currency],
  )
  const expenseMinor = toMinorUnits(form.amount, currency)
  const exactAssignedMinor = selectedMemberIds.reduce((sum, uid) => sum + toMinorUnits(splitValues[uid], currency), 0)
  const exactRemaining = fromMinorUnits(expenseMinor - exactAssignedMinor, currency)

  const handleChange = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  const toggleMember = (uid) => {
    setSelectedMemberIds((current) =>
      current.includes(uid) ? current.filter((item) => item !== uid) : [...current, uid],
    )
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (loading || submitLock.current) return

    if (!form.date) {
      toast.error('Choose an expense date.')
      return
    }

    const validation = validateSplitConfig({
      amount: form.amount,
      currency,
      splitMode: form.splitMode,
      selectedMemberIds,
      splitValues,
    })

    if (!validation.valid) {
      toast.error(validation.message)
      return
    }

    if (
      isDateOutsideRange(form.date, {
        min: trip?.startDate,
        max: trip?.endDate,
      })
    ) {
      toast.error('Expense date must fall within the trip dates.')
      return
    }

    if (!isValidUrl(form.receiptURL)) {
      toast.error('Add a valid receipt link that starts with http:// or https://.')
      return
    }

    submitLock.current = true
    setLoading(true)

    try {
      await onSubmit({
        ...form,
        splitAmong: buildSplitAmongPayload({
          splitMode: form.splitMode,
          selectedMemberIds,
          splitValues,
          currency,
        }),
      })
      onClose()
    } catch {
      // Parent/service layer already shows a toast for Firebase failures.
    } finally {
      submitLock.current = false
      setLoading(false)
    }
  }

  return (
    <Modal
      description="Track the bill, attach a receipt, and decide exactly who owes what."
      footer={(
        <div className="flex flex-wrap justify-end gap-3">
          <Button onClick={onClose} type="button" variant="secondary">
            Cancel
          </Button>
          <Button form="expense-form" loading={loading} type="submit">
            {initialExpense?.id ? 'Save changes' : 'Add expense'}
          </Button>
        </div>
      )}
      onClose={onClose}
      open={open}
      mobileFullScreen
      title={initialExpense?.id ? 'Edit expense' : 'Add expense'}
    >
      <form className="space-y-5" id="expense-form" onSubmit={handleSubmit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Title"
            name="title"
            onChange={handleChange}
            placeholder="Airport cab"
            required
            value={form.title}
          />
          <Input
            label="Amount"
            min="0"
            name="amount"
            onChange={handleChange}
            placeholder="2450"
            required
            inputMode="decimal"
            step={currencyStep}
            type="number"
            value={form.amount}
          />
        </div>

        <div className="space-y-2">
          <span className="text-sm font-medium text-ink">Category</span>
          <CategoryPicker onChange={(item) => setForm((current) => ({ ...current, category: item }))} value={form.category} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Select
              disabled={!canChoosePayer}
              label="Paid by"
              name="paidBy"
              onChange={handleChange}
              options={(canChoosePayer ? members : members.filter((member) => member.uid === currentUserId)).map((member) => ({
                value: member.uid,
                label: member.name,
              }))}
              value={form.paidBy}
            />
            {!canChoosePayer ? <p className="mt-1.5 text-xs text-ink-2">Only trip admins can record a payment for someone else.</p> : null}
          </div>
          <DatePicker
            hint={
              trip?.startDate && trip?.endDate
                ? `${formatDate(trip.startDate)} to ${formatDate(trip.endDate)}`
                : undefined
            }
            label="Date"
            max={trip?.endDate || undefined}
            min={trip?.startDate || undefined}
            name="date"
            onChange={handleChange}
            required
            value={form.date}
          />
        </div>

        <Textarea
          label="Note"
          name="note"
          onChange={handleChange}
          placeholder="Anything the group should remember?"
          value={form.note}
        />

        <div className="space-y-2">
          <span className="text-sm font-medium text-ink-2">Who is splitting this?</span>
          <div className="flex flex-wrap gap-2 rounded-2xl border border-line bg-inset/60 p-2.5">
            {members.map((member) => {
              const active = selectedMemberIds.includes(member.uid)
              return (
                <MemberChip
                  key={member.uid}
                  member={member}
                  onClick={() => toggleMember(member.uid)}
                  selected={active}
                />
              )
            })}
          </div>
        </div>

        <div className="space-y-3">
          <span className="text-sm font-medium text-ink-2">Split mode</span>
          <div aria-label="Split mode" className="grid grid-cols-2 gap-2" role="group">
            {SPLIT_MODES.map((mode) => {
              const active = form.splitMode === mode.value
              return (
                <button
                  aria-pressed={active}
                  key={mode.value}
                  className={`min-w-0 rounded-2xl border px-3 py-2.5 text-left transition ${
                    active ? 'border-brand bg-brand-tint ' : 'border-line bg-surface hover:border-line-strong'
                  }`}
                  onClick={() => setForm((current) => ({ ...current, splitMode: mode.value }))}
                  type="button"
                >
                  <p className={`text-sm font-semibold ${active ? 'text-brand' : 'text-ink'}`}>{mode.label}</p>
                  <p className="mt-0.5 text-xs leading-4 text-ink-2">{mode.helper}</p>
                </button>
              )
            })}
          </div>
        </div>

        {form.splitMode !== 'equal' ? (
          <div className="grid gap-3 rounded-2xl border border-line bg-inset/60 p-3 sm:grid-cols-2 sm:p-4">
            {members
              .filter((member) => selectedMemberIds.includes(member.uid))
              .map((member) => (
                <Input
                  key={member.uid}
                  label={`${member.name} ${
                    form.splitMode === 'percentage'
                      ? '(%)'
                      : form.splitMode === 'shares'
                        ? '(shares)'
                        : `(${currency})`
                  }`}
                  min="0"
                  inputMode="decimal"
                  onChange={(event) =>
                    setSplitValues((current) => ({
                      ...current,
                      [member.uid]: event.target.value,
                    }))
                  }
                  step={form.splitMode === 'exact' ? currencyStep : 0.01}
                  type="number"
                  value={splitValues[member.uid] || ''}
                />
              ))}
          </div>
        ) : null}

        <ReceiptScanButton
          currency={currency}
          onResult={(parsed) => {
            setForm((current) => ({
              ...current,
              amount: parsed.amount || current.amount,
              title: current.title || parsed.title,
            }))
          }}
        />

        <div className="rounded-2xl border border-dashed border-line-strong bg-inset/60 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-ink-2">
            <Link2 className="h-4 w-4" />
            Receipt link
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr,auto] sm:items-end">
            <Input
              hint="Existing external receipt links are still supported. For private image uploads, open the saved expense details."
              name="receiptURL"
              onChange={handleChange}
              placeholder="https://drive.google.com/file/d/..."
              type="url"
              value={form.receiptURL}
            />
            <ExternalAnchor
              className="inline-flex h-11 items-center justify-center rounded-full bg-surface px-5 text-sm font-medium text-ink ring-1 ring-ink/10 transition hover:bg-surface"
              href={form.receiptURL.trim()}
            >
              Open receipt
            </ExternalAnchor>
          </div>
        </div>

        {form.splitMode === 'exact' ? (
          <div aria-live="polite" className={`rounded-2xl border p-4 ${exactRemaining === 0 ? 'border-credit/30 bg-credit-tint/50' : 'border-warn/30 bg-warn-tint/50'}`}>
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-ink-2">Assigned {formatCurrency(fromMinorUnits(exactAssignedMinor, currency), currency)}</span>
              <span className={`font-semibold ${exactRemaining === 0 ? 'text-credit' : 'text-warn'}`}>
                {exactRemaining === 0 ? 'Fully allocated' : `${formatCurrency(Math.abs(exactRemaining), currency)} ${exactRemaining > 0 ? 'remaining' : 'over'}`}
              </span>
            </div>
          </div>
        ) : null}

        {previewSplit.length ? (
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-sm font-medium text-ink-2">Preview</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {previewSplit.map((item) => (
                <div
                  key={item.uid}
                  className="rounded-full bg-ink/5 px-3 py-2 text-sm text-ink-2"
                >
                  {getDisplayName(members.find((member) => member.uid === item.uid))}:{' '}
                  <span className="font-semibold text-ink">
                  {formatCurrency(item.amount, currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

      </form>
    </Modal>
  )
}
