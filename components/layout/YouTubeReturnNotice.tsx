'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT GOOGLE ANSWERED, ON THE PAGE THE MEMBER CAME BACK TO (lib/youtube-
// upload-grant). Clip Factory, Launchpad and the Shorts studio send members to
// Google for upload access and get them back with the answer in the address,
// but none of them read it: an unticked box, a grant on the wrong channel or
// a refusal looked like nothing happened, and the next press went to Google
// again. Pages that say it themselves are left to it.

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { toast } from 'sonner'
import { youtubeReturnNotice, withoutReturnNotice, clearUploadGrant, OWN_NOTICE_PATHS } from '@/lib/youtube-upload-grant'

export default function YouTubeReturnNotice() {
  const pathname = usePathname() || ''
  useEffect(() => {
    if (OWN_NOTICE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return
    const n = youtubeReturnNotice(window.location.search)
    if (!n) return
    // An answer the member can act on frees the next trip to Google.
    if (n.kind === 'error') { clearUploadGrant(); toast.error(n.text, { duration: 30_000 }) }
    else toast.success(n.text, { duration: 10_000 })
    // Said once: a reload does not say it again.
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${withoutReturnNotice(window.location.search)}${window.location.hash}`)
  }, [pathname])
  return null
}
