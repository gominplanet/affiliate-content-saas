'use client'
// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential. No copying, redistribution, reverse-engineering, or reuse. See LICENSE.
//
// IN THE NEW LOOK (lib/look) this draws the shared header card instead
// (components/layout/teal-ui TealHeader): the page's menu section in its
// colour, the title, the subtitle as its line, the actions as its buttons,
// and the page's picture as the art (lib/banner-art; its menu icon until it
// has one). Every page using PageHero gets it.
//
// PageHero — the V2 page-header used across the dashboard routes.
//
// Replaces the legacy <Header> component (task #143 Phase 2). Renders a
// hero banner with violet/pink radial gradients (opacity adapts to the
// theme via --hero-opacity), a 32px page title, an optional subtitle,
// and an optional actions slot to the right.
//
// Pages opt in by importing this and dropping it at the top of their
// return statement. The negative margins pull the hero out to the
// shell's edges so the gradient bleeds full-width.

import type { ReactNode } from 'react'
import { useLook, useActiveNav } from './shell-nav-context'
import { TealHeader, TealSteps } from './teal-ui'
import { bannerFor } from '@/lib/banner-art'
import { TourButton, useTour } from '@/components/tour/TourHost'

interface PageHeroProps {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  /** Optional accent colour mixed into the gradient. Defaults to the
   *  violet/pink combo used on the dashboard hero. Pass any rgba string
   *  with alpha; the component layers it as a third radial. */
  accent?: string
  /** Optional block (a video, an illustration) pinned right of the title as a
   *  true second column. Distinct from `actions`, which is a shrink-to-fit
   *  button row: a wide media block can't share a flex-wrap line with a
   *  full-width subtitle, so `media` switches the header to a grid. Stacks
   *  below the text on narrow screens. */
  media?: ReactNode
  /** Optional per-tool guide trigger (a <ToolGuide/>), pinned to the very
   *  top-right of the hero so it never competes with the title, subtitle, or
   *  actions row. This is where the "Full guide" link lives, one per tool. */
  guide?: ReactNode
  /** The job's steps, in the order they happen: drawn under the header card
   *  in the new look only (lib/look). A plain list, so a page drawn on the
   *  server can pass it too. */
  steps?: Array<[string, string]>
}

export default function PageHero({ title, subtitle, actions, accent, media, guide: ownGuide, steps }: PageHeroProps) {
  const look = useLook()
  const active = useActiveNav()
  // TAKE THE TOUR, TOP RIGHT, ON EVERY PAGE THAT HAS ONE (components/tour/TourHost;
  // Seb, 2026-12-04: "add tours to it all where you can"), beside the page's guide.
  const hasTour = !!useTour()?.tour
  const guide = hasTour ? <div className="flex items-center gap-2"><TourButton />{ownGuide}</div> : ownGuide
  if (look === 'teal') {
    return (
      <>
      <TealHeader
        eyebrow={active?.section}
        color={active?.color}
        tint={active?.tint}
        icon={active?.icon}
        banner={bannerFor(active?.label)}
        title={title}
        line={subtitle}
        actions={actions}
        guide={guide}
        art={media ? <div className="flex-[1_1_300px] max-w-[420px] min-w-0">{media}</div> : undefined}
      />
      {steps && steps.length > 0 && <TealSteps steps={steps} />}
      </>
    )
  }
  return (
    <div
      // mvp-page-hero: the new look (globals.css [data-look="teal"]) draws this
      // as a white card with a bold heading instead of a full-width glow.
      className="mvp-page-hero -mx-4 sm:-mx-6 lg:-mx-8 -mt-6 mb-8 relative overflow-hidden border-b"
      style={{ borderColor: 'var(--border)' }}
    >
      {guide && (
        <div className="absolute top-3 right-4 sm:right-6 z-10">{guide}</div>
      )}
      <div
        className="mvp-page-hero-glow absolute inset-0 pointer-events-none"
        style={{
          opacity: 'var(--hero-opacity)',
          background: `
            radial-gradient(50% 80% at 20% 30%, rgb(var(--brand-rgb) / 0.45), transparent 60%),
            radial-gradient(50% 70% at 85% 20%, rgba(192, 38, 211, 0.30), transparent 65%)
            ${accent ? `, radial-gradient(60% 60% at 50% 90%, ${accent}, transparent 70%)` : ''}
          `,
        }}
      />
      <div
        className={
          media
            // The media column may shrink to 300px so the title never gets
            // squeezed onto two lines on a 1024px viewport beside the sidebar.
            ? 'relative px-6 sm:px-8 pt-10 pb-8 grid gap-6 lg:gap-10 items-center lg:grid-cols-[minmax(0,1fr)_minmax(300px,400px)]'
            : 'relative px-6 sm:px-8 pt-10 pb-8 flex items-end justify-between gap-4 flex-wrap'
        }
      >
        <div className="min-w-0">
          <h1
            className="text-[32px] font-semibold tracking-tight"
            style={{ color: 'var(--text)' }}
          >
            {title}
          </h1>
          {subtitle && (
            <p className="text-[14px] mt-2" style={{ color: 'var(--text-soft)' }}>
              {subtitle}
            </p>
          )}
          {media && actions && (
            <div className="flex items-center gap-2 mt-4">{actions}</div>
          )}
        </div>
        {media && <div className="min-w-0">{media}</div>}
        {!media && actions && (
          <div className="flex items-center gap-2 flex-shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  )
}
