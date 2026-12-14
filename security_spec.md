# Firestore Security Specification

## 1. Data Invariants
1. **User PII Isolation**: `/users/{userId}` can only be read, created, or updated by `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`).
2. **Child Ownership Invariant**: Every `/children/{childId}` document must bind `parentId == request.auth.uid` on creation and preserve `parentId` and `createdAt` immutably on updates.
3. **Master Gate Subcollections**: Every document inside `geofences`, `locations`, `alerts`, and `usageLogs` under `/children/{childId}` must verify that the parent `/children/{childId}` document exists and belongs to `request.auth.uid`, and `parentId` on the subcollection document must match `request.auth.uid`.
4. **Strict Key & Size Guards**: Every string field enforces `.size()` bounds; every array (`blockedDomains`, `blockedCategories`) enforces max length and first-element type checks; every document ID enforces `^[a-zA-Z0-9_\-]+$` up to 128 chars.
5. **Server Timestamp Integrity**: All `createdAt`, `updatedAt`, and `recordedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on User Create**: `{ uid: "u1", displayName: "A", email: "a@b.com", isAdmin: true, createdAt: serverTimestamp, updatedAt: serverTimestamp }` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Child Create**: `{ parentId: "victimUid", name: "Kid", ... }` signed in as `attackerUid` -> `PERMISSION_DENIED`.
3. **PII Blanket Read on Another User**: `get(/users/victimUid)` signed in as `attackerUid` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: Creating `/children/c1` when `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
5. **Document ID Poisoning**: Creating `/children/../../etc/passwd` or 200-char ID -> `PERMISSION_DENIED`.
6. **Unbounded Array / Denial of Wallet**: Updating `blockedDomains` with 100 entries -> `PERMISSION_DENIED`.
7. **Array Type Poisoning**: Updating `blockedDomains` with `[12345]` -> `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: Updating `parentId` or `createdAt` on `/children/c1` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Setting `updatedAt` to a backdated client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
10. **Orphaned Subcollection Write**: Creating `/children/nonexistent/geofences/g1` -> `PERMISSION_DENIED`.
11. **Cross-Tenant List Scraping**: Querying `collection(db, "children")` without `where("parentId", "==", uid)` -> `PERMISSION_DENIED`.
12. **Out-of-Range Telemetry Injection**: Writing `lastBattery: 999` or `lastLat: 250` -> `PERMISSION_DENIED`.
