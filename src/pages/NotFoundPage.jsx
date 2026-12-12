import { Compass } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { Button } from '../components/ui/Button'

export const NotFoundPage = () => {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-12 text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-inset text-ink-3">
          <Compass className="h-8 w-8" />
        </div>
        <p className="text-xs font-semibold text-ink-2">404</p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-ink">Page not found</h1>
        <p className="mx-auto mt-3 max-w-xs text-sm text-ink-2">
          The route you tried does not exist. Let's get you back to your trip board.
        </p>
        <div className="mt-8 flex flex-col gap-2">
          <Button onClick={() => navigate('/')} size="lg" type="button">
            Go to dashboard
          </Button>
          <Button onClick={() => navigate(-1)} type="button" variant="ghost">
            Go back
          </Button>
        </div>
      </div>
    </div>
  )
}
