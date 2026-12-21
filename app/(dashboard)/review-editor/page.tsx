/**
 * /review-editor — the review editor (LABS, open to Pro since 2026-11-03). A
 * review take and a B-roll take in, a finished video out; see
 * lib/review-edit-server.ts.
 */
'use client'

import { Loader2 } from 'lucide-react'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import ProUpgradePanel from '@/components/upgrade/ProUpgradePanel'
import { canUsePreview, hadPreview } from '@/lib/labs-preview'
import { VIDEO_EDITING_OFF } from '@/lib/video-editing'
import VideoEditingOff from '@/components/ui/VideoEditingOff'
import ReviewEditor from '@/components/review-editor/ReviewEditor'
import HorizontalKitForPro from '@/components/video-kit/HorizontalKitForPro'

export default function ReviewEditorPage() {
  const tier = useEffectiveTier()

  // The team, or everyone once video editing is back on (lib/video-editing).
  if (tier !== null && canUsePreview('review_edit', tier)) return <>{VIDEO_EDITING_OFF && <div className="max-w-5xl mx-auto px-1 sm:px-4 pt-4"><VideoEditingOff feature="The Review Editor" team /></div>}<ReviewEditor /></>
  // VIDEO EDITING SWITCHED OFF: why it is closed, and the videos already made, never an upgrade offer.
  // The MVP Horizontal Video Kit takes its place for YouTube and Amazon reviews (lib/video-kit).
  if (tier !== null && hadPreview('review_edit', tier)) return <><HorizontalKitForPro className="max-w-5xl mx-auto px-1 sm:px-4 pt-4" /><ReviewEditor editingOff /></>
  // Not on this plan: say so, never a silent bounce. While video editing is
  // off it is closed for every plan, so no plan is offered for it (audit,
  // 2026-12-21: this panel still sold editing to members without Pro).
  if (tier !== null) return VIDEO_EDITING_OFF
    ? <div className="max-w-5xl mx-auto px-1 sm:px-4 pt-4"><VideoEditingOff feature="The Review Editor" /></div>
    : <ProUpgradePanel feature="Review editor" body="The review editor turns your talking take and your B-roll into a finished, edited video for Amazon, YouTube, TRYBE and TikTok." />

  return (
    <div className="flex items-center justify-center py-24 text-sm text-[#86868b] dark:text-[#8e8e93]">
      <Loader2 size={16} className="animate-spin" />
    </div>
  )
}
