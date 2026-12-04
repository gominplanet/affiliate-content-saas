// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVERY GUIDED TOUR, BY PLACE (Seb, 2026-12-04: "add tours to it all where
// you can"). 'app' for the tour of MVP itself, 'page:<address>' for a page,
// 'trybe:<tab>' for a TRYBE tab
// (lib/tours/place, components/tour/TourHost). Loaded after the page, in its
// own file, so no page waits for the words of every tour.

import { TRYBE_HOME_TOUR, type Tour } from '@/lib/spotlight-tour'
import { APP_TOUR } from '@/lib/tours/app'
import { TOURS as TRYBE_A } from '@/lib/tours/trybe-a'
import { TOURS as TRYBE_B } from '@/lib/tours/trybe-b'
import { TOURS as MVP_VIDEO } from '@/lib/tours/mvp-video'
import { TOURS as MVP_CONTENT } from '@/lib/tours/mvp-content'
import { TOURS as MVP_PRODUCTS } from '@/lib/tours/mvp-products'
import { TOURS as MVP_BRANDS } from '@/lib/tours/mvp-brands'
import { TOURS as MVP_SOCIAL } from '@/lib/tours/mvp-social'
import { TOURS as MVP_MORE } from '@/lib/tours/mvp-more'

export const TOURS: Record<string, Tour> = {
  // The tour of MVP itself, from the menu (components/tour/TourHost APP_PLACE).
  app: APP_TOUR,
  'trybe:home': TRYBE_HOME_TOUR,
  ...TRYBE_A,
  ...TRYBE_B,
  ...MVP_VIDEO,
  ...MVP_CONTENT,
  ...MVP_PRODUCTS,
  ...MVP_BRANDS,
  ...MVP_SOCIAL,
  ...MVP_MORE,
}
