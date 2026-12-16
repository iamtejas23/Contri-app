# Changelog

## 1.5.1 (2026-12-16)

### What's new
- **A trip's currency is now fixed.** You choose it when you create a trip, and Edit trip shows it as read-only. If you picked the wrong one, create a new trip.
- **Edits no longer overwrite each other.** If someone else changes an expense or settlement while you are editing it, Contri tells you instead of replacing their change.

### Fixes
- **No duplicates on a weak connection.** If the connection drops while you save a trip, settlement or advance, trying again within 5 minutes doesn't add it twice.
- **Dates use your local day.** In India, "today" was still yesterday until 5:30 in the morning.
- Trips with advance contributions can be deleted again. Guests are told that an admin signed in with Google must do it.
- Older trips saved without a currency can be edited again.
- When Contri can't confirm that an expense was deleted, it says so and asks you to check.
- An open expense shows new receipts and edits straight away.
- Tapping a notification opens its expense, even if the connection is weak.
- Joining a trip, saving your profile and signing out no longer hang when you're offline.
- Changing a member's role no longer undoes another change made at the same time.
- A new name or photo reaches all your other trips even if one of them can't be updated.
- CSV files show Marathi correctly in Excel, and text in them can't run as a formula.
- Closing the share sheet no longer shows an error.
- Advances in currencies without decimals, such as Japanese Yen, accept whole amounts only.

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
