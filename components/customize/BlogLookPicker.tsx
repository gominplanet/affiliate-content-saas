// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THEMES IN BLOG DESIGN (lib/blog-looks; Seb, 2026-12-07). For every member since the same day ("launch it public").
// Pick a theme, choose its colors or your brand color, Save: MVP sends the one
// word with the rest of Blog design and clears the blog's cache. What happened
// is said as it happened: saved and on the blog, saved but the blog refused,
// or saved but the blog's theme is too old to show it yet.
'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Check, ExternalLink, Loader2 } from 'lucide-react'
import {
  BLOG_LOOKS, BLOG_LOOKS_THEME_VERSION, blogLookInfo, lookPreviewUrl, themeAtLeast, themeShowsLooks,
  type BlogLook, type BlogLookColors, type BlogLookInfo,
} from '@/lib/blog-looks'

const PREVIEW_FONTS = 'family=Archivo+Narrow:wght@700&family=Archivo:wght@500;700;800&family=Inter:wght@500;700&family=Manrope:wght@800&family=Fraunces:opsz,wght@9..144,700&family=Nunito+Sans:wght@600&family=Rubik:wght@500;800&family=Newsreader:opsz,wght@6..72,500&family=Public+Sans:wght@600&family=Anton&family=Source+Serif+4:wght@400&family=Barlow+Condensed:wght@700&family=Barlow:wght@600&family=DM+Serif+Display&family=Cormorant+Garamond:wght@700&family=Montserrat:wght@600&family=Zilla+Slab:wght@700&family=Work+Sans:wght@500&family=Fredoka:wght@600&family=Nunito:wght@600&family=Literata:wght@600&family=IBM+Plex+Sans:wght@500&family=Outfit:wght@600&family=Karla:wght@500&family=Chakra+Petch:wght@700&family=Kanit:ital,wght@1,800&family=Figtree:wght@600&family=Young+Serif&family=Mulish:wght@600&family=Lora:wght@600&family=Jost:wght@500&family=Russo+One&family=Exo+2:wght@600&family=Bricolage+Grotesque:wght@800&family=Inter+Tight:wght@800'

type Result = { kind: 'ok' | 'wp-failed' | 'not-connected' | 'error'; text: string } | null

function Drawing({ look }: { look: BlogLookInfo }) {
  const p = look.preview
  const sketch = p.sketch ?? 'standard'
  const r = `${Math.min(p.radius, 10)}px`
  const pic = `color-mix(in srgb, ${p.accent} 22%, ${p.card})`
  const soft = `color-mix(in srgb, ${p.muted} 18%, ${p.bg})`
  // A picture, a headline in the theme's own type, and lines of text.
  const Pic = ({ h, flex, tall }: { h?: number; flex?: string; tall?: boolean }) => <div style={{ flex, minHeight: h ?? 30, aspectRatio: tall ? '4 / 5' : undefined, borderRadius: r, background: pic }} />
  const Head = ({ size = 9.5, text = 'The vacuum we would buy again', center }: { size?: number; text?: string; center?: boolean }) => (
    <span style={{ fontFamily: p.headFont, fontWeight: 700, fontSize: size, lineHeight: 1.1, textAlign: center ? 'center' : 'left' }}>{text}</span>
  )
  const Lines = ({ n = 2, w = ['90%', '70%', '80%', '60%'] }: { n?: number; w?: string[] }) => (
    <>{Array.from({ length: n }, (_, i) => <div key={i} style={{ height: 3, width: w[i % w.length], borderRadius: 2, background: p.ink, opacity: 0.45 }} />)}</>
  )
  const Col = ({ children, flex = '1 1 0', gap = 3, rule }: { children: ReactNode; flex?: string; gap?: number; rule?: string }) => (
    <div style={{ flex, minWidth: 0, display: 'flex', flexDirection: 'column', gap, borderLeft: rule === 'left' ? `1px solid ${p.line}` : undefined, borderTop: rule === 'top' ? `3px solid ${p.ink}` : undefined, paddingLeft: rule === 'left' ? 5 : undefined, paddingTop: rule === 'top' ? 3 : undefined }}>{children}</div>
  )

  let body: ReactNode
  if (sketch === 'tiles') {
    body = (
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gridTemplateRows: '1fr 1fr', gap: 4, flexGrow: 1 }}>
        <div style={{ gridRow: 'span 2', borderRadius: r, background: pic, padding: 5, display: 'flex', alignItems: 'flex-end' }}><Head size={9} /></div>
        {[0, 1, 2, 3].map((i) => <div key={i} style={{ borderRadius: r, background: soft }} />)}
      </div>
    )
  } else if (sketch === 'paper') {
    body = (
      <div style={{ display: 'flex', gap: 6, flexGrow: 1 }}>
        <Col flex="2 1 0"><Pic h={38} /><Head size={9.5} /><Lines n={1} /></Col>
        <Col><Pic h={16} /><Lines n={2} /><div style={{ borderTop: `1px solid ${p.line}` }} /><Lines n={2} /></Col>
        <Col rule="left"><Lines n={2} /><div style={{ borderTop: `1px solid ${p.line}` }} /><Lines n={2} /><div style={{ borderTop: `1px solid ${p.line}` }} /><Lines n={2} /></Col>
      </div>
    )
  } else if (sketch === 'pop') {
    body = (
      <div style={{ display: 'flex', gap: 5, flexGrow: 1, alignItems: 'flex-start' }}>
        <Col><div style={{ height: 8 }} /><Pic h={14} /><Head size={7} text="Big night" /><Lines n={2} /></Col>
        <Col flex="1.6 1 0"><div style={{ padding: 2, border: `1px solid ${p.line}` }}><Pic h={24} /></div><Head size={10} text="The vacuum we would buy" center /></Col>
        <Col><div style={{ height: 8 }} /><Pic h={14} /><Head size={7} text="Out now" /><Lines n={2} /></Col>
        <Col rule="top"><span style={{ fontFamily: p.headFont, fontSize: 8 }}>LATEST</span><Lines n={4} /></Col>
      </div>
    )
  } else if (sketch === 'trio' || sketch === 'tall') {
    const row = (i: number) => <div key={i} style={{ display: 'flex', gap: 3 }}><div style={{ width: 11, height: 11, borderRadius: r, background: soft, flexShrink: 0 }} /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}><Lines n={2} /></div></div>
    body = (
      <div style={{ display: 'flex', gap: 5, flexGrow: 1, alignItems: 'flex-start' }}>
        <Col><span style={{ fontFamily: sketch === 'tall' ? p.bodyFont : p.headFont, fontWeight: 800, fontSize: 8 }}>{sketch === 'tall' ? 'The latest' : 'Just published'}</span>{[0, 1, 2].map(row)}</Col>
        <Col flex="1.7 1 0">
          {sketch === 'tall'
            ? <div style={{ borderRadius: r, background: pic, minHeight: 62, padding: 4, display: 'flex', alignItems: 'flex-end' }}><Head size={8.5} /></div>
            : <><Pic h={36} /><Head size={9} /></>}
        </Col>
        <Col><Head size={7.5} text="Picks we keep" /><div style={{ display: 'flex', gap: 3 }}><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}><Lines n={3} /></div><div style={{ width: 12, height: 12, borderRadius: r, background: soft }} /></div></Col>
      </div>
    )
  } else if (sketch === 'fullbleed') {
    body = (
      <>
        <div style={{ margin: '-8px -8px 0', minHeight: 40, background: pic, padding: '6px 8px', display: 'flex', alignItems: 'flex-end' }}><Head size={9.5} /></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>{[0, 1, 2].map((i) => <div key={i}><div style={{ height: 12, borderRadius: r, background: soft }} /><div style={{ height: 3, marginTop: 3, width: '80%', borderRadius: 2, background: p.ink, opacity: 0.5 }} /></div>)}</div>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}><Col><Lines n={2} /></Col><Pic h={14} flex="1 1 0" /></div>
      </>
    )
  } else if (sketch === 'bubbles') {
    const tints = ['#ffe0e8', '#dcefff', '#fff1b8', '#dff5d6']
    body = (
      <>
        <div style={{ display: 'flex', gap: 5, padding: 4, borderRadius: 12, background: '#ffe3d6', alignItems: 'center' }}><Pic h={26} flex="1.3 1 0" /><Col><Head size={9} /></Col></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>{tints.map((t) => <div key={t} style={{ background: t, borderRadius: 8, padding: 3 }}><div style={{ height: 9, borderRadius: 6, background: soft }} /></div>)}</div>
        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>{tints.map((t, i) => <span key={i} style={{ background: t, borderRadius: 999, padding: '1px 6px', fontFamily: p.headFont, fontSize: 7 }}>{['Toys', 'Baby', 'Pets', 'Gifts'][i]}</span>)}</div>
      </>
    )
  } else if (sketch === 'column') {
    body = (
      <div style={{ width: '62%', alignSelf: 'center', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <Pic h={22} /><Head size={9} />
        {[0, 1, 2].map((i) => <div key={i} style={{ borderTop: `1px solid ${p.line}`, paddingTop: 3, display: 'flex', flexDirection: 'column', gap: 2 }}><Lines n={2} /></div>)}
      </div>
    )
  } else if (sketch === 'masonry') {
    const hs = [[30, 18, 24], [20, 30, 16], [26, 16, 28], [16, 26, 20]]
    body = (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4, flexGrow: 1, alignItems: 'start' }}>
        {hs.map((col, c) => <div key={c} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{col.map((h, i) => <div key={i} style={{ background: p.card, borderRadius: 6, padding: 2 }}><div style={{ height: h, borderRadius: 5, background: c === 0 && i === 0 ? pic : soft }} /></div>)}</div>)}
      </div>
    )
  } else if (sketch === 'log') {
    body = (
      <>
        <div style={{ display: 'flex', gap: 6 }}>
          <Col flex="2 1 0"><Pic h={32} /><Head size={9} /></Col>
          <Col><span style={{ alignSelf: 'flex-start', background: '#f2b705', color: '#161616', fontFamily: 'monospace', fontSize: 6.5, padding: '1px 3px' }}>LATEST</span>{[0, 1, 2].map((i) => <div key={i} style={{ borderTop: `1px dashed ${p.line}`, paddingTop: 2, display: 'flex', flexDirection: 'column', gap: 2 }}><Lines n={1} /><span style={{ fontFamily: 'monospace', fontSize: 5.5, color: p.muted }}>DEC 2 · 4 MIN</span></div>)}</Col>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }}>{[0, 1, 2].map((i) => <div key={i} style={{ height: 12, background: p.card, border: `1px solid ${p.line}` }} />)}</div>
      </>
    )
  } else if (sketch === 'split') {
    body = (
      <>
        <div style={{ display: 'flex', borderRadius: r, overflow: 'hidden', minHeight: 40 }}>
          <div style={{ flex: '1 1 0', background: '#0f0f0f', padding: 5, display: 'flex', flexDirection: 'column', gap: 3, justifyContent: 'center' }}><span style={{ alignSelf: 'flex-start', background: p.accent, color: '#fff', fontSize: 6, padding: '1px 3px' }}>FITNESS</span><span style={{ fontFamily: p.headFont, fontStyle: 'italic', fontWeight: 800, fontSize: 9, color: '#fff', textTransform: 'uppercase', lineHeight: 1 }}>The vacuum we would buy again</span></div>
          <div style={{ flex: '1.3 1 0', background: pic }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>{[0, 1, 2, 3].map((i) => <div key={i} style={{ borderTop: `2px solid ${p.accent}`, paddingTop: 2 }}><div style={{ height: 10, borderRadius: r, background: soft }} /></div>)}</div>
      </>
    )
  } else if (sketch === 'plates') {
    body = (
      <>
        <div style={{ height: 4, margin: '-8px -8px 0', background: `repeating-conic-gradient(${p.accent} 0 25%, ${p.bg} 0 50%) 0 0 / 6px 6px` }} />
        <div style={{ display: 'flex', gap: 5, padding: 4, border: `1px solid ${p.ink}`, borderRadius: 8, background: p.card, alignItems: 'center' }}><Pic h={24} flex="1.3 1 0" /><Col><Head size={8.5} /></Col></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6, justifyItems: 'center' }}>{[0, 1, 2, 3].map((i) => <div key={i} style={{ width: '80%', aspectRatio: '1 / 1', borderRadius: '50%', background: soft, border: '2px solid #fff', boxShadow: `0 0 0 1px ${p.line}` }} />)}</div>
      </>
    )
  } else if (sketch === 'arches') {
    const arch = '999px 999px 4px 4px'
    body = (
      <div style={{ display: 'flex', gap: 6, flexGrow: 1 }}>
        <Col flex="1.2 1 0"><div style={{ minHeight: 42, borderRadius: arch, background: pic }} /><Head size={8.5} /></Col>
        <Col>{[0, 1, 2].map((i) => <div key={i} style={{ display: 'flex', gap: 3 }}><div style={{ width: 10, height: 13, borderRadius: arch, background: soft, flexShrink: 0 }} /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}><Lines n={2} /></div></div>)}<div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 16, height: 6, borderRadius: 999, background: p.card }} />)}</div></Col>
      </div>
    )
  } else if (sketch === 'neon') {
    body = (
      <>
        <div style={{ display: 'flex', gap: 5 }}>
          <div style={{ flex: '2 1 0', minHeight: 40, borderRadius: 6, background: pic, boxShadow: '0 0 0 1px #6c5cff, 0 0 8px rgba(108,92,255,0.6)', padding: 4, display: 'flex', alignItems: 'flex-end' }}><Head size={8} /></div>
          <Col><span style={{ fontSize: 6.5, color: p.accent, letterSpacing: '0.1em' }}>LATEST</span><Lines n={4} /></Col>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>{[0, 1, 2, 3].map((i) => <div key={i} style={{ height: 14, borderRadius: 4, background: p.card, border: `1px solid ${i === 1 ? '#6c5cff' : p.line}` }} />)}</div>
      </>
    )
  } else if (sketch === 'stickers') {
    body = (
      <>
        <div style={{ display: 'flex', gap: 5, padding: 4, border: `2px solid ${p.ink}`, borderRadius: 10, background: '#fff', boxShadow: `3px 3px 0 ${p.ink}`, transform: 'rotate(-1deg)', alignItems: 'center' }}><Pic h={22} flex="1.3 1 0" /><Col><Head size={8.5} /></Col></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>{[0, 1, 2, 3].map((i) => <div key={i} style={{ padding: 2, paddingBottom: 5, background: '#fff', border: `1px solid ${p.ink}`, boxShadow: `2px 2px 0 ${p.ink}`, transform: `rotate(${i % 2 ? 2 : -2}deg)` }}><div style={{ aspectRatio: '1 / 1', background: soft }} /></div>)}</div>
      </>
    )
  } else if (sketch === 'index') {
    body = (
      <>
        <span style={{ fontFamily: p.headFont, fontWeight: 800, fontSize: 13, lineHeight: 0.95, letterSpacing: '-0.03em' }}>The vacuum we would buy again</span>
        <div style={{ height: 16, background: pic }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>{[0, 1, 2, 3].map((i) => <div key={i} style={{ borderTop: `1.5px solid ${p.ink}`, paddingTop: 2, display: 'flex', flexDirection: 'column', gap: 2 }}><Lines n={2} /></div>)}</div>
      </>
    )
  } else if (sketch === 'wide') {
    body = (
      <>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Pic h={36} flex="1.5 1 0" /><Col><Head size={9.5} /><Lines n={1} /></Col></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4 }}>{[0, 1, 2, 3].map((i) => <div key={i}><div style={{ height: 12, borderRadius: r, background: soft }} /><div style={{ height: 3, marginTop: 3, width: '80%', borderRadius: 2, background: p.ink, opacity: 0.5 }} /></div>)}</div>
      </>
    )
  } else {
    body = (
      <>
        <div style={{ display: 'flex', gap: 6 }}>
          <div style={{ flex: '1 1 55%', borderRadius: r, background: pic, minHeight: 34 }} />
          <div style={{ flex: '1 1 45%', display: 'flex', flexDirection: 'column', gap: 3 }}>
            <Head />
            <span style={{ fontFamily: p.bodyFont, fontSize: 7.5, color: p.muted }}>Six weeks of testing</span>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 5 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ background: p.card, border: p.card === p.bg ? 'none' : `1px solid ${p.line}`, borderRadius: r, padding: p.card === p.bg ? 0 : 3 }}>
              <div style={{ height: 14, borderRadius: r, background: soft }} />
              <div style={{ height: 3, marginTop: 3, width: '80%', borderRadius: 2, background: p.ink, opacity: 0.6 }} />
            </div>
          ))}
        </div>
      </>
    )
  }

  const centered = sketch !== 'standard' && sketch !== 'tiles'
  return (
    <div aria-hidden="true" style={{ background: p.bg, color: p.ink, borderRadius: 10, overflow: 'hidden', border: `1px solid ${p.line === p.ink ? '#d4d4d8' : p.line}`, aspectRatio: '16 / 11', display: 'flex', flexDirection: 'column' }}>
      <div style={{ background: p.header, color: p.headerInk, padding: '6px 8px', display: 'flex', justifyContent: centered ? 'center' : 'space-between', alignItems: 'center', borderBottom: `${look.id === 'magazine' ? 2 : 1}px solid ${p.line}` }}>
        <span style={{ fontFamily: p.headFont, fontWeight: 800, fontSize: sketch === 'pop' ? 13 : 10, letterSpacing: look.id === 'luxe' ? '0.2em' : look.id === 'magazine' ? '0.04em' : 0, textTransform: look.id === 'magazine' || sketch === 'pop' || look.id === 'luxe' || look.id === 'guide' || look.id === 'workshop' || look.id === 'pulse' ? 'uppercase' : 'none', fontStyle: look.id === 'pulse' ? 'italic' : 'normal' }}>Your blog</span>
        {!centered && <span style={{ display: 'flex', gap: 3 }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 12, height: 3, borderRadius: 2, background: p.headerInk, opacity: 0.45 }} />)}</span>}
      </div>
      <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6, flexGrow: 1 }}>
        {body}
        <span style={{ alignSelf: 'flex-start', marginTop: 'auto', fontFamily: p.bodyFont, fontSize: 7.5, fontWeight: 700, padding: '3px 6px', borderRadius: look.id === 'home' || look.id === 'glow' || look.id === 'playroom' || look.id === 'board' || look.id === 'paws' ? 999 : Math.min(p.radius, 6), background: p.accent, color: look.id === 'night' ? '#14161a' : look.id === 'arcade' ? '#0d0b1a' : '#ffffff' }}>Check price on Amazon</span>
      </div>
    </div>
  )
}

export default function BlogLookPicker({ initialLook, initialColors, themeVersion, themeActive = null, siteUrl, samplePostUrl }: {
  initialLook: BlogLook
  initialColors: BlogLookColors
  /** The MVP theme version on the blog; undefined while it is read, null when it could not be. */
  themeVersion: string | null | undefined
  /** Whether the MVP theme is the blog's ACTIVE theme; null when not known.
   *  Installed but not active shows nothing on the blog. */
  themeActive?: boolean | null
  siteUrl: string | null
  samplePostUrl: string | null
}) {
  const [look, setLook] = useState<BlogLook>(initialLook)
  const [colors, setColors] = useState<BlogLookColors>(initialColors)
  const [savedLook, setSavedLook] = useState<BlogLook>(initialLook)
  const [savedColors, setSavedColors] = useState<BlogLookColors>(initialColors)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<Result>(null)

  useEffect(() => {
    if (document.getElementById('mvp-look-preview-fonts')) return
    const link = document.createElement('link')
    link.id = 'mvp-look-preview-fonts'
    link.rel = 'stylesheet'
    link.href = `https://fonts.googleapis.com/css2?${PREVIEW_FONTS}&display=swap`
    document.head.appendChild(link)
  }, [])

  const ready = themeShowsLooks(themeVersion)
  const chosen = blogLookInfo(look)
  // A theme with its own layout needs a newer theme than its colors do.
  const layoutReady = chosen.layout ? themeAtLeast(themeVersion, chosen.layout.from) : true
  const changed = look !== savedLook || colors !== savedColors
  const homePreview = lookPreviewUrl(siteUrl, look)
  const postPreview = lookPreviewUrl(samplePostUrl, look)

  async function save() {
    setSaving(true)
    setResult(null)
    try {
      const res = await fetch('/api/wordpress/customizations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blogLook: look, blogLookColors: colors }),
        signal: AbortSignal.timeout(60_000),
      })
      const json = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; wordpress?: string; wordpressError?: string }
      if (!res.ok || json.error) { setResult({ kind: 'error', text: `Not saved: ${json.error || `MVP answered ${res.status}`}.` }); return }
      setSavedLook(look); setSavedColors(colors)
      if (json.wordpress === 'failed') {
        setResult({ kind: 'wp-failed', text: `Saved in MVP, but your blog did not take it: ${json.wordpressError || 'WordPress refused the change'}.` })
        return
      }
      if (json.wordpress === 'not_connected') {
        setResult({ kind: 'not-connected', text: 'Saved in MVP. No WordPress blog is connected, so nothing changed on a blog.' })
        return
      }
      await fetch('/api/wordpress/purge-cache', { method: 'POST', signal: AbortSignal.timeout(30_000) }).catch(() => null)
      // Sent is not shown: a blog running another theme ignores blogLook.
      if (themeActive === false) {
        setResult({ kind: 'wp-failed', text: `Saved in MVP and sent to your blog, but your blog is not using the MVP Affiliate theme, so ${chosen.name} does not show there. In WordPress, open Appearance, then Themes, and activate MVP Affiliate.` })
        return
      }
      const old = ready === false
        ? ` Your blog still runs MVP theme ${themeVersion}, which has no themes: update the MVP Affiliate theme in WordPress (Appearance, Themes) to ${BLOG_LOOKS_THEME_VERSION} and it shows.`
        : ready === null ? ' MVP could not read which MVP theme version your blog runs; themes need ' + BLOG_LOOKS_THEME_VERSION + ' or later.' : ''
      const layoutOld = ready === true && chosen.layout && layoutReady === false
        ? ` Its colors and fonts show now. ${chosen.name}'s own layout shows once the MVP Affiliate theme is updated to ${chosen.layout.from} (WordPress, Appearance, Themes).`
        : ''
      setResult({ kind: 'ok', text: `Saved and sent to your blog: ${chosen.name}${colors === 'brand' ? ', with your brand color' : ''}.${old}${layoutOld}` })
    } catch (e) {
      setResult({ kind: 'error', text: `Not saved: ${e instanceof Error && e.name === 'TimeoutError' ? 'MVP took too long to answer' : 'the request did not reach MVP'}.` })
    } finally {
      setSaving(false)
    }
  }

  const tone = result?.kind === 'ok' && ready !== false && layoutReady !== false ? '#15803d' : result?.kind === 'error' ? '#dc2626' : '#b45309'

  return (
    <div data-tour="cz-themes" className="card p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
            Themes
          </h2>
          <p className="text-xs text-[var(--text-3)] mt-0.5">One click changes how your whole blog looks. Your posts, logo and settings stay as they are. Buy buttons keep naming the store, and the Amazon disclosure stays on every page.</p>
        </div>
      </div>

      {themeActive === false && (
        <p className="mb-4 rounded-xl px-3 py-2 text-xs" style={{ background: 'rgba(180,83,9,0.08)', color: '#92400e' }}>
          Your blog is not using the MVP Affiliate theme, so themes do not show on it. In WordPress, open Appearance, then Themes, and activate MVP Affiliate.
        </p>
      )}

      {themeActive !== false && ready === false && (
        <p className="mb-4 rounded-xl px-3 py-2 text-xs" style={{ background: 'rgba(180,83,9,0.08)', color: '#92400e' }}>
          Your blog runs MVP theme {themeVersion}. Themes show from {BLOG_LOOKS_THEME_VERSION}: in WordPress, open Appearance, then Themes, and update MVP Affiliate.
        </p>
      )}

      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
        {BLOG_LOOKS.map((l) => {
          const on = l.id === look
          return (
            <button key={l.id} type="button" aria-pressed={on} onClick={() => { setLook(l.id); setResult(null) }}
              className="text-left rounded-xl p-2 transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{ border: `2px solid ${on ? 'var(--accent)' : 'var(--border)'}`, background: 'var(--surface, transparent)' }}>
              <Drawing look={l} />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--text)]">{l.name}</span>
                {l.id === savedLook && <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: 'var(--accent)' }}><Check size={12} /> On your blog</span>}
              </div>
              <span className="block text-[11.5px] text-[var(--text-3)] leading-snug">{l.forWho}</span>
            </button>
          )
        })}
      </div>

      {chosen.layout && (
        <p className="mt-3 text-[11.5px] text-[var(--text-3)]">
          {chosen.name} changes the layout too: {chosen.layout.what}. Posts take its look as well: the title area, headings, quotes and the boxes inside each post.
          {layoutReady === false && <> Your blog runs MVP theme {themeVersion}; this layout needs {chosen.layout.from}. Until then it shows {chosen.name}&rsquo;s colors and fonts on the usual layout.</>}
        </p>
      )}

      <fieldset className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text)]">
        <legend className="sr-only">Colors</legend>
        <label className="flex items-center gap-2 cursor-pointer min-h-[32px]">
          <input type="radio" name="blog-look-colors" checked={colors === 'theme'} onChange={() => { setColors('theme'); setResult(null) }} />
          The theme&rsquo;s own colors
        </label>
        <label className="flex items-center gap-2 cursor-pointer min-h-[32px]">
          <input type="radio" name="blog-look-colors" checked={colors === 'brand'} onChange={() => { setColors('brand'); setResult(null) }} />
          My Brand Profile color for buttons and links
        </label>
      </fieldset>
      <p className="mt-1 text-[11.5px] text-[var(--text-3)]">A theme brings its own fonts, header and footer colors, in place of the ones set in Brand Profile. Pick Editorial to go back.</p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={saving || !changed} className="btn-primary flex items-center gap-2">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          {saving ? 'Saving…' : changed ? `Use ${chosen.name} on my blog` : `${chosen.name} is on your blog`}
        </button>
        {homePreview && (
          <a href={homePreview} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
            Preview {chosen.name} on your blog&rsquo;s home page <ExternalLink size={12} />
          </a>
        )}
        {postPreview && (
          <a href={postPreview} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
            Preview it on one of your posts <ExternalLink size={12} />
          </a>
        )}
      </div>
      {(homePreview || postPreview) && <p className="mt-1 text-[11.5px] text-[var(--text-3)]">A preview opens your blog with that theme for that one page, without saving{ready === false ? ', once the theme is updated' : ''}.</p>}
      {result && <p role="status" className="mt-3 text-xs font-medium" style={{ color: tone }}>{result.text}</p>}
    </div>
  )
}
