import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'

import { Button } from './Button'
import { ConfirmContext } from './confirm-context'
import { Modal } from './Modal'

/**
 * App-wide confirmation dialog. `confirm({...})` resolves to true/false, so it
 * replaces window.confirm without changing the surrounding control flow.
 * Use tone "danger" for destructive actions and "default" for permission changes.
 */
export const ConfirmProvider = ({ children }) => {
  const [request, setRequest] = useState(null)
  const resolverRef = useRef(null)

  const confirm = useCallback((options) => new Promise((resolve) => {
    resolverRef.current?.(false)
    resolverRef.current = resolve
    setRequest({
      title: 'Are you sure?',
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
      tone: 'danger',
      ...options,
    })
  }), [])

  const settle = (value) => {
    resolverRef.current?.(value)
    resolverRef.current = null
    setRequest(null)
  }

  const danger = request?.tone === 'danger'
  const Icon = danger ? AlertTriangle : ShieldCheck

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal bottomSheet onClose={() => settle(false)} open={Boolean(request)} size="compact" title={request?.title || ''}>
        {request ? (
          <div className="space-y-5">
            <div className="flex items-start gap-3">
              <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${danger ? 'bg-debit-tint text-debit' : 'bg-brand-tint text-brand'}`}>
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 space-y-1.5 text-sm leading-6 text-ink-2">
                {request.description ? <p className="break-words [overflow-wrap:anywhere]">{request.description}</p> : null}
                {request.detail ? <p className="text-xs leading-5">{request.detail}</p> : null}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => settle(false)} type="button" variant="secondary">{request.cancelLabel}</Button>
              <Button onClick={() => settle(true)} type="button" variant={danger ? 'danger' : 'primary'}>{request.confirmLabel}</Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </ConfirmContext.Provider>
  )
}
