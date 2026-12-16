import {
  AlertTriangle,
  Eraser,
  FileSpreadsheet,
  FileText,
  Link2,
  Map,
  MailPlus,
  MessageCircle,
  PencilLine,
  Plus,
  QrCode,
  Trash2,
  UserPlus,
  HandCoins,
  History,
  MapPinned,
  NotebookText,
  ReceiptText,
  Users,
  Wallet,
} from 'lucide-react'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import toast from 'react-hot-toast'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { ActivityFeed } from '../components/feed/ActivityFeed'
import { ExpenseFormModal } from '../components/expenses/ExpenseFormModal'
import { QueuedExpenses } from '../components/expenses/QueuedExpenses'
import { ExpenseList } from '../components/expenses/ExpenseList'
import { Presence } from '../components/ui/presence'
import { QuickAddSheet } from '../components/expenses/QuickAddSheet'
import { SettlementPanel } from '../components/settlements/SettlementPanel'
import { TripFormModal } from '../components/trips/TripFormModal'
import { ClearTripDataDialog } from '../components/trips/ClearTripDataDialog'
import { ReceiptViewPermissions } from '../components/trips/ReceiptViewPermissions'
import { TripInviteDialog } from '../components/trips/TripInviteDialog'
import { TripMembersIndicator } from '../components/trips/TripMembersIndicator'
import { AdvanceContributions } from '../components/trips/AdvanceContributions'
import { TripRoute } from '../components/trips/TripRoute'
import { TripMembersSection } from '../components/trips/TripMembersSection'
import { MemberAvatar } from '../components/ui/MemberAvatar'
import { Badge } from '../components/ui/Badge'
import { BudgetBar } from '../components/ui/BudgetBar'
import { Button } from '../components/ui/Button'
import { useConfirm } from '../components/ui/confirm-context'
import { Card } from '../components/ui/Card'
import { Switch } from '../components/ui/Switch'
import { EmptyState } from '../components/ui/EmptyState'
import { ErrorBoundary } from '../components/ui/ErrorBoundary'
import { ErrorState } from '../components/ui/ErrorState'
import { Input } from '../components/ui/Input'
import { DashboardSkeleton, TripActionsSkeleton, TripIdentitySkeleton, TripMembersSkeleton, TripTabSkeleton } from '../components/skeletons/TripSkeletons'
import { useAuth } from '../context/useAuth'
import { buildDashboardMetrics, buildMembersMap } from '../lib/balances'
import { formatCurrency } from '../lib/currency'
import { isDateOutsideRange } from '../lib/date'
import { validateSettlementForWrite } from '../lib/financialValidation.js'
import { canManageTripSettlements, isTripAdministrator } from '../lib/settlementPermissions.js'
import { buildHisabMessage, buildInviteMessage, openWhatsApp } from '../lib/share'
import { buildTripInviteLink } from '../lib/invites'
import { buildActor, copyToClipboard } from '../lib/utils'
import { useTripData } from '../hooks/useTripData'
import { useVisibleExpenses } from '../hooks/useExpenseDeletions'
import { useTripOutbox } from '../hooks/useExpenseOutbox'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { createExpense, reviseQueuedExpense, updateExpense } from '../services/expenses'
import { requestExpenseDeletion } from '../services/expenseDeletions'
import { expenseOutbox } from '../services/expenseOutbox'
import { createSettlement, deleteSettlement, updateSettlement, updateSettlementManagementPermission } from '../services/settlements'
import { findUserByEmail } from '../services/users'
import { isVerifiedTripCreator } from '../lib/receiptPermissions'
import { recordTripAdvance, replaceTripAdvance, reverseTripAdvance } from '../services/advances'
import { deleteTrip, inviteMemberToTrip, updateReceiptUploadPermission, updateReceiptViewPermission, updateTrip, updateTripMemberRole } from '../services/trips'
import { clearTripDataFromDatabase } from '../services/clearTripData'
import { publishTripInvitationPreview } from '../services/tripInvitationPreview'
import { db } from '../firebase/config'

const loadDashboard = () => import('../components/dashboard/TripDashboard')
const TripDashboard = lazy(() => loadDashboard().then((module) => ({ default: module.TripDashboard })))

const tabs = [
  { value: 'overview', label: 'Hisab', icon: NotebookText },
  { value: 'expenses', label: 'Kharcha', icon: ReceiptText },
  { value: 'route', label: 'Route', icon: Map },
  { value: 'settlements', label: 'Settle', icon: HandCoins },
  { value: 'advances', label: 'Advance', icon: Wallet },
  { value: 'activity', label: 'Activity', icon: History },
  { value: 'settings', label: 'Group', icon: Users },
]
const EMPTY_MEMBERS = []

export const TripPage = () => {
  const { tripId } = useParams()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const targetExpenseId = searchParams.get('expenseId') || ''
  const { trip, expenses: savedExpenses, settlements, advances, activity, loading, notFound, error, retry } = useTripData(tripId)
  // What the trip looks like once pending deletions go through. `savedExpenses` is what the server holds.
  const expenses = useVisibleExpenses(tripId, savedExpenses)
  const { user, profile } = useAuth()
  const online = useOnlineStatus()
  const { queued, syncedIds } = useTripOutbox(tripId, savedExpenses)

  const [activeTabState, setActiveTabState] = useState('overview')
  const activeTab = tabs.some((tab) => tab.value === requestedTab) ? requestedTab : activeTabState
  const setActiveTab = (tab) => {
    setActiveTabState(tab)
    if (requestedTab || targetExpenseId) setSearchParams((current) => {
      current.delete('tab')
      current.delete('expenseId')
      return current
    }, { replace: true })
  }
  // Fetch the charts code alongside the trip records, so the two waits overlap.
  useEffect(() => {
    if (activeTab === 'overview') loadDashboard().catch(() => {})
  }, [activeTab])
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [showQuickAdd, setShowQuickAdd] = useState(false)
  const [pdfExporting, setPdfExporting] = useState(false)
  const [expensePrefill, setExpensePrefill] = useState(null)
  const [editingExpense, setEditingExpense] = useState(null)
  const [revisingEntry, setRevisingEntry] = useState(null)
  const [showTripModal, setShowTripModal] = useState(false)
  const [showClearTripData, setShowClearTripData] = useState(false)
  const [showInviteDialog, setShowInviteDialog] = useState(false)
  const [clearTripLoading, setClearTripLoading] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteLoading, setInviteLoading] = useState(false)
  const [receiptPermissionSaving, setReceiptPermissionSaving] = useState(false)
  const [receiptViewSavingUid, setReceiptViewSavingUid] = useState('')
  const [settlementPermissionSavingUid, setSettlementPermissionSavingUid] = useState('')
  const [advanceSaving, setAdvanceSaving] = useState(false)
  const settlementSubmitLock = useRef(false)
  const settlementMutationLock = useRef(false)

  const actor = buildActor(user, profile)
  const members = trip?.members ?? EMPTY_MEMBERS
  const displayMembers = useMemo(() => members.map((member) => (
    member.uid === user?.uid
      ? {
          ...member,
          name: profile?.name || user?.displayName || member.name,
          photoURL: profile?.photoURL || user?.photoURL || member.photoURL || '',
        }
      : member
  )), [members, profile?.name, profile?.photoURL, user?.displayName, user?.photoURL, user?.uid])

  const membersMap = useMemo(() => buildMembersMap(displayMembers), [displayMembers])
  const metrics = useMemo(
    () =>
      buildDashboardMetrics({
        trip,
        expenses,
        settlements,
        advances,
        currentUserId: user?.uid,
      }),
    [advances, expenses, settlements, trip, user?.uid],
  )
  const isAdmin = isTripAdministrator(trip, user?.uid)
  const canManageTrip = Boolean(isAdmin)
  const canManageAdvances = Boolean(canManageTrip && user?.uid && !user.isAnonymous)
  const settlementManagerIds = Array.isArray(trip?.settlementManagerIds) ? trip.settlementManagerIds : EMPTY_MEMBERS
  const receiptViewerIds = Array.isArray(trip?.receiptViewerIds) ? trip.receiptViewerIds : EMPTY_MEMBERS
  const canManageSettlements = canManageTripSettlements(trip, user?.uid)
  const canManageReceiptPermission = Boolean(canManageTrip && isVerifiedTripCreator(trip, user))
  const inviteOrigin = Capacitor.isNativePlatform()
    ? (import.meta.env.VITE_MOBILE_AUTH_URL || 'https://join.contri.cloudgrains.com')
    : 'https://join.contri.cloudgrains.com'
  const inviteLink = trip ? buildTripInviteLink(trip.id, inviteOrigin) : ''

  const handlePdfExport = async () => {
    if (pdfExporting) return
    setPdfExporting(true)
    try {
      const { exportTripSummaryPdf } = await import('../lib/exports')
      await exportTripSummaryPdf({
        trip,
        expenses,
        settlements,
        balances: metrics.balances,
        suggestions: metrics.suggestions,
        metrics,
        membersMap,
      })
    } catch (error) {
      // Closing the Android share sheet rejects with "Share canceled": not a failure.
      if (!/cancel/i.test(String(error?.message || ''))) toast.error('Could not create the PDF report. Try again.')
    } finally {
      setPdfExporting(false)
    }
  }

  const handleCsvExport = async () => {
    const { exportExpensesCsv } = await import('../lib/exports')
    await exportExpensesCsv({ trip, expenses, membersMap })
  }

  const handleCopyInvite = async () => {
    try {
      await publishTripInvitationPreview({ database: db, trip, tripId })
      await copyToClipboard(inviteLink)
      toast.success('Invite link copied.')
    } catch {
      toast.error('Could not prepare this invitation. Check your connection and try again.')
    }
  }

  const handleShareInvite = async () => {
    try {
      await publishTripInvitationPreview({ database: db, trip, tripId })
      await openWhatsApp(buildInviteMessage({ tripName: trip.name, inviteLink }))
    } catch {
      toast.error('Could not prepare this invitation. Check your connection and try again.')
    }
  }

  const handleShareHisab = () => {
    openWhatsApp(
      buildHisabMessage({
        trip,
        suggestions: metrics.suggestions,
        membersMap,
        totalSpent: metrics.totalSpent,
        budget: metrics.budget,
      }),
    )
  }

  const handleReceiptPermissionChange = async () => {
    if (!canManageReceiptPermission || receiptPermissionSaving) return
    const enabled = trip.allowMemberReceiptUploads !== true
    const action = enabled ? 'allow' : 'stop allowing'
    const detail = enabled
      ? 'Current non-guest members will be able to upload receipt images.'
      : 'Only the verified trip creator will be able to upload receipt images.'
    // Granting upload access is confirmed; turning it off is harmless and reversible.
    if (enabled && !(await confirm({
      title: 'Allow member receipt uploads?',
      description: `${action === 'allow' ? 'Allow' : 'Stop allowing'} trip members to upload receipts for “${trip.name}”.`,
      detail,
      confirmLabel: 'Allow uploads',
      tone: 'default',
    }))) return

    setReceiptPermissionSaving(true)
    try {
      await updateReceiptUploadPermission(tripId, enabled)
      toast.success(enabled ? 'Trip members can now upload receipts.' : 'Member receipt uploads are disabled.')
    } catch {
      toast.error('Receipt upload permissions were not changed. Check your connection and try again.')
    } finally {
      setReceiptPermissionSaving(false)
    }
  }

  const handleInviteMember = async (event) => {
    event.preventDefault()
    if (inviteLoading) return

    if (!canManageTrip) {
      toast.error('Only trip admins can invite members.')
      return
    }

    setInviteLoading(true)
    try {
      const invitedUser = await findUserByEmail(inviteEmail)

      if (!invitedUser) {
        toast.error('No Contri account found for that email. Ask them to sign in to the latest Contri app with Google, or share the invite link.')
        return
      }

      if (trip.memberIds.includes(invitedUser.uid)) {
        toast.error('That traveler is already in the trip.')
        return
      }

      await inviteMemberToTrip({ tripId: trip.id, member: invitedUser })
      toast.success('Member invited to the trip.')
      setInviteEmail('')
    } catch {
      toast.error('Could not invite this traveler. Check your connection and try again.')
    } finally {
      setInviteLoading(false)
    }
  }

  const handleTripUpdate = async (values) => {
    if (!canManageTrip) {
      toast.error('Only trip admins can edit trip details.')
      return
    }

    if (values.currency !== trip.currency && (savedExpenses.length || settlements.length)) {
      toast.error('Trip currency cannot be changed after financial records exist. Existing amounts have no saved conversion rate.')
      return false
    }

    await updateTrip(trip.id, values)
    toast.success('Trip updated.')
  }

  const handleTripDelete = async () => {
    if (!canManageTrip) {
      toast.error('Only trip admins can delete this trip.')
      return
    }

    if (!(await confirm({
      title: 'Delete this trip?',
      description: `“${trip.name}” and all of its expenses, settlements, and activity will be permanently deleted for every member.`,
      detail: 'This cannot be undone.',
      confirmLabel: 'Delete trip',
    }))) {
      return
    }

    await deleteTrip(trip.id)
    toast.success('Trip deleted.')
    navigate('/')
  }

  const handleClearTripData = async () => {
    if (!canManageAdvances || !user?.uid || clearTripLoading) return
    setClearTripLoading(true)
    try {
      const result = await clearTripDataFromDatabase({
        database: db,
        tripId: trip.id,
        uid: user.uid,
      })
      toast.success(`Trip data cleared. ${result.deletedCount} record(s) removed; trip members and settings remain.`)
      setShowClearTripData(false)
      return true
    } catch (error) {
      toast.error(error?.message || 'Trip data could not be fully cleared. Retry after checking your connection.')
      return false
    } finally {
      setClearTripLoading(false)
    }
  }

  const handleExpenseSubmit = async (values) => {
    if (editingExpense && !canManageTrip) {
      toast.error('Only trip admins can edit expenses.')
      return
    }

    if (editingExpense) {
      await updateExpense({
        tripId: trip.id,
        expenseId: editingExpense.id,
        values,
        actor,
        existingExpense: editingExpense,
        memberIds: trip.memberIds || members.map((member) => member.uid),
        currency: trip.currency,
      })
      toast.success('Expense updated.')
      setEditingExpense(null)
      return
    }

    if (revisingEntry) {
      await reviseQueuedExpense({
        opId: revisingEntry.opId,
        memberIds: trip.memberIds || members.map((member) => member.uid),
        currency: trip.currency,
        values,
        actor,
        canChoosePayer: isAdmin,
      })
      toast.success('Expense updated. Syncing again.')
      return
    }

    const { status, durable } = await createExpense({
      tripId: trip.id,
      tripName: trip.name,
      memberIds: trip.memberIds || members.map((member) => member.uid),
      currency: trip.currency,
      values,
      actor,
      canChoosePayer: isAdmin,
    })
    if (status === 'synced') toast.success('Expense added.')
    else toast(durable
      ? 'Saved on this device. It will sync when the connection is back.'
      : 'Not saved to the trip yet. Keep Contri open until it syncs.')
  }

  const handleQueuedRetry = async (entry) => {
    if (!online) {
      toast('You’re offline. This will sync when you’re back online.')
      return
    }
    try {
      await expenseOutbox.retry(entry.opId)
    } catch (retryError) {
      toast.error(retryError.message)
    }
  }

  const handleQueuedDiscard = async (entry) => {
    if (!(await confirm({
      title: 'Discard this expense?',
      description: `“${entry.values.title}” (${formatCurrency(entry.values.amount, entry.currency)}) will be removed from this device and will not be added to the trip.`,
      detail: entry.attempts ? 'If an earlier attempt already reached the trip, that copy stays there.' : undefined,
      confirmLabel: 'Discard',
    }))) return
    try {
      await expenseOutbox.discard(entry.opId)
      toast.success('Expense discarded.')
    } catch (discardError) {
      toast.error(discardError.message)
    }
  }

  const handleExpenseDelete = async (expense) => {
    if (!canManageTrip) {
      toast.error('Only trip admins can delete expenses.')
      return
    }

    if (!(await confirm({
      title: 'Delete expense?',
      description: `“${expense.title}” (${formatCurrency(expense.amount, trip.currency)}) will be removed and balances recalculated for everyone.`,
      confirmLabel: 'Delete expense',
    }))) {
      return
    }

    try {
      const { started, durable } = await requestExpenseDeletion({ tripId: trip.id, currency: trip.currency, expense, actor })
      if (!started) toast('This expense is already being deleted.')
      else if (!durable) toast('Keep Contri open until this is deleted. This device could not save the request.')
    } catch (deleteError) {
      toast.error(deleteError.message)
    }
  }

  const handleSettlementSubmit = async (values) => {
    if (!canManageSettlements) {
      toast.error('Only a trip admin or an authorized member can manage settlements.')
      return
    }
    if (settlementSubmitLock.current) return
    const tripMemberIds = trip.memberIds || members.map((member) => member.uid)
    const validation = validateSettlementForWrite({ values, currency: trip.currency, memberIds: tripMemberIds })
    if (!validation.valid) {
      toast.error(validation.message)
      return
    }

    if (
      isDateOutsideRange(values.settledAt, {
        min: trip.startDate,
        max: trip.endDate,
      })
    ) {
      toast.error('Settlement date must fall within the trip dates.')
      return
    }

    settlementSubmitLock.current = true
    try {
      await createSettlement({
        tripId: trip.id,
        values,
        actor,
        memberIds: tripMemberIds,
        currency: trip.currency,
      })
      toast.success('Settlement recorded.')
    } finally {
      settlementSubmitLock.current = false
    }
  }

  const handleSettlementUpdate = async (settlementId, values) => {
    if (!canManageSettlements || settlementMutationLock.current) return
    if (isDateOutsideRange(values.settledAt, { min: trip.startDate, max: trip.endDate })) {
      toast.error('Settlement date must fall within the trip dates.')
      return
    }
    settlementMutationLock.current = true
    try {
      await updateSettlement({
        tripId: trip.id,
        settlementId,
        values,
        actor,
        memberIds: trip.memberIds || members.map((member) => member.uid),
        currency: trip.currency,
      })
      toast.success('Settlement updated.')
    } finally {
      settlementMutationLock.current = false
    }
  }

  const handleSettlementDelete = async (settlement) => {
    if (!canManageSettlements || settlementMutationLock.current) return
    if (!(await confirm({
      title: 'Delete settlement?',
      description: `This ${formatCurrency(settlement.amount, trip.currency)} settlement will be removed from trip balances.`,
      confirmLabel: 'Delete settlement',
    }))) return
    settlementMutationLock.current = true
    try {
      await deleteSettlement({ tripId: trip.id, settlementId: settlement.id, actor })
      toast.success('Settlement deleted.')
    } finally {
      settlementMutationLock.current = false
    }
  }

  const handleSettlementPermissionChange = async (member) => {
    if (!canManageTrip || settlementPermissionSavingUid || !user?.uid) return
    if (member.uid === trip.createdBy || trip.adminIds?.includes(member.uid)) return
    const enabled = !settlementManagerIds.includes(member.uid)
    const verb = enabled ? 'Grant' : 'Revoke'
    if (enabled && !(await confirm({
      title: `${verb} settlement access?`,
      description: `${member.name || 'This member'} will be able to record, edit and remove settlement records.`,
      confirmLabel: 'Grant access',
      tone: 'default',
    }))) return
    setSettlementPermissionSavingUid(member.uid)
    try {
      await updateSettlementManagementPermission({
        tripId: trip.id,
        memberUid: member.uid,
        enabled,
        actorUid: user.uid,
      })
      toast.success(enabled ? `${member.name || 'Member'} can manage settlements.` : `Settlement access revoked for ${member.name || 'member'}.`)
    } catch {
      toast.error('Settlement permissions were not changed. Check your connection and admin access.')
    } finally {
      setSettlementPermissionSavingUid('')
    }
  }

  const handleReceiptViewChange = async (member) => {
    if (!canManageTrip || receiptViewSavingUid || !user?.uid) return
    if (member.uid === trip.createdBy || trip.adminIds?.includes(member.uid)) return
    const enabled = !receiptViewerIds.includes(member.uid)
    const verb = enabled ? 'Grant' : 'Revoke'
    if (enabled && !(await confirm({
      title: `${verb} receipt viewing?`,
      description: `${member.name || 'This member'} will be able to view receipt images in this trip.`,
      detail: 'This does not change who can upload receipts.',
      confirmLabel: 'Grant viewing',
      tone: 'default',
    }))) return
    setReceiptViewSavingUid(member.uid)
    try {
      await updateReceiptViewPermission({
        tripId: trip.id,
        memberUid: member.uid,
        enabled,
        actorUid: user.uid,
      })
      toast.success(enabled ? `${member.name || 'Member'} can view receipts.` : `Receipt viewing revoked for ${member.name || 'member'}.`)
    } catch {
      toast.error('Receipt viewing permissions were not changed. Check your connection and admin access.')
    } finally {
      setReceiptViewSavingUid('')
    }
  }

  const handleAdvanceRecord = async (values) => {
    if (!canManageAdvances || advanceSaving) throw new Error('Only a trip admin can record an advance.')
    setAdvanceSaving(true)
    try {
      await recordTripAdvance({
        tripId,
        actorUid: user.uid,
        memberIds: trip.memberIds || [],
        currency: trip.currency,
        values,
      })
      toast.success('Advance contribution recorded.')
    } finally {
      setAdvanceSaving(false)
    }
  }

  const handleAdvanceReverse = async (advance, { note } = {}) => {
    if (!canManageAdvances || advanceSaving) throw new Error('Only a trip admin can reverse an advance.')
    setAdvanceSaving(true)
    try {
      await reverseTripAdvance({ tripId, actorUid: user.uid, advance, note })
      toast.success('Advance reversal recorded.')
    } catch (error) {
      toast.error(error?.message || 'The advance reversal was not saved.')
      throw error
    } finally {
      setAdvanceSaving(false)
    }
  }

  const handleAdvanceReplace = async (advance, values) => {
    if (!canManageAdvances || advanceSaving) throw new Error('Only a trip admin can edit an advance.')
    setAdvanceSaving(true)
    try {
      await replaceTripAdvance({
        tripId,
        actorUid: user.uid,
        advance,
        memberIds: trip.memberIds || [],
        currency: trip.currency,
        values,
      })
      toast.success('Advance correction recorded.')
    } catch (error) {
      toast.error(error?.message || 'The advance contribution was not updated.')
      throw error
    } finally {
      setAdvanceSaving(false)
    }
  }

  const handleRoleChange = async (member, role) => {
    if (!canManageTrip) {
      toast.error('Only trip admins can manage roles.')
      return
    }

    const adminCount = trip.adminIds?.length || 0

    if (member.role === 'admin' && role !== 'admin' && adminCount <= 1) {
      toast.error('A trip needs at least one admin.')
      return
    }

    await updateTripMemberRole({
      tripId: trip.id,
      members,
      memberId: member.uid,
      role,
    })
    toast.success(`${member.name} is now ${role === 'admin' ? 'an admin' : 'a member'}.`)
  }

  if (error && !loading) {
    return (
      <ErrorState
        description={error}
        onRetry={retry}
        title={!online
          ? (trip ? 'You’re offline. Some trip data is missing' : 'You’re offline')
          : trip ? 'Some trip data did not load' : 'This trip did not load'}
        variant={online ? 'error' : 'offline'}
      />
    )
  }

  if (!loading && (notFound || !trip)) {
    return (
      <EmptyState
        actionLabel="Back to trips"
        description="This trip could not be found, or your account is not part of it yet."
        onAction={() => navigate('/')}
        title="Trip unavailable"
      />
    )
  }

  // The header and tabs need only the trip record, so they stay put while the rest loads.
  const tripHeader = (
    <Card className="overflow-hidden p-0">
      <div className="flex min-w-0 items-start gap-3 px-4 pb-3 pt-4 sm:items-center sm:gap-4 sm:px-6 sm:pt-5">
        {trip ? (
          <>
            <div className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-lg bg-inset">
              {trip.emoji === 'shivneri-fort' ? (
                <img alt="Shivneri Fort" className="h-11 w-11 object-contain" src="/shivneri-fort.png" />
              ) : (
                trip.emoji
                  ? <span aria-hidden="true" className="text-3xl leading-none">{trip.emoji}</span>
                  : <MapPinned aria-hidden="true" className="h-6 w-6 text-ink-3" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="break-words font-display text-2xl font-semibold tracking-[-0.01em] text-ink [overflow-wrap:anywhere]">{trip.name}</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge>{trip.currency}</Badge>
                {isAdmin ? <Badge dot tone="teal">Admin</Badge> : null}
              </div>
              {trip.description ? (
                <p className="mt-1.5 line-clamp-2 text-sm text-ink-2">{trip.description}</p>
              ) : null}
            </div>
          </>
        ) : <TripIdentitySkeleton />}
      </div>

      <div className="flex min-w-0 flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
        {trip ? <TripMembersIndicator members={displayMembers} maxVisible={5} size="regular" /> : <TripMembersSkeleton />}

        {loading ? <TripActionsSkeleton /> : (
          <div className="flex min-w-0 items-center gap-2">
            <Button className="flex-shrink-0" onClick={() => setShowQuickAdd(true)} size="sm" type="button">
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add kharcha
            </Button>
            <div aria-label="Trip actions" className="scroll-row scroll-fade min-w-0 flex-1 pr-4 sm:flex-none sm:pr-0 sm:[mask-image:none] sm:[-webkit-mask-image:none]" role="group">
              <Button onClick={handleShareHisab} size="sm" type="button" variant="secondary">
                <MessageCircle aria-hidden="true" className="h-4 w-4" />
                WhatsApp
              </Button>
              {canManageTrip ? (
                <Button onClick={handleShareInvite} size="sm" type="button" variant="secondary">
                  <Link2 aria-hidden="true" className="h-4 w-4" />
                  Invite
                </Button>
              ) : null}
              <Button loading={pdfExporting} onClick={handlePdfExport} size="sm" type="button" variant="secondary">
                {pdfExporting ? null : <FileText aria-hidden="true" className="h-4 w-4" />}
                PDF
              </Button>
              <Button onClick={handleCsvExport} size="sm" type="button" variant="secondary">
                <FileSpreadsheet aria-hidden="true" className="h-4 w-4" />
                CSV
              </Button>
              {canManageTrip ? (
                <Button onClick={() => setShowTripModal(true)} size="sm" type="button" variant="secondary">
                  <PencilLine aria-hidden="true" className="h-4 w-4" />
                  Edit
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </Card>
  )

  const tripTabs = (
    <div aria-label="Trip sections" className="segmented scroll-row sticky top-[calc(env(safe-area-inset-top)+4.0625rem)] z-20 -mx-4 bg-canvas px-2 sm:mx-0 sm:px-0" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          aria-selected={activeTab === tab.value}
          className="segmented__tab"
          id={`trip-tab-${tab.value}`}
          onClick={(event) => {
            setActiveTab(tab.value)
            event.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
          }}
          role="tab"
          type="button"
        >
          <tab.icon aria-hidden="true" className="h-[1.125rem] w-[1.125rem] shrink-0" />
          {tab.label}
        </button>
      ))}
    </div>
  )

  if (loading) {
    return (
      <div className="min-w-0 space-y-5 pb-16 sm:pb-0">
        {tripHeader}
        {tripTabs}
        <TripTabSkeleton
          canManage={canManageTrip}
          canSettle={trip ? canManageSettlements : undefined}
          hasBudget={Boolean(trip?.budget)}
          memberCount={members.length}
          tab={activeTab}
        />
      </div>
    )
  }

  return (
    <div className="min-w-0 space-y-5 pb-16 sm:pb-0">
      {tripHeader}
      {tripTabs}

      <div className="content-in">
        {activeTab === 'overview' ? (
          <div className="space-y-5">
            <BudgetBar budget={metrics.budget} currency={trip.currency} spent={metrics.totalSpent} />
            <ErrorBoundary title="Charts failed to load">
              <Suspense fallback={<DashboardSkeleton categoryCount={metrics.categoryData.length} empty={!metrics.totalSpent} memberCount={members.length} />}>
                <TripDashboard
                  metrics={metrics}
                  onAddExpense={() => setShowQuickAdd(true)}
                  trip={trip}
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        ) : null}

        {activeTab === 'expenses' ? (
          <div className="space-y-4">
          <QueuedExpenses
            entries={queued}
            membersMap={membersMap}
            onDiscard={handleQueuedDiscard}
            onEdit={(entry) => {
              setEditingExpense(null)
              setRevisingEntry(entry)
              // People who left the trip have no control in the form, so drop them here.
              setExpensePrefill({
                ...entry.values,
                paidBy: membersMap[entry.values.paidBy] ? entry.values.paidBy : user?.uid,
                splitAmong: entry.values.splitAmong.filter((item) => membersMap[item.uid]),
              })
              setShowExpenseModal(true)
            }}
            onRetry={handleQueuedRetry}
            online={online}
          />
          <ExpenseList
            syncedIds={syncedIds}
            activity={activity}
            trip={trip ? { ...trip, id: tripId } : null}
            currency={trip.currency}
            expenses={expenses}
            targetExpenseId={targetExpenseId}
            onDismissTarget={() => setSearchParams((current) => { current.delete('expenseId'); return current }, { replace: true })}
            membersMap={membersMap}
            currentUserId={user?.uid}
            currentUser={user}
            onCreate={() => setShowQuickAdd(true)}
            onDelete={handleExpenseDelete}
            onEdit={(expense) => {
              setEditingExpense(expense)
              setShowExpenseModal(true)
            }}
            canManage={canManageTrip}
          />
          </div>
        ) : null}

        {activeTab === 'route' ? (
          <TripRoute key={tripId} actorUid={user?.uid} canManage={canManageTrip} members={displayMembers} trip={trip} tripId={tripId} />
        ) : null}

        {activeTab === 'settlements' ? (
          <SettlementPanel
            key={canManageSettlements ? 'settlement-manager' : 'settlement-read-only'}
            balances={metrics.balances}
            members={displayMembers}
            membersMap={membersMap}
            onSubmit={handleSettlementSubmit}
            onUpdate={handleSettlementUpdate}
            onDelete={handleSettlementDelete}
            canManage={canManageSettlements}
            currentUserId={user?.uid}
            settlements={settlements}
            suggestions={metrics.suggestions}
            trip={trip}
          />
        ) : null}

        {activeTab === 'advances' ? (
          <AdvanceContributions
            advances={advances}
            balances={metrics.balances}
            canManage={canManageAdvances}
            members={displayMembers}
            onRecord={handleAdvanceRecord}
            onReplace={handleAdvanceReplace}
            onReverse={handleAdvanceReverse}
            saving={advanceSaving}
            trip={trip}
          />
        ) : null}

        {activeTab === 'activity' ? (
          <ActivityFeed activity={activity} currency={trip.currency} membersMap={membersMap} />
        ) : null}

        {activeTab === 'settings' ? (
          <div className="grid gap-6 xl:grid-cols-2">
            <TripMembersSection
              balances={metrics.balances}
              canManage={canManageTrip}
              currency={trip.currency}
              members={displayMembers}
              onRoleChange={handleRoleChange}
              settlementManagerIds={settlementManagerIds}
              trip={trip}
            />

            <Card>
              <h2 className="font-display text-lg font-semibold text-ink">Settlement permissions</h2>
              <p className="mt-1 text-sm text-ink-2">
                Trip admins can record, edit and remove settlement records. Access granted here does not give other trip-admin permissions.
              </p>
              <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
                {displayMembers.map((member) => {
                  const isSettlementAdmin = isTripAdministrator(trip, member.uid)
                  const isGranted = settlementManagerIds.includes(member.uid)
                  const isSaving = settlementPermissionSavingUid === member.uid
                  return (
                    <div key={member.uid} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <MemberAvatar member={member} name={member.name} size="sm" src={member.photoURL} uid={member.uid} />
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-ink [overflow-wrap:anywhere]">{member.name || 'Traveler'}</p>
                          <p className="text-xs text-ink-2">
                            {isSettlementAdmin ? 'Admin · settlement access always enabled' : isGranted ? 'Can manage settlements' : 'Read-only settlements'}
                          </p>
                        </div>
                      </div>
                      {canManageTrip && !isSettlementAdmin ? (
                        <Button
                          disabled={Boolean(settlementPermissionSavingUid)}
                          loading={isSaving}
                          onClick={() => handleSettlementPermissionChange(member)}
                          size="sm"
                          type="button"
                          className="min-h-11 shrink-0"
                          variant={isGranted ? 'secondary' : 'subtle'}
                        >
                          {isGranted ? 'Revoke access' : 'Grant access'}
                        </Button>
                      ) : null}
                    </div>
                  )
                })}
              </div>
              {!canManageTrip ? (
                <p className="mt-4 rounded-xl bg-inset/60 px-4 py-3 text-sm text-ink-2">
                  Only a trip admin can change who manages settlements.
                </p>
              ) : null}
            </Card>

            <Card>
              <div className={`flex min-w-0 gap-4 ${canManageReceiptPermission ? 'items-center justify-between' : 'flex-col sm:flex-row sm:items-center sm:justify-between'}`}>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-lg font-semibold text-ink">Receipt upload permissions</h2>
                  <p className="mt-1 text-sm text-ink-2">When enabled, members of this trip can attach receipt images to expenses.</p>
                  <p className="mt-1 text-xs text-ink-2">Guest accounts cannot upload receipts. Viewing is controlled separately below.</p>
                </div>
                {canManageReceiptPermission ? (
                  <Switch
                    checked={trip.allowMemberReceiptUploads === true}
                    label="Allow trip members to upload receipts"
                    loading={receiptPermissionSaving}
                    onChange={() => handleReceiptPermissionChange()}
                  />
                ) : (
                  <span className={`inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium ${trip.allowMemberReceiptUploads === true ? 'bg-credit-tint text-credit' : 'bg-inset/60 text-ink-2'}`}>
                    {trip.allowMemberReceiptUploads === true ? 'Members can upload receipts' : 'Only trip creator can upload'}
                  </span>
                )}
              </div>
            </Card>

            <ReceiptViewPermissions
              canManage={canManageTrip}
              members={displayMembers}
              onToggle={handleReceiptViewChange}
              savingUid={receiptViewSavingUid}
              trip={trip}
              viewerIds={receiptViewerIds}
            />

            <Card>
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand">
                  <UserPlus aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold leading-tight text-ink">Invite</h2>
                  <p className="text-sm text-ink-2">Add members and manage the trip.</p>
                </div>
              </div>

              {canManageTrip ? (
                <>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Button onClick={() => setShowInviteDialog(true)} size="sm" type="button" variant="secondary">
                      <QrCode className="h-4 w-4" /> Share QR
                    </Button>
                    <Button onClick={handleCopyInvite} size="sm" type="button" variant="secondary">
                      <Link2 className="h-4 w-4" />
                      Copy link
                    </Button>
                    <Button onClick={handleShareInvite} size="sm" type="button" variant="secondary">
                      <MessageCircle className="h-4 w-4" />
                      WhatsApp invite
                    </Button>
                  </div>

                  <form className="mt-5 space-y-3" onSubmit={handleInviteMember}>
                    <Input
                      label="Invite by email"
                      onChange={(e) => setInviteEmail(e.target.value)}
                    disabled={inviteLoading}
                      placeholder="friend@example.com"
                      type="email"
                      value={inviteEmail}
                    />
                    <Button loading={inviteLoading} size="sm" type="submit">
                      <MailPlus className="h-4 w-4" />
                      Send invite
                    </Button>
                  </form>

                  <section aria-labelledby="trip-danger-zone" className="mt-6 overflow-hidden rounded-2xl border border-debit/30">
                    <h3 className="flex items-center gap-2 border-b border-debit/30 bg-debit-tint px-4 py-2.5 text-sm font-semibold text-debit" id="trip-danger-zone">
                      <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                      Danger zone
                    </h3>
                    <div className="divide-y divide-line bg-surface">
                      {canManageAdvances ? (
                        <div className="flex min-w-0 flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-ink">Clear trip data</p>
                            <p className="mt-0.5 text-xs leading-5 text-ink-2">Removes trip records but keeps the trip, members, roles, invitations and settings.</p>
                          </div>
                          <Button className="w-full flex-none whitespace-nowrap sm:w-auto" onClick={() => setShowClearTripData(true)} size="sm" type="button" variant="danger-outline">
                            <Eraser aria-hidden="true" className="h-4 w-4" />
                            Clear trip data
                          </Button>
                        </div>
                      ) : null}
                      <div className="flex min-w-0 flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">Delete trip</p>
                          <p className="mt-0.5 text-xs leading-5 text-ink-2">Permanently deletes this trip for every member. This cannot be undone.</p>
                        </div>
                        <Button className="w-full flex-none whitespace-nowrap sm:w-auto" onClick={handleTripDelete} size="sm" type="button" variant="danger">
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                          Delete trip
                        </Button>
                      </div>
                    </div>
                  </section>
                </>
              ) : (
                <div className="mt-5 rounded-xl bg-inset/60 px-4 py-4 text-sm text-ink-2">
                  Only trip admins can invite members or delete the trip.
                </div>
              )}
            </Card>
          </div>
        ) : null}
      </div>

      <button
        className="trip-expense-fab fixed z-20 inline-flex h-14 items-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-on-brand shadow-float press hover:bg-brand/90 sm:hidden"
        onClick={() => setShowQuickAdd(true)}
        style={{
          bottom: 'calc(var(--app-bottom-nav-height, calc(4.5rem + env(safe-area-inset-bottom))) + 0.75rem)',
          right: 'max(1rem, env(safe-area-inset-right))',
        }}
        type="button"
      >
        <Plus aria-hidden="true" className="h-5 w-5" />
        Add kharcha
      </button>

      <Presence when={showQuickAdd}>
        <QuickAddSheet
          canChoosePayer={isAdmin}
          currency={trip.currency}
          currentUserId={user?.uid}
          members={displayMembers}
          onAdvanced={(values) => {
            setEditingExpense(null)
            setExpensePrefill(values)
            setShowExpenseModal(true)
          }}
          onClose={() => setShowQuickAdd(false)}
          onSubmit={handleExpenseSubmit}
          open={showQuickAdd}
          trip={trip}
        />
      </Presence>

      <Presence when={showExpenseModal}>
        <ExpenseFormModal
          canChoosePayer={isAdmin}
          currency={trip.currency}
          currentUserId={user?.uid}
          initialExpense={editingExpense || expensePrefill}
          members={displayMembers}
          onClose={() => {
            setShowExpenseModal(false)
            setEditingExpense(null)
            setRevisingEntry(null)
            setExpensePrefill(null)
          }}
          onSubmit={handleExpenseSubmit}
          open={showExpenseModal}
          trip={trip}
        />
      </Presence>

      <Presence when={showTripModal}>
        <TripFormModal
          currencyLocked={Boolean(savedExpenses.length || settlements.length)}
          initialValues={trip}
          onClose={() => setShowTripModal(false)}
          onSubmit={handleTripUpdate}
          open={showTripModal}
          submitLabel="Save trip"
          title="Edit trip"
        />
      </Presence>

      <ClearTripDataDialog
        loading={clearTripLoading}
        onClose={() => setShowClearTripData(false)}
        onConfirm={handleClearTripData}
        open={showClearTripData && canManageAdvances}
        tripName={trip.name}
      />
      <TripInviteDialog
        inviteOrigin={inviteOrigin}
        onClose={() => setShowInviteDialog(false)}
        open={showInviteDialog && canManageTrip}
        trip={trip ? { ...trip, id: tripId } : null}
      />
    </div>
  )
}
