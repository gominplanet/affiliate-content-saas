'use client'

// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// /dead-space: a talking head in, every mistake, retake and pause out, the
// last proper take of each line kept (components/dead-space). Labs first
// (lib/labs-preview dead_space), which the review editor's API asks too.

import { Loader2 } from 'lucide-react'
import PageHero from '@/components/layout/PageHero'
import DeadSpace from '@/components/dead-space/DeadSpace'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { canUsePreview } from '@/lib/labs-preview'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import VideoEditingOff from '@/components/ui/VideoEditingOff'
import HorizontalKitForPro from '@/components/video-kit/HorizontalKitForPro'

export default function DeadSpacePage() {
  const tier = useEffectiveTier()
  return (
    <div className="max-w-3xl mx-auto px-4 py-6 flex flex-col gap-5">
      <PageHero title="Dead Space" subtitle="Talk to the camera without stopping. MVP takes out the dead air, the mistakes and every take but the last proper one, and gives you back a clean talking head video." />
      {tier === null ? <p className="text-[13px] inline-flex items-center gap-2" style={{ color: 'var(--text-soft)' }}><Loader2 size={14} className="animate-spin" /> Loading</p>
        : canUsePreview('dead_space', tier) ? <>{VIDEO_EDITING_OFF && <VideoEditingOff feature="Dead Space" team />}<DeadSpace /></>
        : VIDEO_EDITING_OFF ? <><VideoEditingOff feature="Dead Space" /><HorizontalKitForPro /></>
        : <p className="text-[14px]" style={{ color: 'var(--text)' }}>Dead Space is being tested by the MVP team. It comes to members soon.</p>}
    </div>
  )
}
