import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import toast from 'react-hot-toast'
import { Capacitor } from '@capacitor/core'
import { Camera as CameraIcon, Download, FileImage, FileText, ImagePlus, LoaderCircle, RefreshCw, Trash2 } from 'lucide-react'
import {
  deleteSupabaseReceipt,
  getSupabaseReceiptList,
  getSupabaseReceiptUrls,
  invalidateSupabaseReceiptUrls,
  MAX_RECEIPT_BYTES,
} from '../../services/receiptUploads'
import { receiptUploadQueue } from '../../services/receiptUploadQueue'
import { getReceiptMimeType } from '../../lib/receiptFile'
import { canUploadTripReceipts, canViewTripReceipts, RECEIPT_VIEW_DENIED_MESSAGE } from '../../lib/receiptPermissions'
import { captureReceiptWithNativeCamera, clearPendingReceiptCapture, getCameraCaptureErrorMessage, isCameraCaptureCancelled, savePendingReceiptCapture } from '../../services/receiptCamera'
import { Button } from '../ui/Button'
import { ExternalAnchor } from '../ui/ExternalAnchor'
import { useConfirm } from '../ui/confirm-context'
import { LoadingImage } from '../ui/LoadingImage'
import { Modal } from '../ui/Modal'
import { Skeleton, SkeletonGroup } from '../ui/Skeleton'

const ReceiptRow = ({ receipt, urls, onOpen, onRefresh, onDelete, deleting }) => {
  const isImage = String(receipt.mimeType || '').startsWith('image/')
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-surface p-2.5">
      <button aria-label={`Open ${receipt.fileName || 'receipt'}`} className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-canvas text-ink-2" onClick={() => onOpen(receipt)} type="button">
        {isImage && urls?.thumbnail
          ? <LoadingImage alt="Receipt thumbnail" className="h-full w-full object-cover" fallback={<FileImage className="h-5 w-5" />} loading="lazy" onError={() => onRefresh(receipt)} src={urls.thumbnail} />
          : isImage && !urls ? <Skeleton className="absolute inset-0 rounded-none" />
            : isImage ? <FileImage className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
      </button>
      <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(receipt)} type="button">
        <span className="block truncate text-sm font-semibold text-ink">{receipt.fileName || 'Receipt image'}</span>
        <span className="mt-0.5 block text-xs text-ink-2">{urls?.error ? 'This receipt is unavailable right now.' : !urls && isImage ? 'Loading receipt…' : receipt.size ? `${(receipt.size / 1024 / 1024).toFixed(1)} MB · private` : 'Private receipt'}</span>
      </button>
      {urls?.download ? <ExternalAnchor aria-label="Download original receipt" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-canvas" href={urls.download}><Download className="h-4 w-4" /></ExternalAnchor>
        : !urls ? <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center"><Skeleton className="h-4 w-4 rounded-sm" /></span> : null}
      {onDelete ? <button aria-label="Delete receipt" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-debit hover:bg-debit-tint disabled:opacity-50" disabled={deleting} onClick={() => onDelete(receipt)} type="button">{deleting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}</button> : null}
    </div>
  )
}

const UploadJobRow = ({ job, onRetry }) => (
  <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-surface p-2.5" aria-live="polite">
    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-canvas text-ink-2">
      {job.previewUrl ? <img alt="Selected receipt preview" className="h-full w-full object-cover" src={job.previewUrl} /> : <FileImage className="h-5 w-5" />}
    </div>
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-semibold text-ink">{job.file.name || 'Receipt image'}</p>
      {job.status === 'failed' ? <p className="mt-1 break-words text-xs text-debit">{job.error}</p> : <p className="mt-1 text-xs text-ink-2">{job.status === 'complete' ? 'Saved privately' : job.status === 'waiting' ? 'Waiting for connection…' : job.status === 'preparing' ? 'Preparing preview…' : `Uploading · ${job.progress}%`}</p>}
      {!['failed', 'complete', 'waiting'].includes(job.status) ? <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/10"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${job.progress}%` }} /></div> : null}
    </div>
    {job.status === 'failed' || job.status === 'waiting' ? <Button onClick={() => onRetry(job.id)} size="sm" type="button" variant="secondary"><RefreshCw className="h-4 w-4" /> {job.status === 'failed' ? 'Retry' : 'Try now'}</Button> : null}
    {job.status === 'uploading' ? <LoaderCircle aria-label="Uploading" className="h-5 w-5 shrink-0 animate-spin text-brand" /> : null}
  </div>
)

export const ReceiptAttachments = ({ trip, expense, currentUser, canManage = false }) => {
  const confirm = useConfirm()
  const receiptFiles = expense?.receiptFiles
  const receipts = useMemo(() => getSupabaseReceiptList({ receiptFiles }), [receiptFiles])
  const queueSnapshot = useSyncExternalStore(receiptUploadQueue.subscribe, receiptUploadQueue.getSnapshot, receiptUploadQueue.getSnapshot)
  const pendingJobs = queueSnapshot.filter((job) => job.tripId === trip?.id && job.expenseId === expense?.id && !receipts.some((receipt) => receipt.fileId === job.fileId))
  const receiptIdsKey = receipts.map((receipt) => receipt.fileId).sort().join('|')
  const [deletingFileId, setDeletingFileId] = useState('')
  const [urlsById, setUrlsById] = useState({})
  const [selected, setSelected] = useState(null)
  const [selectedUrls, setSelectedUrls] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [cameraBusy, setCameraBusy] = useState(false)
  const cameraRef = useRef(null)
  const galleryRef = useRef(null)
  const previewRefreshAttempted = useRef(false)
  const thumbnailRefreshAttempted = useRef(new Set())
  const isCurrentMember = Boolean(currentUser?.uid && !currentUser?.isAnonymous && (trip?.createdBy === currentUser.uid || trip?.memberIds?.includes?.(currentUser.uid)))
  const canUploadReceipts = canUploadTripReceipts(trip, currentUser)
  const canViewReceipts = canViewTripReceipts(trip, currentUser)

  useEffect(() => {
    let active = true
    if (!canViewReceipts || !receipts.length || !trip?.id || !expense?.id) return undefined
    Promise.all(receipts.filter((receipt) => !urlsById[receipt.fileId]).map(async (receipt) => {
      try { return [receipt.fileId, await getSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: receipt.fileId, purpose: 'thumbnail' })] }
      catch (error) { return [receipt.fileId, { error: error.message || 'Could not load private preview.' }] }
    })).then((entries) => { if (active && entries.length) setUrlsById((value) => ({ ...value, ...Object.fromEntries(entries) })) })
    return () => { active = false }
    // Signed URL validity and in-flight de-duplication are managed by the service cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewReceipts, expense?.id, receiptIdsKey, trip?.id])

  useEffect(() => {
    for (const job of queueSnapshot) {
      if (job.status === 'complete' && receipts.some((receipt) => receipt.fileId === job.fileId)) receiptUploadQueue.remove(job.id)
    }
  }, [queueSnapshot, receiptIdsKey, receipts])

  const queueFiles = (files) => {
    if (!files.length) return
    if (!canUploadReceipts) { toast.error('You are not currently authorized to upload receipts for this trip.'); return }
    const valid = []
    for (const file of files) {
      if (!getReceiptMimeType(file)) toast.error(`${file.name}: choose a JPEG, PNG or WebP image.`)
      else if (file.size > MAX_RECEIPT_BYTES) toast.error(`${file.name}: receipt images must be 5 MB or smaller.`)
      else if (!file.size) toast.error(`${file.name}: choose an image with content.`)
      else valid.push(file)
    }
    valid.forEach((file) => receiptUploadQueue.enqueue({ tripId: trip.id, expenseId: expense.id, file }))
  }

  const handleFiles = (event) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    queueFiles(files)
  }

  const captureReceipt = async () => {
    if (cameraBusy || !canUploadReceipts) return
    if (!Capacitor.isNativePlatform()) {
      cameraRef.current?.click()
      return
    }

    setCameraBusy(true)
    try {
      savePendingReceiptCapture({ tripId: trip.id, expenseId: expense.id })
      const file = await captureReceiptWithNativeCamera()
      clearPendingReceiptCapture()
      queueFiles([file])
      toast.success('Receipt captured. Upload started.')
    } catch (error) {
      clearPendingReceiptCapture()
      if (!isCameraCaptureCancelled(error)) toast.error(getCameraCaptureErrorMessage(error), { duration: 8000 })
    } finally {
      setCameraBusy(false)
    }
  }

  const openReceipt = async (receipt, forceRefresh = false) => {
    if (!canViewReceipts || !trip?.id || !expense?.id) return
    if (forceRefresh) invalidateSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: receipt.fileId })
    previewRefreshAttempted.current = false
    setSelected(receipt)
    setSelectedUrls(null)
    setPreviewLoading(true)
    try {
      const urls = await getSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: receipt.fileId, forceRefresh })
      setSelectedUrls(urls)
      setUrlsById((current) => ({ ...current, [receipt.fileId]: urls }))
    } catch (error) {
      toast.error(error.message || 'Could not open this private receipt.')
      setSelected(null)
    } finally { setPreviewLoading(false) }
  }

  const refreshRowUrl = async (receipt) => {
    if (thumbnailRefreshAttempted.current.has(receipt.fileId)) {
      setUrlsById((current) => ({ ...current, [receipt.fileId]: { error: 'The private thumbnail is unavailable.' } }))
      return
    }
    thumbnailRefreshAttempted.current.add(receipt.fileId)
    invalidateSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: receipt.fileId })
    try {
      const refreshed = await getSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: receipt.fileId, purpose: 'thumbnail', forceRefresh: true })
      setUrlsById((current) => ({ ...current, [receipt.fileId]: refreshed }))
    } catch (error) { setUrlsById((current) => ({ ...current, [receipt.fileId]: { error: error.message || 'Could not refresh preview.' } })) }
  }

  const removeReceipt = async (receipt) => {
    if (!canManage || deletingFileId) return
    if (!(await confirm({
      title: 'Delete receipt image?',
      description: 'The image is permanently removed from private storage. The expense itself does not change.',
      confirmLabel: 'Delete image',
    }))) return
    setDeletingFileId(receipt.fileId)
    try {
      await deleteSupabaseReceipt({ tripId: trip.id, expenseId: expense.id, receipt })
      setUrlsById((current) => { const next = { ...current }; delete next[receipt.fileId]; return next })
      invalidateSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: receipt.fileId })
      if (selected?.fileId === receipt.fileId) setSelected(null)
      toast.success('Receipt deleted.')
    } catch (error) { toast.error(error.message || 'Could not delete this receipt.') }
    finally { setDeletingFileId('') }
  }

  const handlePreviewError = async () => {
    if (!selected || !trip?.id || !expense?.id) return
    if (previewRefreshAttempted.current) {
      toast.error('The private image could not be loaded after refreshing its link. Check your connection or contact the trip admin.')
      return
    }
    previewRefreshAttempted.current = true
    invalidateSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: selected.fileId })
    try {
      const refreshed = await getSupabaseReceiptUrls({ tripId: trip.id, expenseId: expense.id, fileId: selected.fileId, forceRefresh: true })
      setSelectedUrls(refreshed)
      setUrlsById((current) => ({ ...current, [selected.fileId]: refreshed }))
    } catch (error) { toast.error(error.message || 'The private receipt link expired. Reopen the receipt to retry.') }
  }

  return (
    <section className="min-w-0 space-y-3" aria-label="Private receipt images">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0"><h3 className="text-sm font-semibold text-ink">Receipt images</h3><p className="mt-0.5 text-xs text-ink-2">Private images open only for the trip admin and members they authorize. JPEG, PNG and WebP. Maximum 5 MB each.</p></div>
        {canUploadReceipts ? <div className="flex min-w-0 flex-wrap gap-2">
          <input ref={cameraRef} accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={handleFiles} type="file" />
          <input ref={galleryRef} accept="image/jpeg,image/png,image/webp" className="hidden" multiple onChange={handleFiles} type="file" />
          <Button disabled={cameraBusy} onClick={captureReceipt} size="sm" type="button" variant="secondary">{cameraBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CameraIcon className="h-4 w-4" />} Camera</Button>
          <Button onClick={() => galleryRef.current?.click()} size="sm" type="button" variant="secondary"><ImagePlus className="h-4 w-4" /> Add images</Button>
        </div> : null}
      </div>

      {!canUploadReceipts ? <p className="rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">{currentUser?.isAnonymous ? 'Guest accounts cannot upload receipts.' : !isCurrentMember ? 'Only current trip members can upload receipts.' : 'Member uploads are disabled. Only the verified trip creator can upload receipts.'}</p> : null}
      {receipts.length && !canViewReceipts ? <p className="rounded-xl bg-canvas px-3 py-2 text-sm leading-5 text-ink-2">{RECEIPT_VIEW_DENIED_MESSAGE}</p> : null}
      {pendingJobs.length ? <div className="grid min-w-0 gap-2 sm:grid-cols-2">{pendingJobs.map((job) => <UploadJobRow key={job.id} job={job} onRetry={receiptUploadQueue.retry} />)}</div> : null}
      {canViewReceipts && receipts.length ? <div className="grid min-w-0 gap-2 sm:grid-cols-2">{receipts.map((receipt) => <ReceiptRow key={receipt.fileId} deleting={deletingFileId === receipt.fileId} onDelete={canManage ? removeReceipt : null} onOpen={openReceipt} onRefresh={refreshRowUrl} receipt={receipt} urls={urlsById[receipt.fileId]} />)}</div> : null}
      {canViewReceipts && receipts.some((receipt) => urlsById[receipt.fileId]?.error) ? <p className="rounded-xl bg-canvas px-3 py-2 text-sm leading-5 text-ink-2">This receipt is unavailable right now. Try again, or contact the trip admin if it is missing.</p> : null}
      {!receipts.length && !pendingJobs.length ? <p className="rounded-xl bg-canvas px-3 py-3 text-sm text-ink-2">No private receipt images attached.</p> : null}

      <Modal description={selected?.fileName || 'Private receipt'} fullScreen onClose={() => setSelected(null)} open={Boolean(selected)} title="Receipt preview">
        {previewLoading ? (
          <SkeletonGroup className="space-y-3" label="Loading receipt securely">
            <div className="grid h-[70dvh] place-items-center"><Skeleton className="aspect-[3/4] h-full max-w-full" /></div>
            <Skeleton className="h-11" />
          </SkeletonGroup>
        ) : null}
        {selectedUrls ? <div className="space-y-3">
          {String(selected?.mimeType || '').startsWith('image/') ? (
            /* One fixed frame for both the placeholder and the image, so nothing below it moves. */
            <div className="relative grid h-[70dvh] place-items-center">
              <LoadingImage
                alt="Expense receipt"
                className="max-h-[70dvh] max-w-full rounded-xl object-contain"
                fallback={<div className="flex flex-col items-center gap-3 text-sm text-ink-2"><FileImage aria-hidden="true" className="h-10 w-10" />This image did not load.</div>}
                onError={handlePreviewError}
                skeletonClassName="absolute inset-y-0 left-1/2 aspect-[3/4] max-w-full -translate-x-1/2"
                src={selectedUrls.preview || selectedUrls.original}
              />
            </div>
          ) : <div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-2xl bg-canvas text-ink-2"><FileText className="h-10 w-10" /><span>Preview not available for this file type.</span></div>}
          <ExternalAnchor className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-surface" href={selectedUrls.download}><Download className="h-4 w-4" /> Download original</ExternalAnchor>
        </div> : null}
      </Modal>
    </section>
  )
}
