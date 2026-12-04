import type { Metadata } from 'next'
import { BookOpen, Youtube, Clapperboard, ExternalLink } from 'lucide-react'
import { TUTORIAL_VIDEOS_PAUSED, LATEST_VIDEO } from '@/lib/tutorial-videos'
import { ByLook } from '@/components/layout/teal-ui'
import PageHero from '@/components/layout/PageHero'

export const metadata: Metadata = { title: 'Tutorials' }

// MVP Affiliate's YouTube channel — the "Subscribe" CTA at the top of the page.
// `?sub_confirmation=1` makes YouTube pop the subscribe confirmation dialog on
// arrival.
const MVP_YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/@MVPaffiliate?sub_confirmation=1'

const TUTORIALS = [
  {
    id: 'aBo0ruDuVuE',
    title: 'Step 1: Onboarding Walkthrough',
    description: 'A complete setup guide, from connecting WordPress and YouTube to generating your first blog post and pushing it everywhere.',
    category: 'Getting Started',
    accent: '#7C3AED',
  },
  {
    id: 'QTH5x8KYHnk',
    title: 'Step 2: Brand Identity Set Up',
    description: 'Configure your brand profile, voice training, and author identity so every post sounds exactly like you.',
    category: 'Getting Started',
    accent: '#DB2777',
  },
  {
    id: 'nHrSHlrN9pI',
    title: 'Step 3: YouTube Co-Pilot',
    description: 'Optimize your video titles, descriptions, tags, and thumbnails with the YouTube Co-Pilot so your videos get found and earn the click.',
    category: 'Getting Started',
    accent: '#2563EB',
  },
  {
    id: '6YVGN_8EQh8',
    title: 'Step 4: Blog posts',
    description: 'Turn any YouTube review into a full, SEO-optimized blog post on your WordPress site, automatically.',
    category: 'Getting Started',
    accent: '#059669',
  },
  {
    id: 'QuH28nzKWFQ',
    title: 'Step 5: Social Push',
    description: 'Push every post out to all your connected social platforms at once with Social Push.',
    category: 'Getting Started',
    accent: '#EA580C',
  },
  {
    id: 'cWHZh3LRlLg',
    title: 'Step 6: Complete Walkthrough',
    description: 'A full tour of MVP Affiliate with every extra feature explained, so you know exactly what the platform can do.',
    category: 'Getting Started',
    accent: '#0891B2',
  },
]

export default function TutorialsPage() {
  return (
    <div className="max-w-7xl mx-auto px-6 sm:px-8 py-10">
      <ByLook
        teal={(
          <PageHero title="Tutorials" subtitle="Step-by-step video guides to get the most out of MVP Affiliate." />
        )}
        classic={(
          <>
          {/* Header */}
          <div className="mb-10">
            <div className="flex items-center gap-3 mb-2">
              <span
                className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ background: 'linear-gradient(135deg, #7C3AED 0%, #DB2777 100%)' }}
              >
                <BookOpen size={17} className="text-white" />
              </span>
              <h1 className="text-[28px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                Tutorials
              </h1>
            </div>
            <p className="text-[14px] mt-1 ml-12" style={{ color: 'var(--text-soft)' }}>
              Step-by-step video guides to get the most out of MVP Affiliate.
            </p>
          </div>
          </>
        )}
      />

      {/* Subscribe CTA — the MVP YouTube channel has ongoing tips & tricks for
          Amazon Influencers / Associates and affiliate marketing beyond these
          onboarding videos, so we point people there and ask for the sub. */}
      <a
        href={MVP_YOUTUBE_CHANNEL_URL}
        target="_blank"
        rel="noopener noreferrer"
        data-tour="tut-subscribe"
        className="mb-8 flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border p-5 transition-opacity hover:opacity-95"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <span className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: '#FF0000' }}>
          <Youtube size={24} className="text-white" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
            Subscribe to MVP Affiliate on YouTube
          </p>
          <p className="text-[13px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-soft)' }}>
            Fresh tips &amp; tricks for Amazon Influencers, Amazon Associates, and affiliate marketing in general, plus deep dives on every MVP feature. New videos regularly.
          </p>
        </div>
        <span
          className="inline-flex items-center justify-center gap-2 self-start sm:self-center px-5 py-2.5 rounded-xl text-[13px] font-bold text-white flex-shrink-0 whitespace-nowrap"
          style={{ background: '#FF0000' }}
        >
          <Youtube size={16} /> Subscribe
        </span>
      </a>

      {/* THE LATEST VIDEO (Seb, 2026-11-10: "let's add the latest video ...
          inside of tutorials"), pinned in lib/tutorial-videos, shown while
          the step by step tutorials are re-recorded too. */}
      <section
        aria-label="Latest video"
        className="mb-8 rounded-2xl border overflow-hidden grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="relative w-full aspect-video bg-black">
          <iframe
            src={`https://www.youtube.com/embed/${LATEST_VIDEO.id}?rel=0&modestbranding=1`}
            title={LATEST_VIDEO.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 w-full h-full border-0"
          />
        </div>
        <div className="p-5 sm:p-6 flex flex-col gap-2 justify-center min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] px-2 py-0.5 rounded-full" style={{ background: 'rgba(220,38,38,0.12)', color: '#DC2626' }}>Latest video</span>
            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-soft)' }}>{LATEST_VIDEO.kind}, {new Date(LATEST_VIDEO.published).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>
          </div>
          <h2 className="text-[18px] font-semibold leading-snug" style={{ color: 'var(--text)', textWrap: 'balance' }}>{LATEST_VIDEO.title}</h2>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-soft)' }}>{LATEST_VIDEO.description}</p>
          <a
            href={`https://www.youtube.com/watch?v=${LATEST_VIDEO.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1.5 self-start text-[13px] font-semibold underline"
            style={{ color: 'var(--text)' }}
          >
            Watch on YouTube <ExternalLink size={13} />
          </a>
        </div>
      </section>

      {/* NEW TUTORIALS ON THE WAY. The old videos predate most of what MVP
          does now, so they are hidden (lib/tutorial-videos) rather than left
          up showing screens that no longer look like this. */}
      {TUTORIAL_VIDEOS_PAUSED && (
        <div
          data-tour="tut-soon"
          className="rounded-2xl border p-6 sm:p-8 flex flex-col sm:flex-row gap-5 sm:items-center"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <span
            className="w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0"
            style={{ background: 'linear-gradient(135deg, #7C3AED 0%, #DB2777 100%)' }}
          >
            <Clapperboard size={26} className="text-white" />
          </span>
          <div className="min-w-0">
            <p className="text-[17px] font-semibold" style={{ color: 'var(--text)' }}>
              New tutorials are on the way
            </p>
            <p className="text-[13.5px] mt-1 leading-relaxed max-w-2xl" style={{ color: 'var(--text-soft)' }}>
              MVP has grown a lot, so I am recording brand new tutorials that show off the latest features from start to finish.
              They will appear right here as soon as they are ready. In the meantime, subscribe above to be the first to see them,
              or open <a href="/assistant" className="underline font-medium" style={{ color: 'var(--text)' }}>Ask MVP</a> if you get stuck on anything.
            </p>
            <p className="text-[12.5px] mt-3 font-medium" style={{ color: 'var(--text-faint)' }}>Seb</p>
          </div>
        </div>
      )}

      {/* Video grid */}
      {!TUTORIAL_VIDEOS_PAUSED && (
      <div data-tour="tut-grid" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {TUTORIALS.map((t) => (
          <article
            key={t.id}
            className="rounded-2xl overflow-hidden border flex flex-col"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            {/* Embed */}
            <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0, flexShrink: 0 }}>
              <iframe
                src={`https://www.youtube.com/embed/${t.id}?rel=0&modestbranding=1`}
                title={t.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 0 }}
              />
            </div>

            {/* Meta */}
            <div className="px-4 py-3 flex flex-col gap-1">
              <span
                className="text-[9px] font-bold uppercase tracking-[0.12em]"
                style={{ color: t.accent }}
              >
                {t.category}
              </span>
              <h2 className="text-[14px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
                {t.title}
              </h2>
              <p className="text-[12px] leading-relaxed line-clamp-3" style={{ color: 'var(--text-soft)' }}>
                {t.description}
              </p>
            </div>
          </article>
        ))}
      </div>
      )}

      {/* More coming soon */}
      {!TUTORIAL_VIDEOS_PAUSED && (
      <div
        className="mt-8 rounded-2xl border border-dashed flex items-center justify-center py-10"
        style={{ borderColor: 'var(--border)' }}
      >
        <p className="text-[13px]" style={{ color: 'var(--text-faint)' }}>
          More tutorials coming soon
        </p>
      </div>
      )}
    </div>
  )
}
