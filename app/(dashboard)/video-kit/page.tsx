'use client'
// © 2026 Gominplanet / MVP Affiliate. Proprietary and confidential.
//
// /video-kit: the video kits MVP shares (lib/video-kit). A Pro member sees the
// MVP Horizontal Video Kit for YouTube and Amazon reviews (Seb, 2026-12-20:
// "have this available to any paying MVP Pro affiliate"), what it does, the
// commands it answers, and the vertical MVP Video Kit for TRYBE below it.
// Any other plan sees the vertical kit, which every TRYBE member has.

import { Loader2 } from 'lucide-react'
import PageHero from '@/components/layout/PageHero'
import VideoKitBanner from '@/components/trybe/VideoKitBanner'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { HORIZONTAL_KIT, HORIZONTAL_KIT_DOES, HORIZONTAL_KIT_NOT_YET, VERTICAL_KIT, horizontalKitFor } from '@/lib/video-kit'

const soft = { color: 'var(--text-2, var(--text-soft))' }

/** The kit's own commands, as its README lists them. */
const COMMANDS: ReadonlyArray<[string, string]> = [
  ['/setup-check', 'checks the install and sets up your opener and folders'],
  ['/new-batch', 'takes your product list and footage, and edits them all'],
  ['/talking-head', 'edits one review'],
  ['/add-broll', 'puts your own extra shots where they belong'],
  ['/thumbnails', 'makes three thumbnails'],
  ['/check-render', 'runs every check on a finished video'],
  ['/update-kit', 'gets the newest version and leaves your work alone'],
]

export default function VideoKitPage() {
  const tier = useEffectiveTier()
  if (tier === null) {
    return <div className="flex items-center justify-center py-24 text-sm" style={soft}><Loader2 size={16} className="animate-spin" /></div>
  }
  const pro = horizontalKitFor(tier)
  return (
    <div className="max-w-5xl mx-auto px-4 py-6 flex flex-col gap-6">
      <PageHero
        title="Video Kits"
        subtitle={pro
          ? 'Edit your videos with Claude Code on your own computer. The Horizontal Video Kit makes 16:9 reviews for YouTube and Amazon. The MVP Video Kit makes vertical videos for TRYBE brands.'
          : 'Edit your brand videos with Claude Code on your own computer.'}
      />
      {pro && (
        <>
          <VideoKitBanner kit={HORIZONTAL_KIT} />
          <section aria-labelledby="horizontal-does" className="rounded-2xl border p-5 sm:p-6" style={{ borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)' }}>
            <h2 id="horizontal-does" className="text-[17px] font-semibold">What the Horizontal Video Kit does</h2>
            <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {HORIZONTAL_KIT_DOES.map((d) => (
                <li key={d.title} className="rounded-xl px-3 py-2.5" style={{ border: '1px solid var(--border)' }}>
                  <span className="block text-[13px] font-semibold">{d.title}</span>
                  <span className="block text-[13px] leading-snug mt-0.5" style={soft}>{d.line}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px]" style={soft}>{HORIZONTAL_KIT_NOT_YET}</p>
            <h3 className="mt-5 text-[14px] font-semibold">The commands you type in Claude Code</h3>
            <ul className="mt-2 grid gap-1.5">
              {COMMANDS.map(([cmd, what]) => (
                <li key={cmd} className="text-[13px] flex flex-wrap gap-x-2"><code className="font-mono font-semibold">{cmd}</code><span style={soft}>{what}</span></li>
              ))}
            </ul>
            <p className="mt-3 text-[13px]" style={soft}>Or just say what you want: &ldquo;edit the olive oil review&rdquo;, &ldquo;add my close-ups&rdquo;.</p>
          </section>
        </>
      )}
      <VideoKitBanner kit={VERTICAL_KIT} />
    </div>
  )
}
