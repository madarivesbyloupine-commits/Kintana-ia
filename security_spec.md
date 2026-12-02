# Security Specification — Kintana AI

## 1. Authentication & Identity
- Authentication via Firebase Auth (`GoogleAuthProvider` / `signInWithPopup`) with `email_verified == true` enforced for write operations.
- Users complete a registration profile (`displayName`, `username`, optional `phone`, `preferredLanguage`) persisted in Firestore.

## 2. PII & Collection Isolation
- `/users/{userId}` stores only workspace state (`uid`, `displayName`, `username`, `role`, `planId`, `planName`, `credits`, timestamps). Readable and writable exclusively by `request.auth.uid == userId`. `role` is locked to `'user'`.
- `/users/{userId}/private/{docId}` isolates PII (`email`, optional `phone`) and is strictly restricted to `request.auth.uid == userId`.
- `/publishedSites/{slug}` stores published `.kintana` web/app deployments. Public `get` by `slug` is permitted for live rendering; `list`, `create`, `update`, and `delete` require verified ownership (`ownerUid == request.auth.uid`).

## 3. Input & Mutation Invariants
- All document IDs (`userId`, `docId`, `slug`) are regex-validated and length-bounded.
- All string fields enforce `.size()` upper/lower bounds.
- `createdAt` is immutable on update and validated against `request.time`; `updatedAt` must equal `request.time` on writes.
- Default deny (`match /{document=**} { allow read, write: if false; }`) closes all unlisted paths.
