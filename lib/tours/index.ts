// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// EVERY GUIDED TOUR, BY PLACE (Seb, 2026-12-04: "add tours to it all where
// you can"). 'page:<address>' for a page, 'trybe:<tab>' for a TRYBE tab
// (lib/tours/place, components/tour/TourHost). Loaded after the page, in its
// own file, so no page waits for the words of every tour.

import { TRYBE_HOME_TOUR, type Tour } from '@/lib/spotlight-tour'

export const TOURS: Record<string, Tour> = {
  'trybe:home': TRYBE_HOME_TOUR,
}
