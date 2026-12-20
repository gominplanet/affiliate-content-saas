// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Liftoff (was Launch Batch, and replaces Video Launchpad) — up to ten videos
// set up in one sitting, then YouTube and every Amazon country from one press.
//
// Launchpad did one video at a time with the creator watching, and its one
// extra (skip YouTube, Amazon only) is a choice here now, so /launchpad and
// the old /launch both forward to this page (next.config.js).
// Video Launchpad is one video with a creator watching it, which is the right
// shape for one video. It is the wrong shape for ten: the CTA burn, the
// thumbnails, the translation and every dub run on our servers and need nobody
// present, so sitting through them ten times is the whole friction.
//
// Here the creator makes three decisions once (the CTA, the countries, the
// cadence), gives each video its own product, and presses Launch. YouTube is
// handled from our side. The Amazon upload is the one part that needs their
// browser, because SCOUT drives their own logged-in Creator account and there
// is no server-side session for amazon.de.
import PageHero from '@/components/layout/PageHero'
import LaunchBoard from '@/components/launch/LaunchBoard'
import LiftoffRunner from '@/components/launch/LiftoffRunner'
import { LiftoffGuide } from '@/components/guide/tool-guides'
import HorizontalKitForPro from '@/components/video-kit/HorizontalKitForPro'

// ?background=1 is the tab SCOUT opens, pinned and behind, to finish launched
// batches while this page is closed. It shows the runner, not the board.
export default async function LiftoffPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  if (sp.background === '1') return <LiftoffRunner />
  return (
    <>
      <PageHero
        steps={[['Choose your look once', 'Your call to action and thumbnail look, for every video in the batch.'], ['Give each video its product', 'Up to ten videos, each with the Amazon product it reviews.'], ['Press Launch', 'YouTube is scheduled first, then each video goes to your US Amazon storefront.']]}
        guide={<LiftoffGuide />}
        title="Bulk Amazon upload"
        subtitle={<>Up to ten videos, one press. Choose your CTA and thumbnail look once, give each video its product, then press Launch. MVP burns the CTA, builds every thumbnail, schedules YouTube with paid promotion and AI use set, then sends each video to your US Amazon storefront, and shows you where each one landed.<span className="block mt-1 text-[12px]">Formerly Liftoff.</span></>}
      />
      <HorizontalKitForPro className="mb-4" />
      <div className="pb-28">
        <LaunchBoard />
      </div>
    </>
  )
}
