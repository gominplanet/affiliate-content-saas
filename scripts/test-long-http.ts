// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE 560 SECOND WAIT THAT ENDED AT 300.
//
// Node's fetch (undici) stops waiting for response headers at 300s whatever
// AbortSignal it is given. The generation worker "waited 560s" for
// /api/blog/generate and really gave up at 300, leaving the job running for the
// 720s stale pick-up to write the post a second time; schedule-publish reported
// failed schedules for posts that were scheduled. lib/long-http sends those two
// self-calls over node:https with the caller's budget as the only limit.
//
// This runs the transport against a local server (fast checks), and checks the
// two callers use it. LONG_HTTP_PROVE=1 adds the slow proof: a server that
// answers after 320s, which plain fetch cannot wait for.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { nodeHttp } from '../lib/long-http'
import { isTimeoutError } from '../lib/fetch-timeout'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${String(detail).slice(0, 200)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')
const live = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(?:\/\/|\*)/.test(l)).join('\n')

function serve(handler: (req: IncomingMessage, res: ServerResponse, body: string) => void): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => handler(req, res, body))
    })
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo
      resolve({ url: `http://127.0.0.1:${port}`, close: () => { srv.closeAllConnections?.(); srv.close() } })
    })
  })
}

void (async () => {
  // 1. A normal answer: body and headers sent, JSON read back.
  {
    const s = await serve((req, res, body) => {
      res.writeHead(200, { 'content-type': 'application/json', 'x-echo-method': req.method || '' })
      res.end(JSON.stringify({ got: JSON.parse(body || '{}'), auth: req.headers['x-mvp-service'] ?? null }))
    })
    const r = await nodeHttp.fetch(`${s.url}/api/blog/generate`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mvp-service': 'k' }, body: JSON.stringify({ videoId: 'v1' }), timeoutMs: 5_000 })
    const j = await r.json() as { got?: { videoId?: string }; auth?: string }
    check('a POST sends its body and headers and reads the JSON answer', r.ok && r.status === 200 && j.got?.videoId === 'v1' && j.auth === 'k' && r.headers.get('X-Echo-Method') === 'POST', JSON.stringify(j))
    s.close()
  }
  // 2. Redirects are handed back, never followed (the worker re-issues the POST itself).
  {
    const s = await serve((_req, res) => { res.writeHead(308, { location: '/elsewhere' }); res.end() })
    const r = await nodeHttp.fetch(`${s.url}/x`, { method: 'POST', body: '{}', timeoutMs: 5_000, redirect: 'manual' })
    check('a redirect comes back to the caller with its location', r.status === 308 && !r.ok && r.headers.get('location') === '/elsewhere')
    s.close()
  }
  // 3. The caller's budget is the limit, and it reads as a timeout to the worker.
  {
    const s = await serve(() => { /* never answers */ })
    const t0 = Date.now()
    let err: unknown = null
    try { await nodeHttp.fetch(`${s.url}/slow`, { method: 'POST', body: '{}', timeoutMs: 800 }) } catch (e) { err = e }
    const took = Date.now() - t0
    check('a silent server is given up on at timeoutMs', err !== null && took >= 750 && took < 3_000, took)
    check('as a timeout the worker recognises (left running, never requeued)', isTimeoutError(err), err instanceof Error ? `${err.name}: ${err.message}` : err)
    let err2: unknown = null
    try { await nodeHttp.fetch(`${s.url}/slow`, { method: 'POST', body: '{}', timeoutMs: 60_000, signal: AbortSignal.timeout(500) }) } catch (e) { err2 = e }
    check('a caller signal that fires first wins, also as a timeout', isTimeoutError(err2), err2 instanceof Error ? err2.message : err2)
    s.close()
  }
  // 4. A refused connection names the host and the cause.
  {
    const s = await serve(() => { /* unused */ })
    const dead = s.url
    s.close()
    await new Promise((r) => setTimeout(r, 100))
    let err: unknown = null
    try { await nodeHttp.fetch(`${dead}/x`, { timeoutMs: 3_000 }) } catch (e) { err = e }
    check('a refused connection says where and why', err instanceof Error && /Could not reach 127\.0\.0\.1:\d+ \(ECONNREFUSED\)/.test(err.message), err instanceof Error ? err.message : err)
  }
  // 5. No budget, no request.
  {
    let err: unknown = null
    try { await nodeHttp.fetch('http://127.0.0.1:1/x', { timeoutMs: 0 }) } catch (e) { err = e }
    check('a call without its own budget is refused', err instanceof Error && /timeoutMs/.test(err.message))
  }

  // 6. The two self-calls use it.
  const RUN = live(read('lib/generation-job-runner.ts'))
  const SP = live(read('app/api/blog/schedule-publish/route.ts'))
  check('the generation worker sends its generate call over node:https', /res = await nodeHttp\.fetch\(url, init\)/.test(RUN) && !/fetchWithTimeout\(url, init\)/.test(RUN))
  check('schedule-publish sends its generate call over node:https with its budget', /genRes = await nodeHttp\.fetch\(generateUrl, \{/.test(SP) && /timeoutMs: GENERATE_BUDGET_MS/.test(SP) && /signal: AbortSignal\.timeout\(GENERATE_BUDGET_MS\)/.test(SP))
  const lh = live(read('lib/long-http.ts'))
  check('the transport has no pooled socket and no header deadline of its own', /agent: false/.test(lh) && !/\bfetch\(/.test(lh.replace(/nodeHttp = \{ fetch: longFetch \}/, '')))

  // 7. Optional slow proof (LONG_HTTP_PROVE=1): plain fetch fails at 300s, this waits.
  if (process.env.LONG_HTTP_PROVE === '1') {
    const s = await serve((_req, res) => { setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') }, 320_000) })
    const t0 = Date.now()
    try {
      const r = await nodeHttp.fetch(`${s.url}/slow`, { method: 'POST', body: '{}', timeoutMs: 400_000, signal: AbortSignal.timeout(400_000) })
      check('an answer after 320s arrives (fetch gives up at 300s)', r.ok && (await r.json() as { ok?: boolean }).ok === true, `${(Date.now() - t0) / 1000}s`)
    } catch (e) {
      check('an answer after 320s arrives (fetch gives up at 300s)', false, `${(Date.now() - t0) / 1000}s ${e instanceof Error ? e.message : e}`)
    }
    s.close()
  }

  if (failures.length) {
    console.error(`test-long-http: ${failures.length} failed`)
    for (const f of failures) console.error(`  ✗ ${f}`)
    process.exit(1)
  }
  console.log(`test-long-http: all checks passed${process.env.LONG_HTTP_PROVE === '1' ? ' (with the 320s proof)' : ''}`)
})()
