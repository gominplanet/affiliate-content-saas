// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A VIDEO EDITING PAGE WHILE THE SWITCH IS OFF (lib/video-editing; Seb,
// 2026-12-15: "turn off everything, even for Pro, anything that has to do with
// video editing"). One notice, said the same on every page, so a member reads
// why the tool is closed instead of an upgrade offer for a plan they already
// have. Since 2026-12-16 the team reads the same notice: the tools are
// dormant for everyone. The one line team note is kept for a page that still
// shows a tool while the switch is off, which none does today.
'use client'

import { Scissors } from 'lucide-react'
import { VIDEO_EDITING_OFF_TITLE, VIDEO_EDITING_OFF_WORDS, VIDEO_EDITING_OFF_KEPT, VIDEO_EDITING_TEAM_NOTE } from '@/lib/video-editing'

export default function VideoEditingOff({ feature, kept, team = false }: {
  /** The tool's name as the page says it, e.g. "The Review Editor". */
  feature: string
  /** Said when what was already made is still listed below: true for the
   *  usual words, or the page's own. */
  kept?: boolean | string
  /** The MVP team, who still see the tool. */
  team?: boolean
}) {
  if (team) {
    return (
      <p role="note" className="rounded-xl border px-3 py-2 text-[12.5px]" style={{ borderColor: 'var(--border-2)', color: 'var(--text-3)' }}>
        {feature}: {VIDEO_EDITING_TEAM_NOTE}
      </p>
    )
  }
  return (
    <section role="status" aria-label={VIDEO_EDITING_OFF_TITLE} className="rounded-2xl border p-5 sm:p-6 flex items-start gap-3.5" style={{ background: 'var(--surface)', borderColor: 'var(--border-2)' }}>
      <span className="flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>
        <Scissors size={17} />
      </span>
      <div className="min-w-0">
        <h2 className="text-[17px] font-extrabold" style={{ color: 'var(--text)' }}>{VIDEO_EDITING_OFF_TITLE}</h2>
        <p className="mt-1 text-[14px] leading-relaxed max-w-[62ch]" style={{ color: 'var(--text-2)' }}>
          {feature} is part of it. {VIDEO_EDITING_OFF_WORDS}
        </p>
        {kept && (
          <p className="mt-1.5 text-[13.5px] leading-relaxed max-w-[62ch]" style={{ color: 'var(--text-3)' }}>
            {typeof kept === 'string' ? kept : VIDEO_EDITING_OFF_KEPT}
          </p>
        )}
      </div>
    </section>
  )
}
