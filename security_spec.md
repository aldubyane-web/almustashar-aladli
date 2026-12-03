# Security Specification — Al-Mustashar Al-Adli (المستشار العدلي الذكي)

## 1. Data Invariants
1. **Strict Tenant Isolation (`userId`)**: Every user document (`/users/{userId}`) and every sub-document (`/users/{userId}/deeds/{deedId}`, `/memoranda/{memoId}`, `/consultations/{consultationId}`) is readable, writable, and deletable ONLY by `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`).
2. **Master Gate Parent Existence**: No sub-document (`deed`, `memorandum`, `consultation`) can be created unless the parent `/users/{userId}` document exists.
3. **Immutable Ownership & Creation Time**: `userId` and `createdAt` can never be altered after document creation; `createdAt` and `updatedAt` must equal `request.time`.
4. **Volumetric & Schema Guarding**: Every string field enforces strict `.size()` upper bounds; every document enforces `keys().hasAll(...) && keys().hasOnly(...)` on create and action-scoped `affectedKeys().hasOnly(...)` on update.
5. **No Blanket Reads**: `allow list` on `/users` is denied (`if false;`); `allow list` on user subcollections explicitly verifies `isOwner(userId) && resource.data.userId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: User A reads `/users/userB` or `/users/userB/deeds/deed1`.
2. **Users Collection Scrape**: User A calls `list` on `/users`.
3. **Owner Spoofing on Create**: User A creates `/users/userA/deeds/d1` with `{ userId: "userB", ... }`.
4. **Shadow Field Injection**: User A creates or updates `/users/userA` with extra ghost key `{ isAdmin: true }`.
5. **Unverified Email Write**: User with `email_verified: false` writes to `/users/userA`.
6. **Orphaned Subcollection Write**: User A creates `/users/userA/deeds/d1` before `/users/userA` exists.
7. **Timestamp Forgery**: User A sets `createdAt` to a past client date instead of `request.time`.
8. **Immutable Field Tampering**: User A updates `createdAt` or `userId` on an existing deed.
9. **Path ID Poisoning**: User A writes to `/users/userA/deeds/../../../etc` or a 200-char invalid ID.
10. **Invalid Subscription Price**: User A updates `subscriptionPriceSar` to `999999` or negative `-50`.
11. **Value Poisoning on Allowed Key**: User A updates `displayName` to a 500KB string or boolean.
12. **Unauthenticated Delete**: Anonymous caller attempts to delete `/users/userA/deeds/d1`.
