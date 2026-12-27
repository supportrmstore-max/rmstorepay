# Security Specification — ArusPay Firestore Rules

## 1. Data Invariants
1. Every merchant profile at `/merchants/{uid}` belongs strictly to the authenticated, email-verified user whose `request.auth.uid == uid` and `ownerId == uid`.
2. Every subcollection document (`deposits`, `mutations`, `webhookLogs`) under `/merchants/{uid}` requires the parent merchant document to exist and belong to `request.auth.uid` (Master Gate).
3. Deposit invoices must satisfy `totalAmount == amount + uniqueCode`, `fee == 0`, `amount` within `[1000, 50000000]`, and `uniqueCode` within `[0, 999]`.
4. `invoiceId` must strictly match `^ARP-[0-9]{8}-[A-Z0-9]{4,8}$`.
5. `createdAt` must equal `request.time` on creation and never change on update; `updatedAt` must equal `request.time` on update.
6. Terminal state locking: once a deposit's `status` transitions out of `'pending'` (`'paid'`, `'expired'`, or `'cancelled'`), no further updates are permitted.
7. List queries on every collection must explicitly bind `resource.data.ownerId == request.auth.uid` and `uid == request.auth.uid`.
8. Document IDs must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
9. No shadow / extra fields are permitted on create (`hasAll` + `hasOnly`) or update (`affectedKeys().hasOnly`).
10. Webhook test URLs are validated server-side against private, loopback, and link-local IP ranges to prevent SSRF.

## 2. "Dirty Dozen" Malicious Payloads (All Must Return `PERMISSION_DENIED`)
1. **Cross-tenant read**: User B attempts `get /merchants/userA/deposits/dep1`.
2. **Identity spoofing on create**: User A creates `/merchants/userA/deposits/dep1` with `ownerId: "userB"`.
3. **Unverified email write**: User with `email_verified: false` attempts to create `/merchants/userA`.
4. **Shadow field injection**: User A creates a merchant with extra ghost field `isAdmin: true`.
5. **Fee/total tampering**: User A creates a deposit with `amount: 50000, uniqueCode: 123, totalAmount: 1000, fee: 0`.
6. **Negative amount injection**: User A creates a mutation with `amount: -50000`.
7. **Terminal state overwrite**: User A attempts to update a deposit whose existing `status` is `'paid'` back to `'pending'`.
8. **Immutable field tampering**: User A attempts to update a deposit's `invoiceId` or `createdAt`.
9. **Client timestamp forgery**: User A creates a deposit with a backdated `createdAt` timestamp instead of `serverTimestamp()`.
10. **ID poisoning**: User A attempts to create a deposit at path `/merchants/userA/deposits/../../bad$id`.
11. **Oversized string DoS**: User A sets `staticQrisPayload` to a 5,000-character string.
12. **Unscoped list scraping**: User B attempts `list /merchants/userA/mutations` without owning `userA`.
