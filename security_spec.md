# Security Specification — Aegis HQ Firestore Rules

## 1. Data Invariants
1. Every document in `agentConfigs`, `projects`, `tasks`, `memories`, `conversations`, and `auditLogs` is strictly scoped to its authenticated, email-verified `ownerId == request.auth.uid`.
2. Private user profiles in `users/{userId}` can only be read or modified by `userId == request.auth.uid` or the verified admin account (`tol.yimdara@gmail.com`).
3. Every single-document operation validates the document ID against `^[a-zA-Z0-9_\-]+$` (max 128 chars).
4. Every string field enforces strict `.size()` bounds and every array field enforces strict `.size() <= MAX` plus first-element type validation.
5. `createdAt` and `updatedAt` timestamps must match `request.time` on creation/update; `ownerId` and `createdAt` are immutable after creation.
6. Terminal task statuses (`completed`, `failed`, `cancelled`) are locked against further non-admin mutations.
7. `auditLogs` and `conversations` are append-only (no updates; auditLogs cannot be deleted by regular users).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated read** of `/projects/proj_1` -> `PERMISSION_DENIED`.
2. **Cross-tenant read** of another user's `/tasks/task_other` -> `PERMISSION_DENIED`.
3. **Identity spoofing** creating `/tasks/task_spoof` with `ownerId: "victim_uid"` -> `PERMISSION_DENIED`.
4. **Shadow field injection** creating `/projects/proj_ghost` with extra key `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Path ID poisoning** creating `/projects/bad$id..traversal` -> `PERMISSION_DENIED`.
6. **Denial of Wallet** creating `/memories/mem_huge` with 1MB `content` string -> `PERMISSION_DENIED`.
7. **Unverified email write** where `email_verified: false` -> `PERMISSION_DENIED`.
8. **Admin email spoof** claiming `tol.yimdara@gmail.com` with `email_verified: false` -> `PERMISSION_DENIED`.
9. **Immutable ownerId hijack** updating `/tasks/task_1` to change `ownerId` -> `PERMISSION_DENIED`.
10. **Terminal state bypass** updating a `completed` task back to `running` -> `PERMISSION_DENIED`.
11. **Timestamp spoofing** creating `/tasks/task_time` with client-forged `createdAt` != `request.time` -> `PERMISSION_DENIED`.
12. **Audit log tampering** attempting `update` or `delete` on `/auditLogs/log_1` -> `PERMISSION_DENIED`.
