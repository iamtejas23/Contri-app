# Changelog

## 1.5.0 (2026-12-16)

### What's new
- **Undo a deleted expense.** After you delete an expense, you have 5 seconds to tap Undo. It isn't removed for anyone until that time is up.
- **Safe if the app closes.** If Contri closes during those 5 seconds, it offers Undo again the next time you open it.
- **Safe if the connection drops.** A deletion that could not be sent waits for a connection, and you can choose "Keep expense" until then.
- An expense that someone edits, or adds a receipt to, while it is being deleted is kept, and Contri tells you why.

## 1.4.3 (2026-12-16)

### What's new
- **Add expenses offline.** With no internet, a new expense is saved on your phone and sent when you're back online. Each one shows whether it is pending, syncing, synced or failed, and a failed one can be retried.
- **Clearer loading.** Each screen now shows an outline of what is coming, so the page doesn't jump when your data arrives. The trip name and tabs appear first.
- **Honest offline screens.** When you're offline and nothing is saved on the phone, Contri says so instead of "No trips yet" or "You're all caught up".
- **New sign-in screen**, in two languages.
- **Invite links** use Contri's own web address.

### Fixes
- The invite QR no longer flashes an empty error box when it opens.
- The join page no longer flashes a placeholder title before the trip loads.
- The receipt preview keeps its place while the image loads.

Changes since 1.3.7. Versions 1.4.0 to 1.4.2 were never published.
