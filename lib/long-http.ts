// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A REQUEST THAT CAN WAIT LONGER THAN FIVE MINUTES.
//
// Node's built-in fetch (undici) gives up on any response whose headers have
// not arrived within 300 seconds (headersTimeout), whatever AbortSignal the
// caller passed. Checked on Node 22: a server that answers after 320s, called
// with AbortSignal.timeout(400_000), failed at 301s with
// "fetch failed (UND_ERR_HEADERS_TIMEOUT)".
//
// That silently capped the two internal calls to /api/blog/generate, which
// answers only when the post is written (about five minutes on 2026-12-06):
//
//   lib/generation-job-runner   waited "560s" and really stopped at 300s, so
//                               the job was left running and written a second
//                               time at the 720s stale pick-up
//   /api/blog/schedule-publish  reported a failed schedule for posts that
//                               were scheduled
//
// This sends the request over node:http / node:https with a socket of its own
// (agent: false: no keep-alive pool, no idle timeout) and no header deadline
// from the transport. The caller's budget is the only limit: `timeoutMs` (a
// timer covering the headers AND the body) and, when given, `signal`.
//
// Use it ONLY for those internal self-calls. Everything else keeps
// fetchWithTimeout, whose short default is right for a provider that hangs.
//
// Called as `nodeHttp.fetch(url, init)`, with the same `timeoutMs` / `signal`
// names fetchWithTimeout takes, so scripts/test-internal-call-budget still
// sees a deadline-less call to a long route.

import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { TIMEOUT_ERROR_NAME, hostOf } from '@/lib/fetch-timeout'

export interface LongHttpInit {
  method?: string
  headers?: Record<string, string>
  body?: string
  /** The whole budget, headers and body, in ms. Required: this transport has no default. */
  timeoutMs: number
  /** Optional caller signal; whichever of it and timeoutMs fires first wins. */
  signal?: AbortSignal
  /** This transport never follows redirects; the caller does (accepted for symmetry with fetch init objects). */
  redirect?: 'manual'
}

/** The parts of a fetch Response the callers use. */
export interface LongHttpResponse {
  ok: boolean
  status: number
  headers: { get(name: string): string | null }
  text(): Promise<string>
  json(): Promise<unknown>
}

function makeResponse(status: number, headers: IncomingHttpHeaders, body: string): LongHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name: string) {
        const v = headers[name.toLowerCase()]
        if (v == null) return null
        return Array.isArray(v) ? v.join(', ') : String(v)
      },
    },
    text: async () => body,
    json: async () => JSON.parse(body),
  }
}

/** A deadline error that lib/fetch-timeout's isTimeoutError recognises, by
 *  name and by sentence, so a caller that must not requeue on a timeout
 *  (the generation worker) still sees one. */
function deadlineError(host: string, ms: number): Error {
  const e = new Error(`Request to ${host} timed out after ${Math.round(ms / 1000)}s`)
  e.name = TIMEOUT_ERROR_NAME
  return e
}

async function longFetch(url: string, init: LongHttpInit): Promise<LongHttpResponse> {
  const u = new URL(url)
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`Unsupported address for a long request: ${u.protocol}`)
  if (!(init.timeoutMs > 0)) throw new Error('A long request needs a timeoutMs of its own')
  const send = u.protocol === 'https:' ? httpsRequest : httpRequest
  const host = hostOf(url)
  const body = init.body != null ? Buffer.from(init.body, 'utf8') : null

  return new Promise<LongHttpResponse>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const onAbort = () => {
      const reason = init.signal?.reason as { name?: string } | undefined
      // AbortSignal.timeout fires a TimeoutError: say it as the same deadline.
      const err = reason && reason.name === 'TimeoutError'
        ? deadlineError(host, init.timeoutMs)
        : Object.assign(new Error(`Request to ${host} was aborted by its caller's deadline`), { name: TIMEOUT_ERROR_NAME })
      fail(err)
    }
    const cleanup = () => {
      if (timer) clearTimeout(timer)
      init.signal?.removeEventListener('abort', onAbort)
    }
    const fail = (err: Error) => {
      if (settled) return
      settled = true
      cleanup()
      req.destroy()
      reject(err)
    }

    const req = send(u, {
      method: init.method ?? 'GET',
      headers: { ...(init.headers ?? {}), ...(body ? { 'content-length': String(body.length) } : {}) },
      agent: false,
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('error', (e: Error) => fail(new Error(`Could not read the answer from ${host} (${e.message})`, { cause: e })))
      res.on('end', () => {
        if (settled) return
        settled = true
        cleanup()
        resolve(makeResponse(res.statusCode ?? 0, res.headers, Buffer.concat(chunks).toString('utf8')))
      })
    })
    req.on('error', (e: Error & { code?: string }) => {
      fail(new Error(`Could not reach ${host}${e.code ? ` (${e.code})` : ` (${e.message})`}`, { cause: e }))
    })

    timer = setTimeout(() => fail(deadlineError(host, init.timeoutMs)), init.timeoutMs)
    if (init.signal) {
      if (init.signal.aborted) { onAbort(); return }
      init.signal.addEventListener('abort', onAbort, { once: true })
    }
    if (body) req.write(body)
    req.end()
  })
}

/** `nodeHttp.fetch(url, { timeoutMs, signal, method, headers, body })`. */
export const nodeHttp = { fetch: longFetch }
