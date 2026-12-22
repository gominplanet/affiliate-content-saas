// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT A TEAM MEMBER DOES USES THE OWNER'S ALLOWANCE (Seb, 2026-12-20: "if
// you invite VAs to your account, they are going to use your allowance, not
// their own made up new allowance"). A team member is someone the owner
// invited on the Team page (agency_members): they sign in as themselves and
// work in the owner's account. Every AI use, post, pin, thumbnail, X post,
// Co-Pilot run and the AI ceiling count on the owner's account, under the
// owner's plan (lib/billing-owner allowanceOwnerOf).
//
// TRYBE IS THE ONE EXCEPTION. A team member stays on their own plan there
// (Seb, same day: "Team members stay on their own plan"): TRYBE reads their
// own TRYBE MVP Free or Plus, so what they use in TRYBE counts on their own
// account. These are TRYBE's AI uses, by the feature name ai_usage records.
//
// SALES TRACKING STAYS ON THE OWNER'S PLAN (Seb, 2026-12-22: "yes it should"):
// there a team member works on the owner's TRYBE records, so it reads the
// owner's plan, as it always has. Kept as it is on purpose.
// Pure, no imports.

const OWN_PLAN_PREFIXES = ['trybe_', 'studio_']
const OWN_PLAN_FEATURES = new Set([
  // TRYBE ads the (dormant) Review Editor edits, counted in TRYBE's allowance.
  'review_edit_trybe',
  // The Video Builder's music beds, a TRYBE tool (dormant with video editing).
  'music_bed',
])

/** True when this use counts on the team member's own plan (TRYBE), false
 *  when it counts on the owner of the account they work in. Pure. */
export function countsOnOwnPlan(feature: string | null | undefined): boolean {
  const f = String(feature || '')
  if (OWN_PLAN_FEATURES.has(f)) return true
  return OWN_PLAN_PREFIXES.some((p) => f.startsWith(p))
}

/** True when every feature a cap counts is TRYBE's, so the count stays on the
 *  team member's own account. A cap mixing both counts on the owner. Pure. */
export function allCountOnOwnPlan(features: readonly string[]): boolean {
  return features.length > 0 && features.every((f) => countsOnOwnPlan(f))
}
