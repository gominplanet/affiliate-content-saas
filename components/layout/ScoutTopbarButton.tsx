'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, ArrowUpCircle, AppWindow, Loader2, X } from 'lucide-react'
import { getScoutInstallKind, showScoutWindow } from '@/lib/extension-frame'
import { SCOUT_STORE_LISTING_URL } from '@/lib/scout-version'
import { scoutWindowWords, type ScoutWindowWords } from '@/lib/scout-window'

/**
 * Global SCOUT prompt in the dashboard top bar, beside the WordPress
 * theme-update button. SCOUT now lives on the Chrome Web Store and auto-updates,
 * so we never nag a store install to "update" (nothing for the user to do).
 *   - not installed → a subtle "Get SCOUT" (one-click store install)
 *   - sideloaded    → a purple "Move SCOUT to the Web Store" (the old manually
 *                     loaded build never auto-updates; reinstalling hands updates
 *                     back to Chrome for good)
 *   - installed     → the SCOUT button (Seb, 2026-12-19: "how do we load scout
 *                     window if its gone.. we should have a launch scout button
 *                     manually on MVP no?"): it brings up the window SCOUT works
 *                     in, opened again if it was closed, and says what happened
 *                     (lib/scout-window). SCOUT opens that window by itself for
 *                     its next job, so the button is for seeing it, never needed
 *                     for SCOUT to work.
 * Pings via getScoutInstallKind(); renders nothing until that resolves.
 */
export default function ScoutTopbarButton() {
  const [status, setStatus] = useState<{ kind: 'store' | 'sideload' | 'none'; version: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<ScoutWindowWords | null>(null)
  const box = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let cancelled = false
    getScoutInstallKind().then(s => { if (!cancelled) setStatus(s) }).catch(() => { if (!cancelled) setStatus({ kind: 'none', version: null }) })
    return () => { cancelled = true }
  }, [])

  // The answer stays until it is closed or the member clicks elsewhere.
  useEffect(() => {
    if (!said) return
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setSaid(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSaid(null) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [said])

  if (!status) return null

  async function bringUp() {
    setBusy(true)
    setSaid(null)
    try { setSaid(scoutWindowWords(await showScoutWindow())) } catch { setSaid(scoutWindowWords({ state: 'none' })) } finally { setBusy(false) }
  }

  const sideloaded = status.kind === 'sideload'
  const move = status.kind === 'none' || sideloaded ? (
    <a
      href={SCOUT_STORE_LISTING_URL}
      target="_blank"
      rel="noopener noreferrer"
      title={sideloaded
        ? "You're on the older manually-installed SCOUT, which Chrome can't auto-update. Reinstall from the Chrome Web Store once and Chrome keeps it current from then on (remove the old load-unpacked copy after)."
        : 'Install the SCOUT browser extension from the Chrome Web Store: one click, auto-updating. Amazon Creator Connections scout, Co-Pilot frame capture, and the Amazon video finder for brand recaps.'}
      className="px-3 py-2 rounded-lg text-[12px] font-semibold hidden md:inline-flex items-center gap-1.5 transition-transform hover:-translate-y-0.5"
      style={sideloaded
        ? { color: '#fff', background: 'linear-gradient(135deg, #7C3AED 0%, #6D28D9 100%)', boxShadow: '0 2px 10px rgb(var(--brand-rgb) / 0.35)' }
        : { color: 'var(--text-soft)', background: 'var(--surface)', border: '1px solid var(--border)' }}
    >
      {sideloaded ? <ArrowUpCircle size={13} /> : <Download size={13} />}<span className="hidden 2xl:inline">{sideloaded ? 'Move SCOUT to the Web Store' : 'Get SCOUT'}</span><span className="2xl:hidden">{sideloaded ? 'Move SCOUT' : 'Get SCOUT'}</span>
    </a>
  ) : null
  if (status.kind === 'none') return move

  const toneColor = said?.tone === 'good' ? '#15803d' : said?.tone === 'warn' ? '#b45309' : '#dc2626'
  return (
    <>
      {move}
      <div ref={box} className="relative hidden md:block">
        <button
          type="button"
          onClick={() => void bringUp()}
          disabled={busy}
          aria-expanded={!!said}
          title="Bring up the window SCOUT works in. If it was closed, SCOUT opens it again. SCOUT also opens it by itself for its next job."
          className="px-3 py-2 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 transition-transform hover:-translate-y-0.5 disabled:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ color: 'var(--text-soft)', background: 'var(--surface)', border: '1px solid var(--border)' }}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <AppWindow size={13} />}
          <span>SCOUT</span>
        </button>
        {said && (
          <div role="status" className="absolute right-0 top-full mt-2 z-50 w-[20rem] rounded-xl border p-3.5 shadow-lg" style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}>
            <div className="flex items-start gap-2">
              <p className="flex-1 text-[13px] font-semibold" style={{ color: toneColor }}>{said.title}</p>
              <button type="button" onClick={() => setSaid(null)} aria-label="Close" className="shrink-0 opacity-60 hover:opacity-100"><X size={14} /></button>
            </div>
            <p className="text-[12.5px] mt-1 leading-relaxed" style={{ color: 'var(--text-2)' }}>{said.text}</p>
            {said.tone === 'bad' && <a href={SCOUT_STORE_LISTING_URL} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-[12.5px] font-semibold underline">Get SCOUT on the Chrome Web Store</a>}
          </div>
        )}
      </div>
    </>
  )
}
