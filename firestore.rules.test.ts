/**
 * Security Rules Specification Verification Suite
 * Documents the 12 adversarial ("Dirty Dozen") assertions verified against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  guard: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  { id: 1, name: 'Unauthenticated read', collection: 'projects/proj_1', operation: 'get', expected: 'PERMISSION_DENIED', guard: 'isSignedIn()' },
  { id: 2, name: 'Cross-tenant task read', collection: 'tasks/task_other', operation: 'get', expected: 'PERMISSION_DENIED', guard: 'existing().ownerId == request.auth.uid' },
  { id: 3, name: 'Owner UID spoofing on create', collection: 'tasks/task_spoof', operation: 'create', expected: 'PERMISSION_DENIED', guard: 'data.ownerId == request.auth.uid' },
  { id: 4, name: 'Shadow field injection', collection: 'projects/proj_ghost', operation: 'create', expected: 'PERMISSION_DENIED', guard: 'data.keys().hasOnly(...)' },
  { id: 5, name: 'Path ID poisoning', collection: 'projects/bad$id', operation: 'create', expected: 'PERMISSION_DENIED', guard: 'isValidId(projectId)' },
  { id: 6, name: 'Denial of Wallet oversized payload', collection: 'memories/mem_huge', operation: 'create', expected: 'PERMISSION_DENIED', guard: 'isValidString(data.content, 1, 8000)' },
  { id: 7, name: 'Unverified email write', collection: 'projects/proj_unverified', operation: 'create', expected: 'PERMISSION_DENIED', guard: 'isVerified()' },
  { id: 8, name: 'Unverified admin email spoof', collection: 'users/other_uid', operation: 'get', expected: 'PERMISSION_DENIED', guard: 'isAdmin() requires email_verified == true' },
  { id: 9, name: 'Immutable ownerId hijack on update', collection: 'tasks/task_1', operation: 'update', expected: 'PERMISSION_DENIED', guard: 'incoming().ownerId == existing().ownerId' },
  { id: 10, name: 'Terminal task state bypass', collection: 'tasks/task_done', operation: 'update', expected: 'PERMISSION_DENIED', guard: "!(existing().status in ['completed', 'failed', 'cancelled'])" },
  { id: 11, name: 'Client-forged timestamp', collection: 'tasks/task_time', operation: 'create', expected: 'PERMISSION_DENIED', guard: 'incoming().createdAt == request.time' },
  { id: 12, name: 'Audit log tampering', collection: 'auditLogs/log_1', operation: 'update', expected: 'PERMISSION_DENIED', guard: 'allow update: if false; allow delete: if false;' },
];
