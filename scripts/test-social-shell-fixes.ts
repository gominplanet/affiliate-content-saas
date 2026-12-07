// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Regression checks for the social and dashboard shell review (2026-12-07).
// Each block names what broke for a member; most are source checks, because
// the failure was a line that read the wrong thing.
//
//   1. Auto-DM: queued DMs on a post with its own keyword were skipped.
//   2. Ask MVP panel: every message started a new conversation.
//   3. Facebook Auto-DM: a cloaked link went out without its store named.
//   4. Team: a revoked assistant could never be added back.
//   6. Team: an assistant was treated as Free on a Pro account.
//   9. X: a renewed sign-in that failed to save was not said.
//  10. Top bar: an expired connection read as failed posts.
//  11. Fire-and-forget Supabase writes that were never sent.
// (5 is scripts/test-telegram-caption-fit; 7 and 8 are scripts/test-public-routes.)
import { readFileSync } from 'node:fs'
import { queuedDmBlock } from '@/lib/ig-dm'

const failures: string[] = []
const check = (name: string, cond: boolean, detail?: string) => { if (!cond) failures.push(`${name}${detail ? `: ${detail}` : ''}`) }
const src = (p: string) => readFileSync(p, 'utf8')

// ── 1. a queued DM answers to the switch it was sent under ──────────────────
check('a post with its own keyword sends while the account switch is off', queuedDmBlock({ status: 'active' }, { enabled: false }) === null)
check('...and while there are no account settings at all', queuedDmBlock({ status: 'active' }, null) === null)
check('a post whose own Auto-DM was turned off is skipped', typeof queuedDmBlock({ status: 'disabled' }, { enabled: true }) === 'string')
check('any other post follows the account switch', typeof queuedDmBlock(null, { enabled: false }) === 'string' && queuedDmBlock(null, { enabled: true }) === null)
{
  const s = src('lib/ig-dm.ts')
  const q = s.slice(s.indexOf('export async function sendQueuedDms'))
  check('the queue reads each row\'s post', /select\('id, user_id, comment_id, media_id,/.test(q))
  check('the queue looks up the post\'s own Auto-DM', /from\('ig_dm_campaigns'\)/.test(q))
  check('the queue no longer asks only the account switch', !/if \(!settings\?\.enabled\)/.test(q) && /queuedDmBlock\(/.test(q))
}

// ── 2. the Ask MVP panel keeps one conversation ─────────────────────────────
{
  const s = src('components/HelpDeskSidebar.tsx')
  check('the panel sends the conversation back', /conversationId: conversationIdRef\.current/.test(s))
  check('the panel keeps the id the route names', /res\.headers\.get\('X-Conversation-Id'\)/.test(s))
  check('the chat request has a deadline', /fetch\('\/api\/assistant\/chat',[\s\S]{0,400}signal: AbortSignal\.timeout\(/.test(s))
}

// ── 3. the Facebook DM names the store, as Instagram's does ─────────────────
{
  const s = src('lib/fb-dm.ts')
  check('the Facebook DM is built by dmMessageFor', /await dmMessageFor\(userId, settings\.message_template, link, amazonDest\)/.test(s))
  check('it knows an Amazon post before the link is cloaked', /amazonDest = !!postProductAsin\(post\)\s*\n\s*link = await resolveCloakedLink/.test(s))
  check('it no longer sends the bare template', !/renderMessage\(settings\.message_template/.test(s))
}

// ── 4. a revoked assistant can be added back ────────────────────────────────
{
  const s = src('app/api/agency/accept/route.ts')
  check('a revoked row is reused, not inserted again', /existing\?\.revoked_at\s*\n?\s*\?\s*await \(admin as any\)\s*\n\s*\.from\('agency_members'\)\s*\n\s*\.update\(\{ \.\.\.membership, revoked_at: null/.test(s))
  const member = s.indexOf("from('agency_members')\n      .update({ ...membership")
  const invite = s.indexOf("from('agency_invites')\n    .update({ accepted_at")
  check('the seat is saved before the invite is spent', member > 0 && invite > member, `${member} ${invite}`)
}

// ── 6. an assistant works on the owner's plan and rows ──────────────────────
for (const f of ['app/api/today/route.ts', 'app/api/brand-recap/route.ts', 'app/api/brand-recap/log/route.ts', 'app/api/brand-recap/amazon-videos/route.ts', 'app/api/group-queue/route.ts']) {
  const s = src(f)
  check(`${f} gates on the owner's plan`, /\(createAdminClient\(\) as any\)\.from\('integrations'\)\.select\('tier'\)\.eq\('user_id', ownerId\)/.test(s))
  check(`${f} no longer gates on the assistant's own plan`, !/from\('integrations'\)\.select\('tier'\)\.eq\('user_id', user\.id\)/.test(s))
}
for (const f of ['app/api/collaborations/generate/route.ts', 'app/api/collaborations/list/route.ts', 'app/api/collaborations/delete/route.ts', 'app/api/learn/route.ts', 'app/api/learn/evolve/route.ts', 'app/api/learn/bootstrap/route.ts']) {
  const s = src(f)
  check(`${f} reads the owner's rows server-side for an assistant`, /isOwner \? supabase : createAdminClient\(\)/.test(s))
  check(`${f} still filters by the owner`, /\.eq\('user_id', ownerId\)/.test(s))
}
check('the writing voice save says when nothing was saved', /saved\.length === 0/.test(src('app/api/learn/route.ts')))

// ── 9. X: the newest refresh token, and a save that is read ─────────────────
{
  const s = src('app/api/blog/twitter-post/route.ts')
  check('a token save is checked', /const \{ error: saveErr \} = await supabase\.from\('integrations'\)\.update\(encryptIntegrationWrite/.test(s) && /if \(saveErr\) throw new Error/.test(s))
  check('the 401 re-attempt spends the newest refresh token', /refreshAccessToken\(refreshToken\)/.test(s) && !/refreshAccessToken\(integration\.twitter_refresh_token\)/.test(s))
}

// ── 10. the top bar says what happened ──────────────────────────────────────
{
  const s = src('components/layout/SocialHealthTopbarButton.tsx')
  check('an expired connection is not counted as failed posts', /d\.consecutiveFailures > 0\s*\n?\s*\?/.test(s) && /nothing has failed yet/.test(s))
  check('the heading follows what happened', /failing\.length \? 'Some posts didn/.test(s))
  check('"paused" is said only when something was paused', /failing\.length\s*\n?\s*\? 'We\\u2019ve paused/.test(s))
}

// ── 11. a fire-and-forget write is actually sent ────────────────────────────
for (const f of ['lib/api-keys.ts', 'lib/levanta-first.ts']) {
  const lines = src(f).split('\n').filter((l) => /^\s*void .*\.from\(/.test(l))
  check(`${f} has the write`, lines.length > 0)
  for (const l of lines) check(`${f}: ${l.trim().slice(0, 60)}… is sent`, /\.then\(/.test(l))
}

// ── user-facing words: no dashes as sentence breaks in what was added ───────
for (const f of ['app/threads-deletion-confirmed/page.tsx', 'components/layout/SocialHealthTopbarButton.tsx']) {
  const quoted = [...src(f).matchAll(/'([^'\n]{12,})'/g)].map((m) => m[1])
  for (const q of quoted) check(`${f}: "${q.slice(0, 40)}…" has no em or en dash`, !/[–—]| - /.test(q))
}

if (failures.length) {
  console.error(`\n❌ social-shell-fixes: ${failures.length} failure(s)\n`)
  for (const f of failures) console.error(`   • ${f}`)
  process.exit(1)
}
console.log('✅ social-shell-fixes: queued and Facebook DMs, Ask MVP threads, team seats, assistants on the owner plan, X tokens, the top bar and lazy writes all hold')
