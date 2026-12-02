// Conceptual Security Rule Verification Matrix for Kintana AI
// 1. Unauthenticated read/write on /users/{userId} -> DENIED
// 2. User A reading/writing /users/{userB} or /users/{userB}/private/account -> DENIED
// 3. User A creating /users/{userA} with role: 'admin' -> DENIED (role locked to 'user')
// 4. User A updating /users/{userA} mutating uid or createdAt -> DENIED
// 5. Verified User A creating /publishedSites/ehdhd with ownerUid == userA and kintanaDomain == 'ehdhd.kintana' -> ALLOWED
// 6. User B updating or deleting /publishedSites/ehdhd owned by User A -> DENIED
// 7. Public get on /publishedSites/ehdhd -> ALLOWED; public list on /publishedSites -> DENIED
export const SECURITY_TEST_CASES = [
  'deny_unauthenticated_users_read_write',
  'deny_cross_user_profile_and_pii_access',
  'deny_role_escalation',
  'enforce_immutable_owner_and_createdAt',
  'allow_verified_owner_publish_site',
  'deny_non_owner_site_mutation',
  'allow_public_get_published_site_deny_list',
] as const;
