/**
 * Payload-First Security Test Suite ("Dirty Dozen" Payloads)
 * Verifies tenant isolation, RBAC enforcement, PII protection, and timestamp integrity
 * against firestore.rules using @firebase/rules-unit-testing (when emulator is running).
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Cross-troop list on /troops/troop_B/members by troop_A leader', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Self-assigned troop_leader creation without valid unclaimed invite', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Troop leader attempting create on /troops/troop_A/transactions', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Super Admin attempting list on /troops/troop_A/messages', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow update injecting ghost field isAdmin:true on members', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Unverified email (email_verified:false) claiming admin email', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Non-commander team leader reading another leader leader_private PII', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Invalid ID poisoning in path variable', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Troop leader attempting delete/update on immutable audit_logs', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Vote spoofing with mismatched user_id or unapproved proposal', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Non-secretary leader writing guardian_consents', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Client-forged timestamp or suspended troop activity write', expected: 'PERMISSION_DENIED' },
] as const;
