# Contri security audit

**Date:** 12 December 2026
**Code reviewed:** `main` at `b7f2eb9` (v1.3.6)
**Type:** read-only review. No code, rules, data, secrets or deployments were changed.

> **Do not commit this file until the fixes ship.** `docs/` is published by the GitHub Pages workflow (`.github/workflows/pages.yml`) and the repository is public, so committing it would disclose unfixed issues.

## Summary

The core isolation between trips holds. Someone outside a trip cannot read or write its expenses, settlements, advances, route or receipts, and the receipt API refuses to sign any storage path outside the requested trip and expense. Server secrets are not in the client bundle, the APK or git history.

The serious problems sit *inside* a trip, between people who have joined it:

| ID | Severity | Finding |
|---|---|---|
| [H1](#h1-stored-xss-through-an-expense-receipt-link) | **High** | Stored XSS through an expense receipt link: any member can attack the admins |
| [M1](#m1-expense-creation-has-no-schema) | Medium | Expense creation has no schema: members can say someone else paid, with any split |
| [M2](#m2-the-trip-id-is-a-permanent-invite-and-members-cannot-be-removed) | Medium | The trip ID is a permanent invite, guests can join, and members can't be removed |
| [M3](#m3-sender-names-in-push-and-in-app-notifications-can-be-faked) | Medium | Sender names in push and in-app notifications can be faked |
| [M4](#m4-an-admin-can-set-another-persons-upi-id-when-adding-them) | Medium | An admin can set another person's UPI ID when adding them |
| [M5](#m5-no-app-check-or-rate-limiting) | Medium | No App Check or rate limiting on the APIs or anonymous sign-in |
| [L1–L6](#low) | Low | Unbounded fields, missing web security headers, localhost allowed by CORS, dependency advisories, email lookup, error text |
| [I1–I3](#informational-and-unverified) | Info | Guest deletion leaves the name behind; trip-existence check; settings that can't be verified from the repo |

**Fix first:** H1, then M1 and M2. Together they let anyone holding a forwarded invite link join a trip, corrupt its balances and attack its admins.

## How this was checked

- I read `firestore.rules` in full, every file under `api/`, the auth/guest/join/account-deletion code, receipt upload and view code, `capacitor.config.json`, `vercel.json` and the Supabase setup guide.
- **Rules probes:** I ran 8 attack writes and 1 control against the local Firestore emulator (project `demo-contri-audit-probe`, never production), using the real `firestore.rules`. All 8 attacks were **accepted**. The control (an outsider reading or writing a trip) was **rejected**. The probe file is in a scratch folder, not in the repo. The probes are referred to below as P1–P8.
- **Browser test:** a local page with a `javascript:` link (details under H1).
- **Scans:** the built `dist/`, the Android web assets, the v1.3.6 APK and the full git history for service-role keys, private keys and `.env` files. I also ran `npm audit --omit=dev`.

Not done: no device testing, no requests against production Firebase, Supabase or Vercel, and no view of dashboard settings. See [I3](#i3-settings-that-cant-be-verified-from-the-repo).

---

## High

### H1. Stored XSS through an expense receipt link

**Who can attack whom:** any trip member, including an anonymous guest who joined through a link, can target trip admins and anyone allowed to view receipts.

**Evidence**
- `firestore.rules:600-616` — expense `create` never checks `receiptURL`, and there is no `keys().hasOnly(...)`. Probe P1 created an expense with `receiptURL: 'javascript:alert(document.domain)'`, and the write was **accepted**.
- `src/lib/utils.js:62-73` — `isValidUrl` allows only `http:` and `https:`, but it runs only in the form (`src/components/expenses/ExpenseFormModal.jsx:116`). A direct Firestore write skips it.
- The stored value is used as a link `href` without any check:
  - `src/components/expenses/ExpenseList.jsx:162-166` (the "Open receipt" button)
  - `src/components/expenses/ExpenseDetailDialog.jsx:106-107`
- The app uses React 18.3, which only warns about `javascript:` URLs; it doesn't block them.

**Can it actually run?**

| Setup | Result |
|---|---|
| Desktop Chrome, link with `target="_blank" rel="noreferrer"` | Script **did not** run |
| Same link without `target` | Script **ran** with the page's origin (`localStorage` was written) |
| Android app (Capacitor) | Not tested on a device. Capacitor never turns on multiple windows, so Android WebView ignores `target="_blank"` and opens the link in the same page. WebView also runs `javascript:` links without passing them to `shouldOverrideUrlLoading`. The script would therefore very likely run with the app's origin. |

**Impact:** script running as the app can read the signed-in Firebase session and act as the victim. The victims are admins, who can delete trips, edit every record and change permissions.

**Fix**
1. **Rules:** on expense create and on every update path, require:
   ```
   !('receiptURL' in data) || data.receiptURL == '' || data.receiptURL.matches('^https?://[^\\s]{1,2040}$')
   ```
2. **Client:** check the URL when rendering, not only in the form. Add one `safeExternalUrl()` helper used by both links; it returns the URL only when the protocol is `http:` or `https:` and otherwise renders nothing.
3. **Android:** open receipt links with `@capacitor/app-launcher` or `@capacitor/browser` instead of navigating the WebView.
4. **Web:** add a Content-Security-Policy (see L2) as a second layer.
5. **Before fixing:** run one script that lists existing expenses whose `receiptURL` doesn't start with `http`. This is a read-only check; I haven't run anything against production.

---

## Medium

### M1. Expense creation has no schema

**Evidence:** `firestore.rules:600-616` checks only `createdBy`, the timestamps, title length, a positive amount up to 1e9, `splitAmong` size ≤ 200, and that `paidBy` is a member. Probe P2 was **accepted** with all of the following:
- a member recording an expense as **paid by the admin**, for ₹1,000,000,000
- `splitAmong` entries with a negative value and a UID that isn't a member
- an extra 50 KB field

`receiptFiles` and `receiptURL` are also accepted on create.

**Impact:** any member, guests included, can make it look as if someone else paid. That shifts every balance and changes the settle-up plan the app suggests. Shares can also be assigned to people who aren't on the trip (they show as "Unknown member"). Only admins can delete such an expense (`:618`). The list does show "Added by …" when the creator isn't the payer (`src/components/expenses/ExpenseList.jsx`), but nothing stops the write.

**Fix**
- Add `keys().hasOnly([...])` with type and size checks for `title`, `amount`, `category`, `date`, `note`, `splitMode`, `paidBy`, `splitAmong`, `receiptURL`, and the timestamp and creator fields. Reject `receiptFiles` on create.
- Require `paidBy == request.auth.uid` unless the caller is a trip admin. Decide the product rule first: the expense form lets any member choose who paid (`ExpenseFormModal.jsx`), so this would change current behaviour.
- Rules can't loop over `splitAmong`, so store a parallel `splitMemberIds` list and require `trip.memberIds.hasAll(splitMemberIds)` and `splitMemberIds.size() == splitAmong.size()`. Value checks (no negatives, percentages adding up to 100) need a server function or a capped, explicit check per position.

### M2. The trip ID is a permanent invite and members cannot be removed

**Evidence**
- `firestore.rules:435-462` (`isSelfJoin`) requires only a signed-in caller, anonymous allowed. `src/lib/joinTrip.js:37-41` joins with an `arrayUnion` write that works without reading the trip first. Probe P3: a guest who knew only the trip ID joined and then added an expense, and both writes were **accepted**.
- Probe P4: **no rule** lets anyone remove a member. `isAdminInviteUpdate` (`:327-349`) only adds people.
- `firestore.rules:569-581` — the invitation preview (trip name, description, dates, member count) can be read without signing in. Probe P7 was **accepted**. This one is intentional for invite links.

**Impact:** trip IDs are random, so nobody can guess one. But the invite link carries the ID, and links get forwarded, screenshotted and posted. Anyone who has one can join for good, and then:
- read every expense, settlement and advance, plus each member's name, email and UPI ID
- add expenses (M1)
- trigger push notifications (M3)

Admins can't remove them, and the link can't be revoked.

**Fix**
- Make invites separate secrets. Store `trips/{tripId}/invites/{tokenHash}` with an expiry and a revoked flag, and require the join write to name a valid one, for example through a `joinedWith` field checked with `get()`. Admins can then rotate or revoke links.
- Add an admin rule for removing a member: remove one UID from `memberIds`, `members` and `adminIds` together, never the creator, and keep the person's past records.
- Consider limiting guests (no adding expenses), or joining only after an admin approves.

### M3. Sender names in push and in-app notifications can be faked

**Evidence**
- `api/_lib/pushContent.js:36` uses `activity.actorName` first and falls back to the roster name only when it's missing.
- `firestore.rules:231-238` (`validActivity`) checks only that `actorName` is a string of at most 120 characters.
- `canCreateExpenseNotification` (`:403-433`) doesn't check `actorName` at all, and `src/components/notifications/NotificationCenter.jsx:160-162` shows it as written.
- Probe P6 was **accepted**: a member wrote an activity entry with `actorName: 'Trip admin: pay ₹5000 to attacker@okbank'`.

The activity feed itself is safe; `src/lib/activity.js:27` takes the name from the roster.

**Impact:** a member can put text they choose on every other member's lock screen, made to look as if it came from someone else. In an app about money, that is phishing. The damage is limited: push text is cut to 96 characters, and duplicate deliveries are blocked (once per join, once per expense).

**Fix**
- **Server:** in `buildPushNotificationContent`, build the name from `memberName(trip, actorUid)` only, and ignore `activity.actorName`.
- **Rules:** require `actorName` to equal the caller's roster name, or stop storing it.
- **Client:** in the notification center, take the name from the trip roster, as the activity feed does.

### M4. An admin can set another person's UPI ID when adding them

**Evidence**
- `firestore.rules:327-349` (`isAdminInviteUpdate`) accepts any `name`, `email`, `photoURL` and `upiId` for the person being added. Probe P5 was **accepted**: an admin added another user with `upiId: 'attacker@okbank'`.
- "Pay with UPI" pays whatever is in `to.upiId` (`src/components/settlements/WhoOwesWhom.jsx:47`, `:97`).

**Impact:** a dishonest or hijacked admin can add a real friend with the admin's own UPI ID. Money other members "send to the friend" then goes to the admin, until the friend notices and edits their own profile. The admin can also add any user who has a known email without their consent (the UID comes from `userLookup`).

**Fix:** when an admin adds someone, accept only `uid`, `role: 'member'`, and the name and photo from that person's own `userLookup` entry. Require `upiId == ''` so only the person can set their own UPI ID (`isSelfMemberProfileUpdate`).

### M5. No App Check or rate limiting

**Evidence:** neither `src/` nor `api/` uses App Check or any rate limiting. Each API call does an Identity Toolkit lookup plus Firestore reads, and `api/supabase/upload.js` issues an upload token every time it's called. Anonymous sign-in is enabled for guests.

**Impact:** scripted abuse could:
- create anonymous accounts in bulk
- fill Supabase storage with uploads that are never attached to an expense (any member with upload permission can do this)
- run up Vercel and Firebase costs

**Fix**
- Turn on Firebase App Check with Play Integrity for Android and enforce it on Firestore.
- Require the App Check token in the Vercel functions.
- Add per-UID and per-IP limits (for example, Upstash rate limiting) on `api/supabase/*` and `api/push/dispatch`.
- Cap receipts per expense, and delete storage objects that are still unattached after 24 hours.

---

## Low

**L1. Some fields have no size or type limits.**
- Probe P8 was **accepted**: a settlement `note` of 200 KB and a numeric `settledAt` on create (`firestore.rules:624-636` checks keys but not the types or sizes of `note` and `settledAt`).
- The activity `meta` map and `actorEmail` (`:231-236`) aren't checked.
- Fix: add type and size checks like the ones on advances (`note.size() <= 280`).

**L2. The web app sends no security headers.** `vercel.json` has only a rewrite. Add:
- `Content-Security-Policy` (this also helps contain H1 on the web)
- `frame-ancestors 'none'` against clickjacking
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy`

**L3. CORS allows localhost in production.** `api/_lib/http.js:3-9` and `api/_lib/pushDispatch.js:28` allow `http://localhost`, and the receipt API also allows `http://localhost:5173`. This isn't a way around authentication, since every call needs a Firebase token. Still, keep the dev origins in an environment variable that production doesn't set. Keep `https://localhost`, which the Android app uses.

**L4. Dependency advisories.** `npm audit --omit=dev` reports 6 high and 9 moderate.
- `@grpc/grpc-js`, `@google-cloud/*` and `uuid` come in through `firebase` and `firebase-admin`.
- `react-router` 6.30.6 has an open-redirect advisory. It isn't reachable here: `src/pages/AuthPage.jsx:28` takes the redirect target from router state, not the URL.
- Fix: update `firebase`, `firebase-admin` and `react-router-dom`, then run the audit again.

**L5. Anyone can check whether an email has a Contri account.** Under `firestore.rules:513-516`, any signed-in non-guest can look up an exact email and get back the UID, name and photo. This is intended for invite-by-email; rate limiting (M5) would reduce bulk checking.

**L6. Server errors return internal text.** `api/_lib/receiptApi.js:31` sends `error.message` to the client for 5xx errors, for example "SUPABASE_SERVICE_ROLE_KEY is not configured for the Vercel Function." Return a generic message with the `requestId` instead; the code already logs the details.

## Informational and unverified

**I1. Guest deletion leaves the guest's name in trip rosters.** `api/_lib/deleteGuestAccount.js:80-90` deletes the profile and notifications, but the name stays in each trip's `members` list. Deleting a registered account renames the person to "Deleted user" (`src/lib/accountDeletion.js:35`), so the two paths should match.

**I2. Anyone can tell whether a trip ID exists.** `firestore.rules:536` lets a `get` succeed when the document is missing, so missing and existing-but-forbidden trips give different answers. This is harmless while trip IDs stay random.

**I3. Settings that can't be verified from the repo.** Please confirm these:
1. **Deployed Firestore rules match `firestore.rules`.** The 2026-12-07 rules fix (`1bba967`) was never confirmed as deployed. Compare in the Firebase console under Firestore → Rules.
2. **The Supabase bucket `contri-receipts` is set up as documented:** private, 5 MB limit, MIME types limited to JPEG/PNG/WebP, and **no** Storage policies for `anon` or `authenticated`. Check in the dashboard under Storage → Policies.
3. **Vercel environment:** `SUPABASE_SERVICE_ROLE_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` exist only as server variables, never with a `VITE_` prefix, and `FIREBASE_PROJECT_ID` is set (push dispatch refuses to run without it).

---

## What already works well

- **Isolation between trips:** a control probe confirmed that someone outside a trip can't read or write it. Subcollection rules all go through `isTripMember` and `isTripAdmin`.
- **Receipt API:** the UID comes from a token checked server-side (`accounts:lookup`). Trip and expense reads go through Firestore with the **caller's** token, so the rules apply again. The server builds every storage path, and `getReceiptFile` only accepts paths under `trips/{tripId}/expenses/{expenseId}/`. Signed URLs last 2 minutes, and upload tokens refuse to overwrite.
- **Push dispatch:** it checks the token with the Admin SDK (including revocation), confirms membership, accepts only stored and fresh events, blocks duplicate deliveries in a transaction, and only ever sends to members of that trip.
- **Joining** uses `affectedKeys()` rather than `changedKeys()`, so a joiner can't slip permission fields into the join write. Invitation previews can only contain fixed fields. Advances can only be corrected by adding reversal records, and deletion is limited to the clear-trip workflow.
- **Profiles:** `users/{uid}` is readable only by its owner, device tokens can't be read, and `userLookup` can't be listed.
- **Secrets:** no service-role key, private key or `.env` file appears in `dist/`, the APK or git history. The only `service_role` match in history is the setup guide text.
- **Guest deletion** takes the UID from the checked token, not from the request.

## Suggested fix order

1. **H1:** rules check on `receiptURL`, a safe render helper, and opening links outside the WebView. Also run the read-only check for existing bad URLs.
2. **M1:** expense schema and `paidBy` rules. Decide the product rule for members recording someone else's payment first.
3. **M2:** revocable invite tokens and member removal.
4. **M3 and M4:** names from the roster only; invited members start with no UPI ID.
5. **M5:** App Check and rate limiting.
6. **L1–L6.**

Each fix should come with a regression test in `tests/securityAudit.rules.test.js`. The scratch probes P1–P8 can be turned into tests that assert the writes now **fail**. Rules changes need `firebase deploy --only firestore:rules` before they protect production.
