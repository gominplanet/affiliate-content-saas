// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// CTA Studio — the standalone upload + CTA burn-in workspace. Same stage
// Launchpad uses to start from a raw file, exposed on its own. The whole
// experience lives in UploadStage so the two stay in lockstep.
'use client'

import PageHero from '@/components/layout/PageHero'
import UploadStage from '@/components/launchpad/UploadStage'
import VideoEditingOff from '@/components/ui/VideoEditingOff'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import { VIDEO_EDITING_OFF, videoEditingOpen } from '@/lib/video-editing'

export default function CtaStudioPage() {
  const tier = useEffectiveTier()
  return (
    <>
      <PageHero
        title="CTA Studio"
        subtitle="Upload a horizontal video, burn in a branded call-to-action, and publish it to YouTube."
      />
      <div className="max-w-2xl pb-28">
        {/* The burned in call to action is video editing, switched off for members (lib/video-editing). */}
        {tier !== null && VIDEO_EDITING_OFF && <div className="mb-4"><VideoEditingOff feature={'CTA Studio\u2019s burned in call to action'} team={videoEditingOpen(tier)} /></div>}
        <UploadStage />
      </div>
    </>
  )
}
