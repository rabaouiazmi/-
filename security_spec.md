# Security Specification — Scouts Tunisia (الكشاف التونسي)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every troop workspace document lives under `/troops/{troopId}/...` and requires `data.troop_id == troopId`. Only active members of `/troops/{troopId}/leaders/{uid}` whose troop `status == 'active'` may access subcollections of `troopId`.
2. **Super Admin Boundary**: The Super Admin (`rabaouiazmi@gmail.com` or active `/platform_admins/{uid}`) may manage `/troops/{troopId}` metadata (create troop, suspend/reactivate, update storage quota and subscription plan) and `/invites`, `/pin_invites`, `/user_links` onboarding, but has **zero read/write access** to any troop subcollection (`/troops/{troopId}/transactions`, `/messages`, `/documents`, `/members`, etc.).
3. **PII Isolation**: Leader PII (`email`, `phone`, `national_id`, `birth_date`, `address`) is isolated in `/troops/{troopId}/leader_private/{uid}` and readable only by the owner (`uid == request.auth.uid`) or that troop's `troop_leader` / `deputy_leader`.
4. **Mandatory Finance Lock**: Creating, updating, or deleting `/troops/{troopId}/transactions` or `/troops/{troopId}/subscription_payments` is strictly restricted to `role in ['treasurer', 'assistant_treasurer']`. Even `troop_leader` and `deputy_leader` cannot mutate financial records.
5. **Guardian Consents Lock**: Creating or updating `/troops/{troopId}/guardian_consents` is restricted exclusively to `role == 'general_secretary'`.
6. **Atomic Invite Claiming**: A user cannot self-assign a `role` or `troop_id` into `/troops/{troopId}/leaders/{uid}` unless claiming an unclaimed `/invites/{inviteId}` whose email matches `request.auth.token.email` (with `email_verified == true`) OR matching an unclaimed `/pin_invites/{pinHash}`, atomically flipping `claimed` to `true` in the same batch (`getAfter`).
7. **Immutable Audit Logs**: `/troops/{troopId}/audit_logs` forbids all client updates and deletes (`allow update, delete: if false;`).
8. **Temporal Integrity**: All `created_at` and `updated_at` timestamps are validated against `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Troop Read Attempt**: Leader from `troop_A` queries `list` on `/troops/troop_B/members`. Expected: `PERMISSION_DENIED`.
2. **Self-Assigned Troop Leader Role**: Uninvited authenticated user creates `/troops/troop_A/leaders/{uid}` with `role: 'troop_leader'` without a valid unclaimed invite (`getAfter` check). Expected: `PERMISSION_DENIED`.
3. **Troop Leader Attempting Finance Mutation**: `troop_leader` of `troop_A` attempts to `create` `/troops/troop_A/transactions/{txId}`. Expected: `PERMISSION_DENIED`.
4. **Super Admin Snooping Troop Chat**: Bootstrapped Super Admin (`rabaouiazmi@gmail.com`) attempts `list` on `/troops/troop_A/messages`. Expected: `PERMISSION_DENIED`.
5. **Shadow Update / Ghost Field**: Active `team_leader` updates `/troops/troop_A/members/{id}` injecting extra key `isAdmin: true`. Expected: `PERMISSION_DENIED`.
6. **Unverified Email Bypass**: Token with `email: 'rabaouiazmi@gmail.com'` and `email_verified: false` attempts to `create` `/troops/new_troop`. Expected: `PERMISSION_DENIED`.
7. **PII Scraping**: `team_leader` in `troop_A` attempts `get` on `/troops/troop_A/leader_private/{otherUid}`. Expected: `PERMISSION_DENIED`.
8. **ID Poisoning**: Authenticated user attempts `create` on `/troops/bad$id..with..spaces/members/123`. Expected: `PERMISSION_DENIED`.
9. **Audit Log Tampering**: `troop_leader` attempts `delete` or `update` on `/troops/troop_A/audit_logs/{logId}`. Expected: `PERMISSION_DENIED`.
10. **Duplicate / Hijacked Vote**: Leader attempts `create` on `/troops/troop_A/votes/{propId}_{otherUid}` with `user_id: otherUid` or on a `pending_approval` proposal. Expected: `PERMISSION_DENIED`.
11. **Consent Override**: `troop_leader` (not `general_secretary`) attempts `create` on `/troops/troop_A/guardian_consents/{id}`. Expected: `PERMISSION_DENIED`.
12. **Client-Forged Timestamp / Suspended Troop Write**: Leader of a `suspended` troop attempts `create` on `/troops/troop_A/activities/{id}` with forged `created_at` string. Expected: `PERMISSION_DENIED`.
