/**
 * /trybe: TRYBE (Pro, in Find products; the Amazon plan gets a preview). SCOUT
 * reads TRYBE's Discover Brands, MVP studies each brand's website and drafts a
 * first message from the creator's core message, the creator skims the
 * Ready to send list and presses Send all, and SCOUT requests to join each brand
 * slowly, under a daily cap.
 */
'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useEffectiveTier } from '@/lib/useEffectiveTier'
import ProUpgradePanel from '@/components/upgrade/ProUpgradePanel'
import { trybeAccess, canUsePreview, canUseTrybePreview, previewOpenToPro } from '@/lib/labs-preview'
import { getViewAsTier } from '@/lib/view-as'
import TrybeOutreach from '@/components/labs/TrybeOutreach'
import { videoBuilderHad } from '@/lib/trybe-plan'
import { videoEditingOpen } from '@/lib/video-editing'
import TrybePhone from '@/components/labs/TrybePhone'
import VideoKitBanner from '@/components/trybe/VideoKitBanner'
import { isPhoneDevice, TRYBE_FULL_PAGE_KEY } from '@/lib/trybe-phone'

export default function TrybeOutreachPage() {
  const tier = useEffectiveTier()
  // ON A PHONE OR TABLET (Seb, 2026-12-01): SCOUT cannot run there, so TRYBE
  // is the phone companion (components/labs/TrybePhone), unless the member
  // asked for the full page in this visit.
  const [phone, setPhone] = useState<boolean | null>(null)
  useEffect(() => {
    let full = false
    try { full = sessionStorage.getItem(TRYBE_FULL_PAGE_KEY) === '1' } catch { /* storage blocked: the phone page */ }
    setPhone(!full && isPhoneDevice({ ua: navigator.userAgent, touchPoints: navigator.maxTouchPoints, platform: navigator.platform, narrowTouch: window.matchMedia('(max-width: 767px) and (hover: none) and (pointer: coarse)').matches }))
  }, [])
  const openFull = () => { try { sessionStorage.setItem(TRYBE_FULL_PAGE_KEY, '1') } catch { /* this view only */ } setPhone(false) }

  // An admin viewing as Free sees TRYBE MVP Free before it is live (lib/trybe-free).
  const access = tier !== null ? trybeAccess(tier, { adminPreview: getViewAsTier() !== null }) : null
  if (phone === null && tier !== null) return <div className="flex items-center justify-center py-24 text-sm text-[#86868b] dark:text-[#8e8e93]"><Loader2 size={16} className="animate-spin" /></div>
  // The MVP Video Kit, as one line: it is downloaded on a computer (components/trybe/VideoKitBanner).
  if (phone && (access === 'full' || access === 'free')) return <><div className="max-w-xl mx-auto mb-4"><VideoKitBanner phone /></div><TrybePhone onFull={openFull} /></>
  if (access === 'full') return <TrybeOutreach v2={canUsePreview('trybe_v2', tier)} layout={canUsePreview('trybe_layout', tier)} topBoard={canUsePreview('trybe_top_board', tier)} adWatch={canUseTrybePreview('ad_watch', tier)} attribution={canUseTrybePreview('attribution_check', tier)} amazonMatch={canUseTrybePreview('amazon_match', tier)} trybeEdit={canUsePreview('trybe_edit', tier)} studio={videoBuilderHad(tier, null)} editingOff={!videoEditingOpen(tier)} />
  // The Amazon plan: Find brands to browse, the rest shown as Pro (Seb, 2026-10-14).
  if (access === 'preview') return <TrybeOutreach preview />
  // TRYBE MVP FREE (Seb, 2026-11-19): the same TRYBE as Pro, with what costs AI
  // or saves the most time shown as Pro (lib/trybe-free).
  // Ad Watch with the Paid link check, and Sales tracking, are open to it too (Seb, 2026-12-15).
  if (access === 'free') return <TrybeOutreach free v2={previewOpenToPro('trybe_v2')} layout={previewOpenToPro('trybe_layout')} topBoard={previewOpenToPro('trybe_top_board')} adWatch={previewOpenToPro('ad_watch')} amazonMatch={previewOpenToPro('amazon_match')} attribution={previewOpenToPro('attribution_check')} editingOff={!videoEditingOpen(tier)} />
  // Not on this plan: say so, never a silent bounce.
  if (tier !== null) return <ProUpgradePanel feature="TRYBE" body="TRYBE in MVP finds brands on TRYBE that fit your channel, writes each one a first message in your words, and SCOUT sends your requests to join. It is part of the Pro plan." />

  return (
    <div className="flex items-center justify-center py-24 text-sm text-[#86868b] dark:text-[#8e8e93]">
      <Loader2 size={16} className="animate-spin" />
    </div>
  )
}
