// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// A NEW SCREEN STARTS AT ITS TOP (Seb, 2026-12-02, on his phone: "every time
// I go to the next page, it seems like my phone brings me to the bottom of
// the page"). The phone page swaps one screen for another in place, and the
// dashboard scrolls an inner panel (its main), not the window, so the next
// screen opened as far down as the last one was scrolled. This scrolls the
// panel that holds the element, and the window, back to the top.

export function scrollToTop(el: HTMLElement | null): void {
  if (typeof window === 'undefined') return
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const y = window.getComputedStyle(p).overflowY
    if ((y === 'auto' || y === 'scroll') && p.scrollHeight > p.clientHeight) p.scrollTop = 0
  }
  window.scrollTo(0, 0)
}
