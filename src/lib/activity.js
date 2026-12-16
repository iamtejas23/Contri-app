import { serverTimestamp } from 'firebase/firestore'

import { formatCurrency } from './currency.js'

export const ACTIVITY_TYPES = {
  EXPENSE_CREATED: 'expense_created',
  EXPENSE_UPDATED: 'expense_updated',
  EXPENSE_DELETED: 'expense_deleted',
  SETTLEMENT_CREATED: 'settlement_created',
  SETTLEMENT_UPDATED: 'settlement_updated',
  SETTLEMENT_DELETED: 'settlement_deleted',
}

export const createActivityPayload = ({ type, actor, message, meta = {} }) => ({
  type,
  actorUid: actor.uid,
  actorName: actor.name,
  actorEmail: actor.email,
  message,
  meta,
  timestamp: serverTimestamp(),
})

export const getActivityText = (activity, membersMap, currency) => {
  // Prefer the trip roster (each member controls only their own entry) over the
  // self-reported actorName stored on the activity document.
  const actorName = membersMap?.[activity.actorUid]?.name || activity.actorName || 'Someone'
  const amount = activity.meta?.amount ? formatCurrency(activity.meta.amount, currency) : null

  if (activity.message) {
    const values = {
      actor: actorName,
      title: activity.meta?.title || 'an expense',
      amount: amount || '',
      from: membersMap?.[activity.meta?.from]?.name || 'Someone',
      to: membersMap?.[activity.meta?.to]?.name || 'Someone',
    }
    // One pass, so names and titles are never read as placeholders themselves.
    return activity.message.replace(/\{(actor|title|amount|from|to)\}/g, (_match, key) => values[key])
  }

  return actorName
}
