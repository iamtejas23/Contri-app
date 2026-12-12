import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'

import { getCategoryMeta } from '../../lib/categories'
import { currencySymbol, formatCurrency } from '../../lib/currency'
import { getCurrencyFractionDigits } from '../../lib/money.js'
import { buildSplitAmongPayload, resolveSplitAmounts, validateSplitConfig } from '../../lib/splits'
import { getDisplayName } from '../../lib/utils'
import { ReceiptScanButton } from './ReceiptScanButton'
import { usePresence } from '../ui/presence'
import { useKeepFocusedFieldVisible } from '../../hooks/useKeepFocusedFieldVisible'
import { fieldClassName } from '../ui/Input'
import { MemberChip } from '../ui/MemberChip'
import { CategoryPicker } from './CategoryPicker'
import { Button } from '../ui/Button'
import { acquireBodyScrollLock } from '../../lib/bodyScrollLock.js'

const QUICK_AMOUNTS = [100, 200, 500, 1000]

const todayStamp = () => new Date().toISOString().slice(0, 10)

const clampDate = (trip) => {
  const today = todayStamp()
  if (trip?.startDate && today < trip.startDate) return trip.startDate
  if (trip?.endDate && today > trip.endDate) return trip.endDate
  return today
}

export const QuickAddSheet = ({
  open,
  onClose,
  onSubmit,
  onAdvanced,
  members = [],
  currency = 'INR',
  trip,
  currentUserId,
  canChoosePayer = false,
}) => {
  // Members record only what they paid themselves; admins may pick any member.
  const defaultPayer = members.some((member) => member.uid === currentUserId) || !canChoosePayer
    ? currentUserId || ''
    : members[0]?.uid || ''
  const payerOptions = canChoosePayer ? members : members.filter((member) => member.uid === currentUserId)
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('Food')
  const [title, setTitle] = useState('')
  const [paidBy, setPaidBy] = useState(defaultPayer)
  const [selectedIds, setSelectedIds] = useState(() => members.map((member) => member.uid))
  const [loading, setLoading] = useState(false)
  const submitLock = useRef(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose }, [onClose])

  useEffect(() => {
    if (!open) return undefined
    const releaseScrollLock = acquireBodyScrollLock()
    const onEscape = (event) => { if (event.key === 'Escape') onCloseRef.current?.() }
    window.addEventListener('keydown', onEscape)
    return () => {
      releaseScrollLock()
      window.removeEventListener('keydown', onEscape)
    }
  }, [open])

  const symbol = currencySymbol(currency)
  const preview = useMemo(
    () =>
      resolveSplitAmounts({
        amount,
        currency,
        splitMode: 'equal',
        splitAmong: buildSplitAmongPayload({
          splitMode: 'equal',
          selectedMemberIds: selectedIds,
          splitValues: {},
          currency,
        }),
      }),
    [amount, selectedIds, currency],
  )

  const panelRef = useRef(null)
  useKeepFocusedFieldVisible(panelRef, open)
  const { mounted, leaving } = usePresence(open)

  if (!mounted) return null

  const toggleMember = (uid) => {
    setSelectedIds((current) =>
      current.includes(uid) ? current.filter((item) => item !== uid) : [...current, uid],
    )
  }

  const buildValues = () => ({
    title: title.trim() || getCategoryMeta(category).label,
    amount,
    category,
    paidBy,
    date: clampDate(trip),
    note: '',
    splitMode: 'equal',
    receiptURL: '',
    splitAmong: buildSplitAmongPayload({
      splitMode: 'equal',
        currency,
      selectedMemberIds: selectedIds,
      splitValues: {},
    }),
  })

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (loading || submitLock.current) return
    const values = buildValues()
    const validation = validateSplitConfig({
      amount: values.amount,
      currency,
      splitMode: 'equal',
      selectedMemberIds: selectedIds,
      splitValues: {},
    })

    if (!validation.valid) {
      toast.error(validation.message)
      return
    }

    if (!paidBy) {
      toast.error('Choose who paid.')
      return
    }

    submitLock.current = true
    setLoading(true)
    try {
      await onSubmit(values)
      onClose()
    } catch {
      // Parent surfaces Firebase errors.
    } finally {
      submitLock.current = false
      setLoading(false)
    }
  }

  return createPortal((
    <div aria-hidden={leaving || undefined} className={`quick-add-backdrop ${leaving ? 'is-leaving' : ''} fixed inset-0 z-[60] flex items-end justify-center overflow-hidden overscroll-contain pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:items-center sm:p-4`}>
      <button aria-label="Close add expense" className="absolute inset-0" onClick={onClose} type="button" />
      <form
        ref={panelRef}
        inert={leaving ? '' : undefined}
        className={`quick-add-panel animate-sheet ${leaving ? 'is-leaving' : ''} relative flex w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-surface shadow-float sm:rounded-3xl`}
        style={{ maxHeight: 'calc(var(--app-viewport-height, 100dvh) - env(safe-area-inset-top) - env(safe-area-inset-bottom))' }}
        onSubmit={handleSubmit}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">Add kharcha</h2>
          </div>
          <button
            aria-label="Close"
            className="-mr-2 flex h-11 w-11 flex-none items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-inset hover:text-ink"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-5 py-5">
          <label className="block">
            <span className="text-sm font-medium text-ink">Amount</span>
            <div className="mt-2 flex items-baseline gap-2 border-b-2 border-line-strong pb-2 transition-colors focus-within:border-brand">
              <span className="font-display text-3xl font-semibold text-brand">{symbol}</span>
              <input
                autoFocus
                className="w-full bg-transparent font-display text-4xl font-semibold text-ink outline-none placeholder:text-ink-3"
                inputMode="decimal"
                min="0"
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0"
                step={1 / (10 ** getCurrencyFractionDigits(currency))}
                type="number"
                value={amount}
              />
            </div>
          </label>

          <div className="scroll-row">
            {QUICK_AMOUNTS.map((value) => (
              <button
                key={value}
                className="money min-h-11 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold text-ink transition hover:border-brand/40 hover:text-brand"
                onClick={() => setAmount(String(value))}
                type="button"
              >
                {formatCurrency(value, currency).replace(/\.00$/, '')}
              </button>
            ))}
          </div>

          <div>
            <p className="text-sm font-medium text-ink">Category</p>
            <CategoryPicker className="mt-2" onChange={setCategory} value={category} />
          </div>

          <label className="block">
            <span className="text-sm font-medium text-ink">What was it?</span>
            <input
              className={`${fieldClassName} mt-2`}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={getCategoryMeta(category).label}
              value={title}
            />
          </label>

          <div>
            <p className="text-sm font-medium text-ink">Paid by</p>
            <div className="mt-2 flex gap-2 overflow-x-auto scrollbar-none">
              {payerOptions.map((member) => (
                <MemberChip
                  key={member.uid}
                  label={member.uid === currentUserId ? 'You' : member.name || 'Member'}
                  member={member}
                  onClick={() => setPaidBy(member.uid)}
                  selected={paidBy === member.uid}
                />
              ))}
            </div>
            {!canChoosePayer ? <p className="mt-1.5 text-xs text-ink-2">Only trip admins can record a payment for someone else.</p> : null}
          </div>

          <div>
            <p className="text-sm font-medium text-ink">Split equally with</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {members.map((member) => {
                const active = selectedIds.includes(member.uid)
                return (
                  <MemberChip
                    key={member.uid}
                    label={member.uid === currentUserId ? 'You' : member.name || 'Member'}
                    member={member}
                    onClick={() => toggleMember(member.uid)}
                    selected={active}
                  />
                )
              })}
            </div>
          </div>

          <ReceiptScanButton
            currency={currency}
            onResult={(parsed) => {
              if (parsed.amount) setAmount(parsed.amount)
              if (parsed.title && !title) setTitle(parsed.title)
            }}
          />

          {preview.length ? (
            <p className="text-sm text-ink-2">
              Each person:{' '}
              <span className="font-semibold text-ink">
                {formatCurrency(preview[0]?.amount || 0, currency)}
              </span>
              {preview.length > 1 ? ` · ${preview.map((item) => getDisplayName(members.find((member) => member.uid === item.uid))).join(', ')}` : ''}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-line bg-surface px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button
            onClick={() => {
              onAdvanced(buildValues())
              onClose()
            }}
            type="button"
            variant="secondary"
          >
            More options
          </Button>
          <Button loading={loading} type="submit">
            Save
          </Button>
        </div>
      </form>
    </div>
  ), document.body)
}
