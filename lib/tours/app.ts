// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE TOUR OF MVP ITSELF (Seb, 2026-12-04: "continue with the tour of
// everything"): the frame every page sits in, from any page. The menu (or
// its button on a phone), search, the blog switcher, the alerts and
// shortcuts in the top bar, the account, and where each page's own tour is.
// Markers in components/layout/DashboardShellV2.tsx; Tour of MVP in the menu
// starts it (components/tour/TourHost). Every line says what the frame does.

import type { Tour } from '@/lib/spotlight-tour'

export const APP_TOUR: Tour = {
  id: 'app-v1',
  steps: [
    { title: 'Welcome to MVP', body: 'A one minute look at how MVP is laid out. Next and Back move through it, and Skip tour closes it.' },
    { target: ['app-menu', 'app-menu-phone'], title: 'Everything in one menu', body: 'Every part of MVP lives in the menu, grouped by what it is for. Pick one to open it.' },
    { target: ['app-search'], title: 'Search MVP', body: 'Type what you want to do and jump straight to that page or setting. Ctrl K, or Cmd K on a Mac, opens it from anywhere.' },
    { target: ['app-site'], title: 'Your blog', body: 'The WordPress site MVP publishes to. With more than one site, pick one here and the whole app works on it.' },
    { target: ['app-alerts'], title: 'Alerts and shortcuts', body: 'Buttons show up here when something needs you, like your weekly recap, a SCOUT update or a social account that stopped posting. Support and light or dark mode are always here.' },
    { target: ['app-account'], title: 'Your account', body: 'The account you are signed in with and your plan. Sign out from here.' },
    { target: ['tour-again'], title: 'Every page has a tour', body: 'Press Take the tour at the top of a page to see what it does, step by step.' },
    { target: ['app-tour-start'], title: 'See this again any time', body: 'Tour of MVP in the menu starts this tour over.' },
  ],
}
