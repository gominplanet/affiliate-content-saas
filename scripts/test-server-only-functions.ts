// A function that runs with full rights (security definer) and writes rows
// without checking who is asking must not be callable by members or by the
// site's public key. Postgres lets everyone run a new function unless it is
// revoked, so a migration that forgets the revoke hands the function to
// anyone (overnight audit, 2026-12-20: one could delete the whole Creator
// Connections catalogue). Migration 501 closed the ones found; this check
// fails when a new one appears.
//
// Run: npx tsx scripts/test-server-only-functions.ts

import { readFileSync, readdirSync } from 'fs'

const DIR = 'supabase/migrations'
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()

// Still callable by members on purpose: the dub credit balance is read with
// the member's own client (app/api/voice-clone/status). Spending another
// account's credits needs its id; dubbing sits with the dormant video tools.
const KNOWN_MEMBER_CALLABLE = new Set(['dub_credits_balance', 'dub_credits_spend'])

const fns = new Map<string, { file: string; definer: boolean; body: string }>()
const open = new Map<string, Record<string, boolean>>()
const closedByName = new Set<string>()

for (const f of files) {
  const s = readFileSync(`${DIR}/${f}`, 'utf8')
  const fnRe = /create\s+or\s+replace\s+function\s+(?:public\.)?(\w+)\s*\(([\s\S]*?)\)\s*returns([\s\S]*?)\$(\w*)\$([\s\S]*?)\$\4\$/gi
  for (let m; (m = fnRe.exec(s)); ) {
    fns.set(m[1], { file: f, definer: /security\s+definer/i.test(m[3]), body: m[5] })
  }
  const grantRe = /(grant|revoke)\s+(?:all|execute)(?:\s+privileges)?\s+on\s+function\s+(?:public\.)?(\w+)(?:\s*\([^)]*\))?\s*(?:to|from)\s+([^;]+);/gi
  for (let m; (m = grantRe.exec(s)); ) {
    const st = open.get(m[2]) ?? { public: true, anon: false, authenticated: false }
    for (const r of ['public', 'anon', 'authenticated']) {
      if (new RegExp(`\\b${r}\\b`, 'i').test(m[3])) st[r] = m[1].toLowerCase() === 'grant'
    }
    open.set(m[2], st)
  }
  // A revoke done by name in a loop (migration 501's form).
  if (/revoke execute on function %s from public, anon, authenticated/i.test(s)) {
    const list = s.match(/p\.proname\s+in\s*\(([\s\S]*?)\)/i)
    for (const n of (list?.[1] ?? '').match(/'(\w+)'/g) ?? []) closedByName.add(n.replace(/'/g, ''))
  }
}

const failures: string[] = []
for (const [name, fn] of fns) {
  if (!fn.definer) continue
  const body = fn.body.toLowerCase()
  if (!/\b(update|delete|insert)\b/.test(body)) continue
  if (body.includes('auth.uid()')) continue
  if (closedByName.has(name) || KNOWN_MEMBER_CALLABLE.has(name)) continue
  const st = open.get(name) ?? { public: true, anon: false, authenticated: false }
  const who = Object.entries(st).filter(([, v]) => v).map(([k]) => k)
  if (who.length) failures.push(`${name} (${fn.file}) writes with full rights and is callable by ${who.join(', ')}`)
}

for (const must of ['delete_stale_creator_campaigns', 'reclaim_stuck_scheduled_posts', 'merge_cc_catalog_step', 'dub_credits_add']) {
  if (!closedByName.has(must)) failures.push(`migration 501 no longer closes ${must}`)
}

if (failures.length) {
  console.error(`server-only functions: ${failures.length} open\n  ` + failures.join('\n  '))
  process.exit(1)
}
console.log(`server-only functions: every full-rights writer is closed to members (${closedByName.size} closed by migration 501)`)
