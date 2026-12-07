import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'

import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import {
  ACCOUNT_DELETION_CONFIRMATION,
  accountDeletionConfirmationMatches,
  deleteCurrentAccount,
  loadAccountDeletionBlockers,
} from '../../services/accountDeletion'

export const DeleteAccountDialog = ({ user }) => {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [blockers, setBlockers] = useState([])

  useEffect(() => {
    if (!open || !user?.uid) return undefined
    let active = true
    loadAccountDeletionBlockers(user.uid)
      .then((items) => { if (active) setBlockers(items) })
      .catch(() => { if (active) setBlockers([]) })
      .finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [open, user?.uid])

  const openDialog = () => {
    setChecking(true)
    setOpen(true)
  }

  const close = () => {
    if (deleting) return
    setOpen(false)
    setConfirmation('')
  }

  const confirmDeletion = async () => {
    if (deleting || blockers.length || !accountDeletionConfirmationMatches(confirmation)) return
    setDeleting(true)
    try {
      await deleteCurrentAccount()
      toast.success('Your Contri account was deleted.')
      navigate('/login', { replace: true })
    } catch (error) {
      if (error.blockers?.length) setBlockers(error.blockers)
      toast.error(error.message || 'Your account could not be deleted.')
      setDeleting(false)
    }
  }

  const blocked = blockers.length > 0

  return (
    <>
      <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
            <Trash2 aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-red-700">Delete account</h3>
            <p className="mt-1 text-sm leading-5 text-red-700/90">Permanently delete your Contri account and personal data. Shared trip expenses and financial history stay with the trip.</p>
          </div>
        </div>
        <Button className="mt-3 min-h-11" onClick={openDialog} type="button" variant="danger">
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          Delete account
        </Button>
      </div>
      <Modal description="This cannot be undone." onClose={close} open={open} size="compact" title="Delete account">
        <div className="space-y-4">
          <div className="space-y-2 text-sm leading-6 text-dusk">
            <p><span className="font-semibold text-ink">Deleted:</span> your sign-in account, profile (name, email, photo, UPI ID), notifications, push registrations and invite-by-email entry. Your name in shared trips is replaced with “Deleted user”.</p>
            <p><span className="font-semibold text-ink">Kept:</span> shared trips and their expenses, settlements, advances and receipts, so balances stay correct for other members.</p>
            <p>You will be asked to confirm with Google before deletion.</p>
          </div>
          {checking ? <p className="text-sm text-dusk" role="status">Checking your trips…</p> : null}
          {blocked ? (
            <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-800" role="alert">
              <p>You are the only admin of {blockers.length === 1 ? 'this trip' : 'these trips'}. Make another member an admin first:</p>
              <ul className="mt-1 list-disc pl-5">
                {blockers.map((trip) => <li key={trip.id}>{trip.name}</li>)}
              </ul>
            </div>
          ) : null}
          <Input
            autoComplete="off"
            disabled={blocked}
            hint={`Type ${ACCOUNT_DELETION_CONFIRMATION} to confirm.`}
            label="Confirmation"
            onChange={(event) => setConfirmation(event.target.value)}
            value={confirmation}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={deleting} onClick={close} type="button" variant="secondary">Cancel</Button>
            <Button className="min-h-11" disabled={blocked || checking || !accountDeletionConfirmationMatches(confirmation)} loading={deleting} onClick={confirmDeletion} type="button" variant="danger">
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Delete permanently
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
