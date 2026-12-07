// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE PLAN AND BILLING FIELDS ARE WRITTEN BY THE SERVER ONLY (migration 393,
// last redefined in 484). The integrations row's policy lets a signed-in
// member write their own row, so every column that grants a plan has to be
// pinned by the guard trigger, or a member can set it from the browser.
// Migration 479 added trybe_plan and trybe_plan_status without that, and any
// free member could give themselves TRYBE MVP Plus. This holds the newest
// guard to every entitlement column a migration ever added, so the next new
// one cannot be forgotten the same way. Static, no database.

import { readFileSync, readdirSync } from 'node:fs'
import { missingPlanColumn } from '../lib/trybe-plan-server'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 300)}` : ''}`) }

const DIR = 'supabase/migrations'
const files = readdirSync(DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
const guards = files.filter((f) => /create or replace function public\.integrations_guard_billing\(\)/.test(readFileSync(`${DIR}/${f}`, 'utf8')))
const newest = guards[guards.length - 1]
check('a guard migration exists', !!newest)
const G = newest ? readFileSync(`${DIR}/${newest}`, 'utf8') : ''
// The function body only: the comments above it may say anything.
const body = G.slice(G.indexOf("if tg_op = 'INSERT' then"))
const insertPart = body.slice(0, body.indexOf('\n  else\n'))
const updatePart = body.slice(body.indexOf('\n  else\n'), body.indexOf('end if;\n  return new;'))

// Every column that grants a plan, and every one a migration added since.
const ENTITLEMENT = /^(tier|trybe_plan\w*|stripe_customer_id|stripe_subscription_id|subscription_\w+|subscribed_at|limits_cohort|legacy_creator_newsletter)$/
const added = new Set<string>(['tier', 'stripe_customer_id', 'stripe_subscription_id', 'subscription_status', 'subscription_period_start', 'subscription_period_end'])
for (const f of files) {
  const sql = readFileSync(`${DIR}/${f}`, 'utf8')
  for (const m of sql.matchAll(/alter table public\.integrations add column if not exists (\w+)/g)) if (ENTITLEMENT.test(m[1])) added.add(m[1])
}
check('the TRYBE MVP Plus columns are among them', added.has('trybe_plan') && added.has('trybe_plan_status'), [...added])
for (const col of added) {
  check(`the guard keeps ${col} on a member's update`, new RegExp(`new\\.${col} := old\\.${col};`).test(updatePart), newest)
  check(`the guard resets ${col} on a member's insert`, new RegExp(`new\\.${col} := `).test(insertPart), newest)
}
check('a new row starts with no TRYBE MVP Plus plan', /new\.trybe_plan := null;/.test(insertPart) && /new\.trybe_plan_status := null;/.test(insertPart))
check('it is the server key that may write them: only a signed-in session is held', /if coalesce\(auth\.role\(\), ''\) <> 'authenticated' then return new; end if;/.test(G))
check('safe to run twice: columns if not exists, create or replace, the trigger dropped first',
  /create or replace function public\.integrations_guard_billing\(\)/.test(G) && /drop trigger if exists integrations_guard_billing on public\.integrations;/.test(G)
  && /add column if not exists trybe_plan text;/.test(G) && /add column if not exists trybe_plan_status text;/.test(G) && /Safe to run twice/.test(G))
check('the guard is migration 484 or later', parseInt(newest || '0', 10) >= 484, newest)

// What reads as "the plan's columns are missing", and what does not.
check('a missing column is read as missing', missingPlanColumn({ code: '42703', message: 'column integrations.trybe_plan does not exist' }) && missingPlanColumn({ code: 'PGRST204', message: "Could not find the 'trybe_plan' column of 'integrations' in the schema cache" }))
check('a network failure or a timeout is not', !missingPlanColumn({ code: '', message: 'TypeError: fetch failed' }) && !missingPlanColumn({ code: '57014', message: 'canceling statement due to statement timeout' }) && !missingPlanColumn(null))

if (failures.length) { console.error(`billing-guard: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log(`✅ billing-guard: ${newest} keeps every plan column (${added.size}) out of a member's reach, TRYBE MVP Plus included`)
