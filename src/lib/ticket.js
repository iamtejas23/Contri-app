/** Short, stable reference built from a Firestore document id (display only). */
export const ticketRef = (id = '') => String(id).replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase() || '—'
