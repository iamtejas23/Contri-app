import { useEffect } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Filesystem } from '@capacitor/filesystem'
import toast from 'react-hot-toast'
import { Toaster } from 'react-hot-toast'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'

import { AppShell } from './components/layout/AppShell'
import { ProtectedRoute } from './routes/ProtectedRoute'
import { PublicOnlyRoute } from './routes/PublicOnlyRoute'
import { AuthPage } from './pages/AuthPage'
import { SettingsPage } from './pages/SettingsPage'
import { HomePage } from './pages/HomePage'
import { JoinTripPage } from './pages/JoinTripPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProfilePage } from './pages/ProfilePage'
import { TripPage } from './pages/TripPage'
import { cameraPhotoToReceiptFile } from './lib/cameraReceiptFile'
import { receiptUploadQueue } from './services/receiptUploadQueue'
import { clearPendingReceiptCapture, PENDING_CAMERA_RECEIPT_KEY } from './services/receiptCamera'
import { useAuth } from './context/useAuth'
import { useExpenseDeletionSession } from './hooks/useExpenseDeletions'
import { useExpenseOutboxSession } from './hooks/useExpenseOutbox'
import { getTripIdFromInvite } from './lib/invites'
import { PushNotificationsProvider } from './context/PushNotificationsContext'
import { ConfirmProvider } from './components/ui/ConfirmDialog'
import { UndoDeleteSnackbar } from './components/expenses/UndoDeleteSnackbar'

function App() {
  const { user, loading } = useAuth()
  useExpenseOutboxSession(user?.uid)
  useExpenseDeletionSession(loading ? null : user?.uid)
  const navigate = useNavigate()
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined
    let active = true
    let urlListener
    let restoredResultListener
    const openInvite = (url) => {
      const tripId = getTripIdFromInvite(url)
      if (tripId) navigate(`/join/${encodeURIComponent(tripId)}`)
    }
    CapacitorApp.getLaunchUrl().then((launch) => {
      if (active && launch?.url) openInvite(launch.url)
    }).catch(() => {})
    CapacitorApp.addListener('appUrlOpen', ({ url }) => openInvite(url))
      .then((handle) => {
        if (!active) handle.remove()
        else urlListener = handle
      }).catch(() => {})
    CapacitorApp.addListener('appRestoredResult', async (event) => {
      if (event.pluginId !== 'Camera' || event.methodName !== 'getPhoto') return
      let target
      try {
        target = JSON.parse(globalThis.localStorage?.getItem(PENDING_CAMERA_RECEIPT_KEY) || 'null')
      } catch { return }
      clearPendingReceiptCapture()
      if (!event.success) return
      if (!target?.tripId || !target?.expenseId || Date.now() - Number(target.startedAt || 0) > 60 * 60 * 1000) return
      try {
        const file = await cameraPhotoToReceiptFile(event.data, {
          readFile: (options) => Filesystem.readFile(options),
        })
        receiptUploadQueue.enqueue({ tripId: target.tripId, expenseId: target.expenseId, file })
        toast.success('Receipt captured. Upload started.')
      } catch (error) {
        toast.error(error?.message || 'The captured receipt could not be added. Try again or use Add Images.')
      }
    }).then((handle) => {
      if (!active) handle.remove()
      else restoredResultListener = handle
    }).catch(() => {})

    return () => {
      active = false
      urlListener?.remove()
      restoredResultListener?.remove()
    }
  }, [navigate])

  return (
    <>
      <PushNotificationsProvider user={user}>
      <ConfirmProvider>
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route element={<AuthPage />} path="/login" />
          <Route element={<Navigate replace to="/login" />} path="/register" />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route element={<HomePage />} path="/" />
            <Route element={<ProfilePage />} path="/profile" />
            <Route element={<SettingsPage />} path="/settings" />
            <Route element={<Navigate replace to="/settings" />} path="/about" />
            <Route element={<JoinTripPage />} path="/join" />
            <Route element={<JoinTripPage />} path="/join/:tripId" />
            <Route element={<JoinTripPage />} path="/:tripId" />
            <Route element={<TripPage />} path="/trips/:tripId" />
          </Route>
        </Route>

        <Route element={<NotFoundPage />} path="*" />
      </Routes>
      </ConfirmProvider>
      </PushNotificationsProvider>
      <UndoDeleteSnackbar />

      <Toaster
        containerStyle={{ top: 'max(12px, env(safe-area-inset-top))' }}
        position="top-center"
        toastOptions={{
          style: {
            maxWidth: 'min(92vw, 26rem)',
            borderRadius: '16px',
            border: '1px solid var(--toast-border)',
            background: 'var(--toast-bg)',
            color: 'var(--toast-fg)',
            fontSize: '14px',
            lineHeight: '1.45',
            padding: '10px 14px',
            boxShadow: '0 18px 40px -16px rgb(2 6 23 / 55%)',
          },
          success: { iconTheme: { primary: '#10b981', secondary: '#ffffff' } },
          error: { duration: 5000, iconTheme: { primary: '#ef4444', secondary: '#ffffff' } },
        }}
      />
    </>
  )
}

export default App
