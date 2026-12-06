// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE WORKER WAITS FOR THE FIRST TRY (Seb, 2026-12-06: "look into the first
// try never finishes"). 99 of 117 queued blog posts took a second or third
// try, and every one had its post saved by the first try about six minutes in:
// the worker had stopped waiting at 290s while the route, running past 300s on
// Fluid Compute, finished on its own. The long wait is now the default.

import { readFileSync } from 'node:fs'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 200)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

const RUN = read('lib/generation-job-runner.ts'), WORKER = read('app/api/cron/process-generation-jobs/route.ts'), GEN = read('app/api/blog/generate/route.ts'), JOBS = read('lib/generation-jobs.ts')
const num = (s: string) => Number(s.replace(/_/g, ''))

check('the long wait is on unless it is turned off by name', /const LONG_RUN = process\.env\.GENERATION_LONG_RUN !== 'false'/.test(RUN))
const m = RUN.match(/const RUNNER_ABORT_MS = LONG_RUN \? ([0-9_]+) : ([0-9_]+)/)
const long = m ? num(m[1]) : 0, short = m ? num(m[2]) : 0
check('long enough for a post that takes about five minutes, with room', long >= 480_000, long)
const routeCap = Number((GEN.match(/export const maxDuration = (\d+)/) || [])[1] || 0) * 1000
const workerCap = Number((WORKER.match(/export const maxDuration = (\d+)/) || [])[1] || 0) * 1000
check('the worker stops waiting before the route is cut off, so a dead route is still noticed', long < routeCap, { long, routeCap })
check('and before the worker itself is cut off', long < workerCap, { long, workerCap })
const stale = Number(((JOBS.match(/staleSeconds = (\d+)/) || [])[1]) || 0) * 1000
check('a job is only picked up again after the route could no longer be running', stale > routeCap && stale > long, { stale, routeCap, long })
check('the short wait is still there for a deployment without Fluid Compute', short > 0 && short < 300_000, short)

if (failures.length) { console.error(`generation wait: ${failures.length} failed\n  ${failures.join('\n  ')}`); process.exit(1) }
console.log('generation wait: the worker waits for the first try (560s by default, 290s only when turned off), inside the route and worker caps, before the stale pick-up')
