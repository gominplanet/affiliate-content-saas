import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import Script from 'next/script'
import PixelRouteViews from '@/components/analytics/PixelRouteViews'
import { Analytics } from '@vercel/analytics/next'
import { ThemeProvider } from 'next-themes'
import './globals.css'

// Self-hosted, subset-optimized, variable fonts via next/font. Loading these
// at the root layout means every page (dashboard + marketing) gets crisp,
// consistent typography on every OS — including Windows + Android, which
// don't have SF Pro and were rendering Arial under the old stack.
//
// THE FILES LIVE IN THE REPO (app/fonts, 2026-12-22): next/font/google fetched
// them from Google at every build, and Google sometimes answered with a font
// address without a file ending, which next/font cannot read ("Cannot read
// properties of null (reading '1')"). That failed about one Vercel build in
// four with nothing wrong in the code. The same Latin variable files, from
// Fontsource on npm, under the SIL Open Font License (app/fonts/LICENSE-*).
const inter = localFont({
  src: './fonts/inter-latin-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-sans',
})

const geistMono = localFont({
  src: './fonts/geist-mono-latin-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-mono',
})

// Display font for the public /affiliates landing page (Plus Jakarta Sans).
// Scoped via the CSS var so it ships everywhere but is only referenced there.
const jakarta = localFont({
  src: './fonts/plus-jakarta-sans-latin-wght-normal.woff2',
  weight: '200 800',
  display: 'swap',
  variable: '--font-jakarta',
})

// Headings in the Teal Pop look (lib/look, globals.css [data-look="teal"]).
// Not preloaded: only an account on that look ever asks for it.
const sora = localFont({
  src: './fonts/sora-latin-wght-normal.woff2',
  weight: '100 800',
  display: 'swap',
  variable: '--font-sora',
  preload: false,
})

export const metadata: Metadata = {
  metadataBase: new URL('https://www.mvpaffiliate.io'),
  title: {
    default: 'MVP Affiliate',
    template: '%s · MVP Affiliate',
  },
  description: 'Run your whole Amazon affiliate business and your TRYBE brand deals, written in your real voice.',
  openGraph: {
    title: 'MVP Affiliate',
    description: 'Run your whole Amazon affiliate business and your TRYBE brand deals, written in your real voice.',
    url: 'https://www.mvpaffiliate.io',
    siteName: 'MVP Affiliate',
    // No images here on purpose. app/opengraph-image.tsx generates the card,
    // and file-based metadata takes precedence, so listing a second image would
    // only leave a stale path to trip over later.
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MVP Affiliate',
    description: 'Run your whole Amazon affiliate business and your TRYBE brand deals, written in your real voice.',
    // Same card as Open Graph, from app/opengraph-image.tsx.
  },
  other: {
    // Pinterest domain verification — links mvpaffiliate.io to our Pinterest
    // business account so the Pinterest Developer Platform can verify the
    // app's website during API access review.
    'p:domain_verify': '5e1f4647f3b22f7c34b62e98e2ece410',
  },
}

export const viewport: Viewport = {
  themeColor: '#ffffff',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // Rewardful affiliate tracking — only loads when key is set in env, so
  // dev/preview builds without the env var don't fire the script.
  const rewardfulKey = process.env.NEXT_PUBLIC_REWARDFUL_KEY
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${geistMono.variable} ${jakarta.variable} ${sora.variable}`}>
      <body suppressHydrationWarning>
        {/* Impact.com site verification. Rendered as a literal tag (not via
            metadata.other) because Impact's crawler checks the `value`
            attribute, and Next's metadata API only emits `content`. React 19
            hoists this <meta> into <head>. */}
        <meta {...({ name: 'impact-site-verification', value: 'e55f7edf-8f38-42e9-8db5-ef3793169671' } as React.MetaHTMLAttributes<HTMLMetaElement>)} />
        {rewardfulKey && (
          <>
            <Script
              id="rewardful-queue"
              strategy="beforeInteractive"
            >{`(function(w,r){w._rwq=r;w[r]=w[r]||function(){(w[r].q=w[r].q||[]).push(arguments)}})(window,'rewardful');`}</Script>
            <Script
              src="https://r.wdfl.co/rw.js"
              data-rewardful={rewardfulKey}
              strategy="afterInteractive"
            />
          </>
        )}
        {/* Meta (Facebook) Pixel — for the Meta ads driving to the sales pages.
            Production-only so dev/preview PageViews don't pollute the pixel's
            audience + conversion data. Loads site-wide (like Rewardful above) so
            it fires on the landing/sales pages AND captures conversion events. */}
        {process.env.NODE_ENV === 'production' && (
          <>
            <Script id="meta-pixel" strategy="afterInteractive">{`
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '301488807119194');
fbq('track', 'PageView');
            `}</Script>
            <noscript>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img height="1" width="1" style={{ display: 'none' }} alt="" src="https://www.facebook.com/tr?id=301488807119194&ev=PageView&noscript=1" />
            </noscript>
            {/* THE SCRIPT ABOVE FIRES ONCE PER HARD LOAD, so every page a
                visitor read after the first one was invisible and its events
                were filed at the URL they arrived on. Over the five days to
                2026-10-21 the dataset held exactly one URL for everything it
                had. This counts marketing-page navigation; lib/pixel-routes
                says which pages and why the dashboard's 89 routes are not
                among them. */}
            <PixelRouteViews />
          </>
        )}
        {/* Default theme flipped to 'dark' for the V2 dashboard chrome
            (task #143). next-themes persists the user choice in
            localStorage, so anyone who toggled to a specific theme
            previously keeps their pick. Only first-load users see the
            new dark default. */}
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
          {children}
        </ThemeProvider>
        {/* Vercel Analytics. Page views and referrers for the traffic the Meta
            campaign is buying, which the pixel above cannot tell us: the pixel
            answers "did this click convert", and this answers "where did the
            people who did not convert go".

            PRODUCTION ONLY, for the same reason the pixel is. Preview
            deployments are real URLs that we and Vercel's own bots load, and
            their page views land in the same dataset as the live site unless
            the component is simply not rendered. The package no-ops in local
            dev on its own; it does not no-op on a preview. */}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
