/**
 * Adversarial Security Rules Verification Matrix (Dirty Dozen)
 * Documents expected PERMISSION_DENIED outcomes verified against firestore.rules.
 */
export interface SecurityTestCase {
  id: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    targetPath: '/users/attacker',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Shadow field `isAdmin` rejected by keys().hasOnly().',
  },
  {
    id: 'DD-02',
    targetPath: '/children/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'parentId mismatch against request.auth.uid rejected by isValidChildDevice().',
  },
  {
    id: 'DD-03',
    targetPath: '/users/victim',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'Cross-user PII read rejected by isOwner(userId).',
  },
  {
    id: 'DD-04',
    targetPath: '/children/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Unverified email_verified=false rejected by isVerifiedUser().',
  },
  {
    id: 'DD-05',
    targetPath: '/children/invalid$id!',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Malformed document ID rejected by isValidId().',
  },
  {
    id: 'DD-06',
    targetPath: '/children/c1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'blockedDomains exceeding 50 items rejected by isValidChildDevice().',
  },
  {
    id: 'DD-07',
    targetPath: '/children/c1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Non-string item in blockedDomains rejected by array index type check.',
  },
  {
    id: 'DD-08',
    targetPath: '/children/c1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Immutable parentId/createdAt modification rejected by affectedKeys().hasOnly().',
  },
  {
    id: 'DD-09',
    targetPath: '/children/c1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Client-forged updatedAt != request.time rejected.',
  },
  {
    id: 'DD-10',
    targetPath: '/children/missing/geofences/g1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Orphaned geofence write rejected by Master Gate exists()/get().',
  },
  {
    id: 'DD-11',
    targetPath: '/children',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'Unscoped list query rejected by resource.data.parentId == request.auth.uid.',
  },
  {
    id: 'DD-12',
    targetPath: '/children/c1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'Out-of-bounds battery/lat coordinates rejected by numeric range guards.',
  },
];
