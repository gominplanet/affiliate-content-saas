// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// NO READ, NO WRITE.
//
// The plugin's save REPLACES the whole affiliateos_customizations option. The
// Customize, Themes, Brand sync and newsletter writers read it, merge, and post
// it back; on a failed read they posted anyway, over nothing, and the blog lost
// its Brand Profile (Customize, Themes) or every other setting (Brand sync,
// newsletter) while the screen said "pushed". The usual trigger: a stale
// Application Password, which WordPress refuses on ANY REST route, while the
// write went through the proxy, which does not use it.
//
// lib/wp-customizations-read reads through the proxy, then directly, then
// without the refused credentials, and a writer that still has no read does not
// post. Checked here against a local stand-in for the plugin, and in the three
// writers.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { readWpCustomizations, asCustomizations, customizationsNotReadWords } from '../lib/wp-customizations-read'

const failures: string[] = []
const check = (name: string, ok: boolean, detail?: unknown) => { if (!ok) failures.push(`${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 200)}` : ''}`) }
const read = (p: string) => readFileSync(p, 'utf8')

type Mode = { proxy: 'ok' | '401' | 'absent'; basic: 'ok' | '401' | '500' | 'html'; anon: 'ok' | 'empty' | '403' }
const OPTION = { profile: { primaryColor: '#ff0066', brandName: 'Wine Club' }, blogLook: 'night' }

function plugin(mode: Mode): Promise<{ url: string; close: () => void; hits: string[] }> {
  const hits: string[] = []
  return new Promise((resolve) => {
    const srv = createServer((req: IncomingMessage, res: ServerResponse) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        const json = (status: number, data: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)) }
        if (req.url === '/wp-json/affiliateos/v1/proxy') {
          hits.push('proxy')
          if (mode.proxy === 'absent') return json(404, { code: 'rest_no_route' })
          if (mode.proxy === '401') return json(401, { code: 'bad_token' })
          const b = JSON.parse(body || '{}') as { method?: string; path?: string }
          if (b.method === 'GET' && b.path === '/affiliateos/v1/customizations') return json(200, OPTION)
          return json(400, { code: 'unexpected' })
        }
        if (req.url === '/wp-json/affiliateos/v1/customizations' && req.method === 'GET') {
          const withAuth = !!req.headers.authorization
          hits.push(withAuth ? 'basic' : 'anon')
          if (!/Chrome/.test(String(req.headers['user-agent'] || ''))) return json(403, { code: 'waf' })
          if (withAuth) {
            if (mode.basic === '401') return json(401, { code: 'incorrect_password' })
            if (mode.basic === '500') return json(500, { code: 'boom' })
            if (mode.basic === 'html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html>blocked</html>') }
            return json(200, OPTION)
          }
          if (mode.anon === '403') return json(403, { code: 'rest_forbidden' })
          return json(200, mode.anon === 'empty' ? [] : OPTION)
        }
        json(404, {})
      })
    })
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as AddressInfo
      resolve({ url: `http://127.0.0.1:${port}`, close: () => { srv.closeAllConnections?.(); srv.close() }, hits })
    })
  })
}

void (async () => {
  check('the plugin\'s empty option ([]) is an empty object, a list is not settings', JSON.stringify(asCustomizations([])) === '{}' && asCustomizations(['x']) === null && asCustomizations('x') === null && asCustomizations(null) === null)

  {
    const p = await plugin({ proxy: 'ok', basic: '401', anon: 'ok' })
    const r = await readWpCustomizations({ siteUrl: p.url, proxySecret: 's', authHeader: 'Basic x', timeoutMs: 3_000 })
    check('a stale Application Password still reads through the proxy', r.ok && r.via === 'proxy' && (r.data.profile as { brandName?: string }).brandName === 'Wine Club', r)
    p.close()
  }
  {
    const p = await plugin({ proxy: 'absent', basic: '401', anon: 'ok' })
    const r = await readWpCustomizations({ siteUrl: p.url, proxySecret: 's', authHeader: 'Basic x', timeoutMs: 3_000 })
    check('without the proxy, a refused password is retried without it (the route is public)', r.ok && r.via === 'anonymous' && p.hits.join() === 'proxy,basic,anon', { r, hits: p.hits })
    p.close()
  }
  {
    const p = await plugin({ proxy: 'absent', basic: 'ok', anon: 'ok' })
    const r = await readWpCustomizations({ siteUrl: p.url, authHeader: 'Basic x', timeoutMs: 3_000 })
    check('a healthy site reads directly, with a browser User-Agent', r.ok && r.via === 'direct' && p.hits.join() === 'basic', { r, hits: p.hits })
    p.close()
  }
  {
    const p = await plugin({ proxy: 'absent', basic: 'ok', anon: 'empty' })
    const r = await readWpCustomizations({ siteUrl: p.url, timeoutMs: 3_000 })
    check('a blog that never saved settings reads as empty, so the first save still goes', r.ok && Object.keys(r.data).length === 0, r)
    p.close()
  }
  {
    const p = await plugin({ proxy: 'absent', basic: '500', anon: 'ok' })
    const r = await readWpCustomizations({ siteUrl: p.url, authHeader: 'Basic x', timeoutMs: 3_000 })
    check('a server error is not a read, and is not retried without credentials', !r.ok && /500/.test(r.reason) && p.hits.join() === 'basic', { r, hits: p.hits })
    p.close()
  }
  {
    const p = await plugin({ proxy: 'absent', basic: 'html', anon: 'ok' })
    const r = await readWpCustomizations({ siteUrl: p.url, authHeader: 'Basic x', timeoutMs: 3_000 })
    check('a firewall page with a 200 is not a read', !r.ok, r)
    p.close()
  }
  {
    const p = await plugin({ proxy: '401', basic: '401', anon: '403' })
    const r = await readWpCustomizations({ siteUrl: p.url, proxySecret: 's', authHeader: 'Basic x', timeoutMs: 3_000 })
    check('when nothing answers, the reader says so', !r.ok && r.reason.length > 0, r)
    p.close()
  }
  {
    const r = await readWpCustomizations({ siteUrl: 'http://127.0.0.1:1', timeoutMs: 2_000 })
    check('an unreachable site is not a read', !r.ok, r)
  }
  check('the refusal says nothing was sent, and why', /nothing was sent to the blog/.test(customizationsNotReadWords('x')) && !/[–—]/.test(customizationsNotReadWords('x')))

  // The writers: read first, and a failed read returns before any POST.
  for (const [f, needle] of [
    ['app/api/wordpress/customizations/route.ts', 'innerPath: \'/affiliateos/v1/customizations\','],
    ['app/api/wordpress/sync-brand/route.ts', 'innerPath: \'/affiliateos/v1/customizations\','],
    ['lib/wp-newsletter-sync.ts', 'method: \'POST\','],
  ] as Array<[string, string]>) {
    const src = read(f)
    const readAt = src.indexOf('await readWpCustomizations(')
    const refuseAt = src.search(/if \(!read\.ok\)\s*(\{\s*)?return/)
    const postAt = src.indexOf(needle, readAt)
    check(`${f} reads the blog's settings and stops before posting when it cannot`, readAt > -1 && refuseAt > readAt && postAt > refuseAt, { readAt, refuseAt, postAt })
    check(`${f} no longer starts fresh over a failed read`, !/start fresh/.test(src))
  }

  if (failures.length) {
    console.error(`test-wp-customizations-read: ${failures.length} failed`)
    for (const f of failures) console.error(`  ✗ ${f}`)
    process.exit(1)
  }
  console.log('test-wp-customizations-read: all checks passed')
})()
