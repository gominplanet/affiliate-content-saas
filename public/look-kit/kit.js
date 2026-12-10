// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// THE LOOK KIT (Seb, 2026-12-01, look-kit-prompt.pdf; every piece below was
// approved on the preview reel the same day: "The pieces in the reel are
// good. I'll approve all of them"). Rebuilt from the kit's own numbers
// (section 4): the springs, sizes as fractions of the frame, timings and
// colours.
//
// ONE FILE, THREE PLACES. The video server draws each video's pieces with it
// in Chromium (kit-render.js), the preview reel uses it
// (scripts/look-kit/kit.html), and members see the same animation live in
// the Video Builder's look picker (public/look-kit/kit.js, a copy kept the
// same by scripts/test-look-kit.ts). So what Seb approved is what renders,
// and what a member previews is what they get.
//
// Every piece is drawn from the time alone: frame(plan, t) is the HTML of
// everything on screen at t seconds, in the kit's layer order (4.0.6). Its
// numbers are rounded to two places, so a piece that has settled gives the
// very same HTML frame after frame and the renderer draws it once.
;(function (root) {
  const W = 1080, H = 1920, FPS = 30

  // ── shared primitives (4.0) ────────────────────────────────────────────────
  /** Remotion's spring, exactly (4.0.3): 0 at and before frame 0. */
  function spring(f, damping = 10, stiffness = 100, mass = 1) {
    if (f <= 0) return 0
    const t = f / FPS, z = damping / (2 * Math.sqrt(stiffness * mass)), w0 = Math.sqrt(stiffness / mass)
    if (z < 1) { const w1 = w0 * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w0 * t) * (Math.cos(w1 * t) + (z * w0 / w1) * Math.sin(w1 * t)) }
    return 1 - Math.exp(-w0 * t) * (1 + w0 * t)
  }
  const E = { lin: (x) => x, quad: (x) => x * x, cubic: (x) => x * x * x, out: (g) => (x) => 1 - g(1 - x), inOut: (g) => (x) => (x < 0.5 ? g(2 * x) / 2 : 1 - g(2 * (1 - x)) / 2) }
  /** interpolate(f, [a, b, ...], [v0, v1, ...], easing), clamped both ends (4.0.4). */
  function interp(f, xs, ys, ease = E.lin) {
    if (f <= xs[0]) return ys[0]
    for (let i = 1; i < xs.length; i++) if (f <= xs[i]) { const u = ease((f - xs[i - 1]) / (xs[i] - xs[i - 1])); return ys[i - 1] + (ys[i] - ys[i - 1]) * u }
    return ys[ys.length - 1]
  }
  const fadeOut = (f, dur, n = 8) => interp(f, [dur - n, dur], [1, 0])
  /** Remotion's random(seed): any stable hash to [0, 1). */
  function rnd(seed) { let h = 2166136261; for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return ((h >>> 0) % 100000) / 100000 }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const lines = (s) => String(s).split('\n')
  const longest = (s) => Math.max(3, ...lines(s).map((l) => l.length))
  /** A colour from a plan: a #hex only, else the piece's own default. */
  const hex = (c, d) => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : d)
  /** The At wrapper (4.0.5): centred on (x, y) as fractions of the frame. */
  const at = (x, y, rot, s, inner, extra = '') => `<div class="at" style="position:absolute;display:flex;flex-direction:column;align-items:center;text-align:center;left:${W * x}px;top:${H * y}px;transform:translate(-50%,-50%) rotate(${rot}deg) scale(${s});${extra}">${inner}</div>`

  // ── 4.2 titles ─────────────────────────────────────────────────────────────
  const TITLE = {
    slam(o, f, dur) {
      const size = o.size ? W * o.size : Math.min(0.26 * W, 0.86 * W / (longest(o.text) * 0.5))
      const a = f - 5
      let s = f < 5 ? interp(f, [0, 5], [2.6, 1], E.cubic) : 1 - 0.09 * Math.exp(-a / 2.6) * Math.cos(1.25 * a)
      let dx = 0, dy = 0
      if (a >= 0 && a < 9) { const sh = (1 - a / 9) * 0.07 * size; dx = sh * (rnd(`sx${f}`) - 0.5) * 2; dy = sh * (rnd(`sy${f}`) - 0.5) * 2 }
      const e = fadeOut(f, dur, 6); s *= 0.85 + 0.15 * e
      const txt = esc(o.text.toUpperCase()).replace(/\n/g, '<br>')
      const base = `font-family:Anton;line-height:.92;white-space:nowrap;font-size:${size}px`
      let rings = ''
      for (const delay of [0, 3]) {
        const g = a - delay
        if (g >= 0 && g <= 12) rings += `<div style="position:absolute;inset:0;${base};color:transparent;-webkit-text-stroke:${Math.max(2, 0.025 * size)}px ${hex(o.accent, '#fff')};transform:scale(${1 + 0.05 * g});opacity:${0.6 * (1 - g / 12)}">${txt}</div>`
      }
      // Settled (the squash rung out): drawn the same from here, so the renderer draws it once.
      if (a > 30) s = 0.85 + 0.15 * e
      const main = `<div style="position:relative;${base};color:${hex(o.color, '#ffd400')};-webkit-text-stroke:${Math.round(0.07 * size)}px #111;paint-order:stroke fill;text-shadow:0 ${0.05 * size}px 0 #111,0 ${0.08 * size}px ${0.25 * size}px rgba(0,0,0,.5)">${rings}${txt}</div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -4, s, main, `margin-left:${dx}px;margin-top:${dy}px;opacity:${Math.min(1, f / 1.5) * e}`)
    },
    highlight(o, f, dur) {
      const size = o.size ? W * o.size : Math.min(0.12 * W, 0.78 * W / (longest(o.text) * 0.68 * 0.9))
      const rows = lines(o.text).map((l, i) => {
        const p = interp(f - 5 * i, [1, 10], [0, 1], E.out(E.cubic))
        return `<div style="position:relative;margin:${0.04 * size}px 0;padding:0 ${0.22 * size}px">
          <div style="position:absolute;left:0;right:0;top:8%;bottom:4%;background:${hex(o.color, '#ffe14a')};border-radius:${0.1 * size}px;transform-origin:left center;transform:scaleX(${p}) skewX(-8deg)"></div>
          <div style="position:relative;color:${hex(o.accent, '#111')};clip-path:inset(-20% ${100 - 100 * p}% -20% 0)">${esc(l)}</div></div>`
      }).join('')
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -2, 1, `<div style="font:800 ${size}px 'Bricolage Grotesque';line-height:1.12;white-space:nowrap;filter:drop-shadow(0 10px 22px rgba(0,0,0,.35))">${rows}</div>`, `opacity:${fadeOut(f, dur)}`)
    },
    marker(o, f, dur) {
      const size = o.size ? W * o.size : Math.min(0.15 * W, 0.9 * W / (longest(o.text) * 0.74))
      const p = interp(f, [1, 13], [0, 1], E.inOut(E.quad)), q = interp(f, [12, 20], [0, 1], E.out(E.quad))
      const inner = `<div style="position:relative;font-family:'Permanent Marker';font-size:${size}px;line-height:1.05;white-space:nowrap;color:${hex(o.color, '#fff')};padding-bottom:${0.32 * size}px;text-shadow:0 ${0.04 * size}px 0 rgba(0,0,0,.55),0 ${0.06 * size}px ${0.2 * size}px rgba(0,0,0,.45)">
        <div style="clip-path:inset(-40% ${100 - 100 * p}% -40% -10%)">${esc(o.text).replace(/\n/g, '<br>')}</div>
        <svg viewBox="0 0 100 20" preserveAspectRatio="none" style="position:absolute;left:0;bottom:0;width:100%;height:${0.32 * size}px;clip-path:inset(-40% ${100 - 100 * q}% -40% -10%)"><path d="M2 13 C 20 5, 42 17, 60 10 S 88 6, 98 9" fill="none" stroke="${hex(o.accent, '#ff4d6d')}" stroke-width="${0.09 * size}" vector-effect="non-scaling-stroke" stroke-linecap="round"/></svg></div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -5, 1, inner, `opacity:${fadeOut(f, dur)}`)
    },
    typewriter(o, f, dur) {
      const size = o.size ? W * o.size : Math.min(0.075 * W, 0.74 * W / (longest(o.text) * 0.62))
      const all = o.text.replace(/\n/g, '')
      const n = Math.max(0, Math.floor((f - 4) / 1.25))
      const done = n >= all.length
      const cursorOn = !done || Math.floor(f / 8) % 2 === 0
      const pop = spring(f, 16, 160)
      const accent = hex(o.accent, '#ff2e63')
      const block = (ml, mr) => `<span style="display:inline-block;width:${0.55 * size}px;height:${0.98 * size}px;background:${accent};vertical-align:${-0.16 * size}px;margin-left:${ml}px;margin-right:${mr}px"></span>`
      let k = 0
      const typed = lines(o.text).map((l) => {
        let s = ''
        for (const ch of l) { s += `<span style="opacity:${k < n ? 1 : 0}">${esc(ch)}</span>`; k++; if (k === Math.min(n, all.length) && cursorOn) s += block(0.03 * size, -0.58 * size) }
        return s
      }).join('<br>')
      const tab = o.label ? `<div style="align-self:flex-start;font:700 ${0.5 * size}px 'Space Mono';letter-spacing:${0.08 * size}px;color:#fff;background:${accent};padding:${0.14 * size}px ${0.34 * size}px;border-radius:${0.14 * size}px ${0.14 * size}px 0 0">${esc(o.label)}</div>` : ''
      const paper = `<div style="font:700 ${size}px 'Space Mono';line-height:1.3;white-space:pre;color:#141414;text-align:left;background:${hex(o.color, '#fffdf5')};padding:${0.45 * size}px ${0.6 * size}px;border-radius:${o.label ? `0 ${0.14 * size}px ${0.14 * size}px ${0.14 * size}px` : `${0.14 * size}px`};box-shadow:0 16px 36px rgba(0,0,0,.4)">${n === 0 && cursorOn ? block(0, -0.55 * size) : ''}${typed}</div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -2, 0.9 + 0.1 * pop, `<div style="display:flex;flex-direction:column">${tab}${paper}</div>`, `opacity:${Math.min(1, 2 * pop) * fadeOut(f, dur)}`)
    },
    tape(o, f, dur) {
      const text = o.text.toUpperCase().replace(/\n/g, ' ')
      const size = o.size ? W * o.size : Math.min(0.08 * W, 0.78 * W / (Math.max(4, text.length) * 0.62 * 1.12))
      const slide = spring(f, 18, 150)
      const letters = [...text].map((ch, i) => { const a = f - 5 - 1.1 * i; return `<span style="display:inline-block;opacity:${a < 0 ? 0 : 1};transform:scale(${interp(a, [0, 3], [1.35, 1])})">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>` }).join('')
      const strip = `<div style="filter:drop-shadow(0 12px 18px rgba(0,0,0,.45))"><div style="font:700 ${size}px 'Space Mono';letter-spacing:${0.12 * size}px;white-space:pre;color:${hex(o.accent, '#fff')};background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,0) 40%,rgba(0,0,0,.18)),${hex(o.color, '#141414')};padding:${0.32 * size}px ${0.7 * size}px;clip-path:polygon(0 12%,1.6% 0,98.4% 0,100% 12%,100% 88%,98.4% 100%,1.6% 100%,0 88%);text-shadow:0 ${-0.03 * size}px 0 rgba(0,0,0,.6),0 ${0.03 * size}px 0 rgba(255,255,255,.3)">${letters}</div></div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -3, 1, strip, `margin-left:${-(1 - slide) * W}px;opacity:${fadeOut(f, dur)}`)
    },
    sticker(o, f, dur) {
      const size = o.size ? W * o.size : Math.min(0.16 * W, 0.76 * W / (longest(o.text) * 0.84))
      const p = spring(f, 9, 170, 0.7), e = fadeOut(f, dur, 6)
      const rot = (o.rotate ?? -7) - (1 - p) * 25 + Math.sin(0.13 * f) * 1.2
      const inner = `<div style="font-family:Shrikhand;font-size:${size}px;line-height:1.08;white-space:nowrap;color:${hex(o.color, '#ff4f8b')};-webkit-text-stroke:${0.2 * size}px ${hex(o.accent, '#fff')};paint-order:stroke fill;filter:drop-shadow(0 0 1.5px rgba(0,0,0,.6)) drop-shadow(0 14px 18px rgba(0,0,0,.35))">${esc(o.text).replace(/\n/g, '<br>')}</div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, rot, p * (0.85 + 0.15 * e), inner, `opacity:${e}`)
    },
    reveal(o, f, dur) {
      const size = o.size ? W * o.size : Math.min(0.22 * W, 0.86 * W / (longest(o.text) * 0.42))
      let j = 0
      const words = lines(o.text.toUpperCase()).map((l) => `<div style="display:flex;gap:${0.2 * size}px;justify-content:center">${l.split(' ').filter(Boolean).map((w) => {
        const p = spring(f - 1 - 3 * j, 200, 110)
        const q = interp(f, [Math.min(dur - 7, dur - 11 + j), Math.min(dur, dur - 5 + j)], [0, 1], E.cubic)
        j++
        return `<span style="display:inline-block;overflow:hidden;line-height:.94;padding:.06em .03em 0"><span style="display:inline-block;transform:translateY(${(1 - p) * 110 - q * 110}%)">${esc(w)}</span></span>`
      }).join('')}</div>`).join('')
      const rule = spring(f - 3 - 3 * j, 200, 120) * (1 - interp(f, [dur - 10, dur - 4], [0, 1]))
      const inner = `<div style="font-family:'Bebas Neue';font-size:${size}px;color:${hex(o.color, '#fff')};-webkit-text-stroke:${0.02 * size}px rgba(0,0,0,.65);text-shadow:0 ${0.03 * size}px ${0.06 * size}px rgba(0,0,0,.6)">${words}</div>
        <div style="width:${0.46 * W}px;height:${Math.max(6, 0.07 * size)}px;margin-top:${0.08 * size}px;border-radius:999px;background:${hex(o.accent, '#ff2e63')};box-shadow:0 4px 12px rgba(0,0,0,.4);transform:scaleX(${rule})"></div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? 0, 1, inner)
    },
    // ── EDITING WITH INTENT, step 2 (docs/video-specs/intent-editing-prompt.md; look-kit-prompt.txt 4.2.8, 4.2.10,
    // 4.2.13, 4.2.16, 4.3.5, 4.3.6). The stamp and the counter use faces the video server already has (Anton,
    // DM Sans) where the kit names Black Ops One and Space Grotesk; the bubble has no avatar (intent spec 4.5:
    // "no username, no avatar and no like count, so it never passes as a real viewer's comment").
    /** A word crossed out by a red marker line, then the fix (sub) under it; the cross waits `turn` seconds (4.2.8). */
    strike(o, f, dur) {
      const A = String(o.text).toUpperCase().replace(/\n/g, ' '), B = String(o.sub || '').replace(/\n/g, ' ')
      const sa = Math.min(0.15 * W, 0.8 * W / (Math.max(3, A.length) * 0.76)), sb = Math.min(0.17 * W, 0.8 * W / (Math.max(3, B.length) * 0.74))
      const T = Math.round((Number.isFinite(Number(o.turn)) ? Number(o.turn) : 7 / FPS) * FPS)
      const popA = spring(f, 12, 170), q = interp(f, [T, T + 6], [0, 1], E.out(E.quad)), sub = spring(f - T - 7, 10, 190, 0.7)
      const line = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;left:-6%;top:0;width:112%;height:100%;overflow:visible;clip-path:inset(-20% ${100 - 100 * q}% -20% -2%)"><path d="M1 62 L99 40" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="${0.2 * sa}" vector-effect="non-scaling-stroke" stroke-linecap="round"/><path d="M1 62 L99 40" fill="none" stroke="#ff2d2d" stroke-width="${0.13 * sa}" vector-effect="non-scaling-stroke" stroke-linecap="round"/></svg>`
      const word = `<div style="position:relative;font:800 ${sa}px Montserrat;line-height:1.05;white-space:nowrap;color:#fff;-webkit-text-stroke:${0.13 * sa}px #000;paint-order:stroke fill;text-shadow:0 ${0.05 * sa}px ${0.18 * sa}px rgba(0,0,0,.5);transform:scale(${0.7 + 0.3 * popA});opacity:${Math.min(1, 2 * popA) * (1 - 0.3 * q)}">${esc(A)}${line}</div>`
      const fix = B ? `<div style="font-family:'Permanent Marker';font-size:${sb}px;line-height:1.05;white-space:nowrap;color:${hex(o.color, '#ffe14a')};transform:rotate(-7deg) scale(${sub});margin-top:${-0.04 * sa}px;text-shadow:0 ${0.05 * sb}px 0 rgba(0,0,0,.6),0 ${0.05 * sb}px ${0.18 * sb}px rgba(0,0,0,.5)">${esc(B)}</div>` : ''
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -3, 1, word + fix, `opacity:${fadeOut(f, dur)}`)
    },
    /** Digits rolling up like an odometer, the unit (sub) under them (4.2.16). */
    counter(o, f, dur) {
      const size = o.size ? W * o.size : 0.2 * W, ch = 1.1 * size
      const text = String(o.text).replace(/\n/g, ' ')
      let jj = 0
      const cells = [...text].map((c) => {
        if (!/[0-9]/.test(c)) return `<span style="display:inline-block;height:${ch}px;line-height:${ch}px">${esc(c)}</span>`
        const d = Number(c), target = (1 + jj) * 10 + d
        const p = interp(f, [2, 18 + 5 * jj], [0, 1], E.out(E.cubic))
        jj++
        // Settled: only the digit itself, so a landed counter is drawn once.
        if (p >= 1) return `<span style="display:inline-block;height:${ch}px;line-height:${ch}px">${d}</span>`
        let col = ''
        for (let k = 0; k <= target; k++) col += `<div style="height:${ch}px;line-height:${ch}px">${k % 10}</div>`
        return `<span style="display:inline-block;height:${ch}px;overflow:hidden;vertical-align:top"><span style="display:block;transform:translateY(${-p * target * ch}px)">${col}</span></span>`
      }).join('')
      const pop = spring(f, 14, 160)
      const sub = o.sub ? `<div style="font:800 ${0.22 * size}px 'DM Sans';letter-spacing:${0.04 * size}px;color:${hex(o.color, '#ffd400')};margin-top:${-0.04 * size}px;text-transform:uppercase;white-space:nowrap">${esc(o.sub)}</div>` : ''
      const box = `<div style="display:flex;flex-direction:column;align-items:center;background:rgba(12,12,14,.86);border-radius:${0.3 * size}px;padding:${0.06 * size}px ${0.35 * size}px ${0.16 * size}px;box-shadow:0 16px 36px rgba(0,0,0,.45)"><div style="font:800 ${size}px 'DM Sans';color:#fff;font-variant-numeric:tabular-nums;white-space:nowrap;height:${ch}px">${cells}</div>${sub}</div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -2, 0.8 + 0.2 * pop, box, `opacity:${Math.min(1, 2 * pop) * fadeOut(f, dur)}`)
    },
    /** The question the speaker voices, on a white card with a tail (4.2.10, without an avatar). */
    bubble(o, f, dur) {
      const size = o.size ? W * o.size : 0.058 * W
      const p = spring(f, 13, 170, 0.8)
      const card = `<div style="position:relative;width:${0.8 * W}px;box-sizing:border-box;background:#fff;border-radius:${0.045 * W}px;padding:${0.035 * W}px ${0.045 * W}px ${0.04 * W}px;box-shadow:0 18px 40px rgba(0,0,0,.4);text-align:left">
        <div style="font:700 ${0.034 * W}px 'DM Sans';color:#8a8f98;margin-bottom:${0.018 * W}px">${esc(o.label || 'The question')}</div>
        <div style="font:800 ${size}px 'DM Sans';line-height:1.2;color:#111">${esc(String(o.text).replace(/\n/g, ' '))}</div>
        <div style="position:absolute;left:${0.08 * W}px;bottom:${-0.028 * W}px;width:${0.065 * W}px;height:${0.065 * W}px;background:#fff;border-radius:${0.008 * W}px;transform:rotate(45deg)"></div></div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -2, 0.6 + 0.4 * p, card, `opacity:${Math.min(1, 1.6 * p) * fadeOut(f, dur)}`)
    },
    /** A passport stamp that thuds down, rough edged with missing ink (4.2.13); sub is its date line. */
    ink(o, f, dur) {
      const text = String(o.text).toUpperCase().replace(/\n/g, ' '), sub = o.sub ? String(o.sub).toUpperCase() : ''
      const W0 = 600, H0 = sub ? 300 : 240, w = W * (o.size ?? 0.62), c = hex(o.color, '#e0262f')
      const fs = Math.min(sub ? 140 : 150, 500 / (Math.max(3, text.length) * 0.5))
      const k = f < 4 ? interp(f, [0, 4], [1.8, 0.95], E.quad) : 1 - 0.05 * Math.exp(-(f - 4) / 2)
      const id = `ink${rnd(text) * 100000 | 0}`
      const svg = `<svg viewBox="0 0 ${W0} ${H0}" width="${w}" height="${w * H0 / W0}" style="overflow:visible;filter:drop-shadow(0 0 10px rgba(255,255,255,.35))"><defs><filter id="${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" result="n1"/><feDisplacementMap in="SourceGraphic" in2="n1" scale="7" xChannelSelector="R" yChannelSelector="G" result="d"/><feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="3" result="n2"/><feColorMatrix in="n2" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  7 0 0 0 -2.05" result="m"/><feComposite in="d" in2="m" operator="in"/></filter></defs>
        <g filter="url(#${id})" fill="none" stroke="${c}"><rect x="12" y="12" width="${W0 - 24}" height="${H0 - 24}" rx="28" stroke-width="14"/><rect x="34" y="34" width="${W0 - 68}" height="${H0 - 68}" rx="14" stroke-width="5"/>
        <text x="${W0 / 2}" y="${(sub ? 0.44 : 0.52) * H0}" fill="${c}" stroke="none" text-anchor="middle" dominant-baseline="middle" style="font-family:Anton;font-size:${fs}px;letter-spacing:${0.04 * fs}px">${esc(text)}</text>${sub ? `<text x="${W0 / 2}" y="${0.76 * H0}" fill="${c}" stroke="none" text-anchor="middle" dominant-baseline="middle" style="font:700 46px 'Space Mono';letter-spacing:5px">${esc(sub)}</text>` : ''}</g></svg>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? -12, k, svg, `opacity:${interp(f, [0, 3], [0, 0.94]) * fadeOut(f, dur)}`)
    },
    /** A name and a line about it, wiping in from the left beside a colour bar (4.3.5). x, y are its top-left corner. */
    lower(o, f, dur) {
      // Sized to fit from its left edge to 0.05 of the frame from the right, so a long product name never runs off it.
      const room = W * (0.95 - (o.x ?? 0.07)) - 0.05 * W
      const ns = Math.min(0.075 * W, room / (Math.max(4, String(o.text).length) * 0.66)), ss = Math.min(0.042 * W, room / (Math.max(4, String(o.sub || '').length) * 0.55))
      const bar = spring(f, 16, 160), e = interp(f, [dur - 9, dur - 1], [1, 0])
      const p1 = interp(f, [2, 10], [0, 1], E.out(E.cubic)), p2 = interp(f, [7, 15], [0, 1], E.out(E.cubic))
      const name = `<div style="background:rgba(14,14,16,.88);padding:${0.1 * ns}px ${0.3 * ns}px;font:800 ${ns}px Montserrat;color:#fff;text-transform:uppercase;line-height:1.08;white-space:nowrap;clip-path:inset(0 ${100 - 100 * Math.min(p1, e)}% 0 0)">${esc(String(o.text).replace(/\n/g, ' '))}</div>`
      const sub = o.sub ? `<div style="align-self:flex-start;background:#fff;padding:${0.2 * ss}px ${0.45 * ss}px;font:700 ${ss}px 'DM Sans';color:#141414;white-space:nowrap;clip-path:inset(0 ${100 - 100 * Math.min(p2, e)}% 0 0)">${esc(o.sub)}</div>` : ''
      return `<div style="position:absolute;left:${W * (o.x ?? 0.07)}px;top:${H * (o.y ?? 0.6)}px;display:flex;flex-direction:row;gap:${0.018 * W}px"><div style="width:${0.014 * W}px;border-radius:999px;background:${hex(o.color, '#ffd400')};transform-origin:top;transform:scaleY(${bar * e})"></div><div style="display:flex;flex-direction:column;gap:${0.01 * W}px">${name}${sub}</div></div>`
    },
    /** A boarding pass that slides up for a place (4.2.12): coloured header, the place big, its fields from sub
     *  ("FROM:HOME · TO:THE SLOPES"), a barcode stub. DM Sans where the kit names Space Grotesk (on the server). */
    pass(o, f, dur) {
      const w = 0.86 * W, h = 0.44 * w, mainW = 0.73 * w
      const lines = String(o.text).toUpperCase().split('\n').slice(0, 2)
      const longest = Math.max(3, ...lines.map((l) => l.length))
      const bs = Math.min((0.42 * h) / lines.length, (0.86 * mainW) / (longest * 0.7))
      const fields = String(o.sub || '').split('\u00b7').map((x) => x.trim()).filter(Boolean).slice(0, 3).map((x) => { const i = x.indexOf(':'); return i > 0 ? [x.slice(0, i).trim(), x.slice(i + 1).trim()] : ['', x] })
      const c = hex(o.color, '#1d6fff')
      const bars = Array.from({ length: 26 }, (_, i) => `<div style="width:${0.003 * w * (1 + Math.floor(rnd(`bar${i}`) * 3.5))}px;height:${0.56 * h}px;background:#141414"></div>`).join(`<div style="width:${0.004 * w}px"></div>`)
      const plane = `<svg viewBox="0 0 24 24" width="${0.12 * h}" height="${0.12 * h}" style="transform:rotate(90deg)"><path fill="#fff" d="M21 16v-2l-8-5V3.5A1.5 1.5 0 0 0 11.5 2 1.5 1.5 0 0 0 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>`
      const card = `<div style="width:${w}px;height:${h}px;border-radius:${0.035 * w}px;overflow:hidden;background:#fbfbf8;display:flex;font-family:'DM Sans';font-weight:700">
        <div style="width:${mainW}px;display:flex;flex-direction:column">
          <div style="height:${0.2 * h}px;background:${c};padding:0 ${0.04 * w}px;display:flex;align-items:center;justify-content:space-between;color:#fff;font-size:${0.085 * h}px;letter-spacing:${0.025 * h}px">${esc(o.label || 'BOARDING PASS')}${plane}</div>
          <div style="flex:1;padding:${0.06 * h}px ${0.04 * w}px ${0.07 * h}px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;text-align:left">
            <div>${lines.map((l) => `<div style="font-size:${bs}px;line-height:1;color:#101418;white-space:nowrap;font-weight:800">${esc(l)}</div>`).join('')}</div>
            <div style="display:flex;gap:${0.05 * w}px">${fields.map(([k, v]) => `<div>${k ? `<div style="font-size:${0.058 * h}px;color:#8a929c;letter-spacing:1px">${esc(k.toUpperCase())}</div>` : ''}<div style="font-size:${0.092 * h}px;color:#101418;white-space:nowrap">${esc(v.toUpperCase())}</div></div>`).join('')}</div>
          </div></div>
        <div style="flex:1;border-left:${Math.max(3, 0.006 * w)}px dashed #c3c9d1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${0.05 * h}px"><div style="display:flex">${bars}</div><div style="font-size:${0.07 * h}px;letter-spacing:2px;color:#141414">${esc(o.accent && !/^#/.test(o.accent) ? o.accent : 'ZONE 1')}</div></div></div>`
      const p = spring(f, 15, 120)
      return `<div style="position:absolute;left:${W * (o.x ?? 0.5)}px;top:${H * (o.y ?? 0.3)}px;transform:translate(-50%,-50%) translateY(${(1 - p) * 0.4 * H}px) rotate(${(o.rotate ?? -4) + (1 - p) * 14}deg);filter:drop-shadow(0 22px 40px rgba(0,0,0,.45));opacity:${Math.min(1, 2 * p) * fadeOut(f, dur)}">${card}</div>`
    },
    /** A kraft gift tag on a twine loop that swings in from above (4.2.19): who it is for, sub under it. x, y are the tag's centre; its twine runs 0.12 of the frame above it. */
    gifttag(o, f, dur) {
      const tw = W * (o.size ?? 0.62)
      const lines = String(o.text).split('\n').slice(0, 2)
      const longest = Math.max(3, ...lines.map((l) => l.length))
      const th = tw * (0.42 + 0.16 * Math.max(0, lines.length - 1)) + (o.sub ? 0.1 * tw : 0)
      const ws = Math.min(0.2 * tw, (0.74 * tw) / (longest * 0.55))
      const hole = 0.06 * tw
      const tag = hex(o.color, '#d9b07c'), twine = hex(o.accent, '#d6202f')
      const lum = (() => { const n = parseInt(tag.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 })()
      const ink = lum < 0.5 ? '#fff8ec' : '#3a2414'
      const drop = spring(f, 12, 110)
      const cx = W * (o.x ?? 0.5), cy = H * (o.y ?? 0.3)
      const pin = cy - th / 2 - 0.12 * H - (1 - drop) * 0.25 * H
      const ang = (o.rotate ?? -4) + 16 * Math.exp(-f / 14) * Math.cos(f / 4.2) + 1.5 * Math.sin(f / 22)
      const L = 0.12 * H + 1.4 * hole
      const line = (dx) => `<line x1="${tw / 2}" y1="0" x2="${tw / 2 + dx}" y2="${L}" stroke="${twine}" stroke-width="${0.006 * W}" stroke-dasharray="${0.012 * W} ${0.008 * W}" stroke-linecap="round"/><line x1="${tw / 2}" y1="0" x2="${tw / 2 + dx}" y2="${L}" stroke="#fff" stroke-width="${0.006 * W}" stroke-dasharray="${0.008 * W} ${0.012 * W}" stroke-dashoffset="${-0.012 * W}" stroke-linecap="round"/>`
      const body = `<div style="position:absolute;top:${0.12 * H}px;left:0;width:${tw}px;height:${th}px;box-sizing:border-box;padding-top:${1.6 * hole}px;background:linear-gradient(160deg,${tag},${tag} 60%,rgba(0,0,0,.08));clip-path:polygon(${0.16 * tw}px 0,${tw - 0.16 * tw}px 0,100% ${0.12 * tw}px,100% 100%,0 100%,0 ${0.12 * tw}px);display:flex;flex-direction:column;align-items:center;justify-content:center">
        <div style="position:absolute;top:${0.5 * hole}px;left:${tw / 2 - hole / 2}px;width:${hole}px;height:${hole}px;border-radius:50%;background:#2a1a10;box-shadow:0 0 0 ${0.28 * hole}px ${twine}"></div>
        ${o.sub ? `<div style="margin-bottom:${0.01 * tw}px;font:800 ${0.058 * tw}px 'DM Sans';letter-spacing:${0.012 * tw}px;text-transform:uppercase;color:${twine}">${esc(o.sub)}</div>` : ''}
        ${lines.map((l) => `<div style="font-family:'Shrikhand';font-size:${ws}px;line-height:1.02;white-space:nowrap;color:${ink}">${esc(l)}</div>`).join('')}</div>`
      return `<div style="position:absolute;left:${cx - tw / 2}px;top:${pin}px;width:${tw}px;height:${0.12 * H + th}px;transform-origin:${tw / 2}px 0;transform:rotate(${ang}deg);opacity:${fadeOut(f, dur)}"><svg width="${tw}" height="${L}" style="position:absolute;left:0;top:0;overflow:visible">${line(-0.05 * tw)}${line(0.05 * tw)}</svg>${body}</div>`
    },
    /** A small burst of paper bits that falls away on a real payoff (4.3.4). x, y are where it bursts from; the text is not drawn. */
    confetti(o, f, dur) {
      const t = f / FPS, g = 1.9 * W
      const x0 = W * (o.x ?? 0.5), y0 = H * (o.y ?? 0.45)
      const cols = String(o.color && /,/.test(o.color) ? o.color : '#ffd400,#ff3b77,#3bc9ff,#38d96b,#ffffff').split(',').map((x) => x.trim()).filter((x) => /^#[0-9a-f]{6}$/i.test(x))
      let bits = ''
      for (let i = 0; i < 30; i++) {
        const a = -Math.PI / 2 + (rnd(`ca${i}`) - 0.5) * 1.15 * Math.PI, sp = W * (0.55 + 0.75 * rnd(`cs${i}`))
        const x = x0 + Math.cos(a) * sp * t, y = y0 + Math.sin(a) * sp * t + 0.5 * g * t * t
        const r = rnd(`cr${i}`) * 360 + t * (220 + 420 * rnd(`cv${i}`)) * (i % 2 ? 1 : -1)
        const dot = i % 3 === 0, w = dot ? 0.018 * W : 0.016 * W, h = dot ? 0.018 * W : 0.0304 * W
        bits += `<div style="position:absolute;left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;border-radius:${dot ? '50%' : '2px'};background:${cols[i % cols.length]};box-shadow:0 2px 4px rgba(0,0,0,.25);transform:rotate(${r}deg) scaleY(${dot ? 1 : Math.cos(9 * t + i)})"></div>`
      }
      return `<div style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;opacity:${1 - interp(f, [0.6 * dur, dur], [0, 1])}">${bits}</div>`
    },
    /** A tilted colour strip sliding across with a chapter name, its sub after a dot (4.3.6). y is its top edge. */
    chapter(o, f, dur) {
      const h = 0.13 * W
      const p = spring(f, 18, 140), q = interp(f, [dur - 8, dur], [0, 1], E.cubic)
      const txt = `font:800 ${0.5 * h}px Montserrat;color:#141414;text-transform:uppercase;white-space:nowrap`
      const sub = o.sub ? `<span style="width:${0.12 * h}px;height:${0.12 * h}px;border-radius:50%;background:#141414;display:inline-block"></span><span style="${txt}">${esc(o.sub)}</span>` : ''
      return `<div style="position:absolute;left:${-0.05 * W}px;width:${1.1 * W}px;top:${H * (o.y ?? 0.22)}px;height:${h}px;background:${hex(o.color, '#ffd400')};box-shadow:0 14px 30px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;gap:${0.03 * W}px;transform:translateX(${(1 - p) * W - q * 1.1 * W}px) rotate(${o.rotate ?? -3}deg)"><span style="${txt}">${esc(String(o.text).replace(/\n/g, ' '))}</span>${sub}</div>`
    },
    // ── OVERLAYS FOR THE VIDEO BUILDER (Seb, 2026-12-08: "overlays like pointing arrows, flashing text for CTA";
    // his picks: an arrow at the product, flashing CTA text, a CTA mid-video, reaction stickers). The hand-drawn
    // circle stays banned (2026-12-01): the arrow points, it never rings anything.
    /** A thick arrow from its label (x, y) to the product (tx, ty), drawing in, then nudging toward it. */
    arrow(o, f, dur) {
      const lx = W * (o.x ?? 0.25), ly = H * (o.y ?? 0.62), tx = W * (o.tx ?? 0.5), ty = H * (o.ty ?? 0.45)
      const dx = tx - lx, dy = ty - ly, len = Math.max(1, Math.hypot(dx, dy)), ux = dx / len, uy = dy / len
      // The label's size: as the director measured it (lib/intent-director arrowAim), else its own from its words.
      const size = o.size ? W * o.size : Math.min(0.056 * W, (0.42 * W) / (Math.max(4, String(o.text).length) * 0.66))
      const c = hex(o.color, '#ffd400'), ink = inkOn(c)
      // From just past the label to just short of the product, bent a little to one side.
      const sx = lx + ux * 0.09 * W, sy = ly + uy * 0.06 * W, ex = tx - ux * 0.015 * W, ey = ty - uy * 0.015 * W
      const bend = (o.bend ?? (ux >= 0 ? -1 : 1)) * 0.16 * Math.hypot(ex - sx, ey - sy)
      const cx = (sx + ex) / 2 - uy * bend, cy = (sy + ey) / 2 + ux * bend
      const p = interp(f, [2, 11], [0, 1], E.out(E.cubic)), head = spring(f - 9, 11, 220, 0.6), pop = spring(f, 12, 170)
      // The nudge toward the product, once the arrow is drawn: 1.4 times a second.
      const nudge = f > 12 ? Math.max(0, Math.sin(((f - 12) / FPS) * 2 * Math.PI * 1.4)) * 0.018 * W : 0
      const hx = ex - cx, hy = ey - cy, hl = Math.max(1, Math.hypot(hx, hy)), ang = (Math.atan2(hy / hl, hx / hl) * 180) / Math.PI
      const sw = 0.026 * W, hs = 0.075 * W
      const path = `M${sx} ${sy} Q${cx} ${cy} ${ex - (hx / hl) * hs * 0.6} ${ey - (hy / hl) * hs * 0.6}`
      const tip = `<g transform="translate(${ex} ${ey}) rotate(${ang}) scale(${head})"><path d="M0 0 L${-hs} ${-0.62 * hs} L${-0.78 * hs} 0 L${-hs} ${0.62 * hs} Z" fill="${c}" stroke="#141414" stroke-width="${0.012 * W}" stroke-linejoin="round"/></g>`
      const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0;overflow:visible;transform:translate(${ux * nudge}px,${uy * nudge}px);filter:drop-shadow(0 8px 14px rgba(0,0,0,.45))"><path d="${path}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${1 - p}" fill="none" stroke="#141414" stroke-width="${sw + 0.016 * W}" stroke-linecap="round"/><path d="${path}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${1 - p}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round"/>${tip}</svg>`
      const label = `<div style="font:800 ${size}px Montserrat;letter-spacing:1px;white-space:nowrap;background:${c};color:${ink};padding:${0.26 * size}px ${0.6 * size}px;border-radius:${size}px;border:${0.08 * size}px solid #141414;box-shadow:0 10px 24px rgba(0,0,0,.4)">${esc(String(o.text).toUpperCase().replace(/\n/g, ' '))}</div>`
      return `<div style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;opacity:${fadeOut(f, dur, 6)}">${svg}${at(o.x ?? 0.25, o.y ?? 0.62, o.rotate ?? -4, 0.7 + 0.3 * pop, label, `opacity:${Math.min(1, 2 * pop)}`)}</div>`
    },
    /** A reaction sticker (fire, heart, wow, omg) that slaps on with a white die-cut edge and wobbles; text is its kind. */
    react(o, f, dur) {
      const kind = REACT_KINDS.includes(String(o.text).toLowerCase()) ? String(o.text).toLowerCase() : 'fire'
      const s = W * (o.size ?? 0.2), p = spring(f, 9, 180, 0.7), e = fadeOut(f, dur, 6)
      const rot = (o.rotate ?? 8) + Math.sin(f * 0.22) * 5 * Math.exp(-f / 40)
      const lift = -Math.min(1, f / (2 * FPS)) * 0.012 * H
      const spark = interp(f, [2, 6, 12], [0, 1, 0])
      const rays = [0, 1, 2, 3].map((i) => { const a = (-150 + i * 40) * Math.PI / 180; return `<line x1="${50 + 58 * Math.cos(a)}" y1="${50 + 58 * Math.sin(a)}" x2="${50 + (66 + 10 * spark) * Math.cos(a)}" y2="${50 + (66 + 10 * spark) * Math.sin(a)}" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity="${spark}"/>` }).join('')
      const svg = `<svg viewBox="0 0 100 100" width="${s}" height="${s}" style="overflow:visible;filter:drop-shadow(0 10px 16px rgba(0,0,0,.4))">${rays}${REACT_ART[kind]}</svg>`
      return at(o.x ?? 0.8, o.y ?? 0.3, rot, p * (0.85 + 0.15 * e), svg, `margin-top:${lift}px;opacity:${Math.min(1, 2 * p) * e}`)
    },
  }
  /** The reaction stickers, drawn as shapes (the video server has no emoji font): a white die-cut edge, a dark line, the fill. */
  const REACT_KINDS = ['fire', 'heart', 'wow', 'omg']
  const cut = (d, fill, extra = '') => `<path d="${d}" fill="#fff" stroke="#fff" stroke-width="14" stroke-linejoin="round"/><path d="${d}" fill="${fill}" stroke="#141414" stroke-width="4" stroke-linejoin="round"/>${extra}`
  const BURST = Array.from({ length: 24 }, (_, i) => { const a = (i * 15 - 90) * Math.PI / 180, r = i % 2 ? 36 : 48; return `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)}` }).join(' ') + ' Z'
  const REACT_ART = {
    fire: cut('M50 4 C58 24 82 34 82 60 C82 82 67 96 50 96 C33 96 18 82 18 62 C18 47 27 38 34 30 C36 43 42 50 48 52 C43 37 43 19 50 4 Z', '#ff4d1f', '<path d="M50 48 C57 59 67 66 65 79 C63 89 57 93 50 93 C42 93 35 87 35 78 C35 67 46 62 50 48 Z" fill="#ffd400"/>'),
    heart: cut('M50 90 C20 68 6 51 6 32 C6 17 18 7 32 7 C40 7 46 11 50 18 C54 11 60 7 68 7 C82 7 94 17 94 32 C94 51 80 68 50 90 Z', '#ff2e63', '<ellipse cx="30" cy="27" rx="9" ry="6" fill="#fff" opacity=".7" transform="rotate(-35 30 27)"/>'),
    wow: cut(BURST, '#ffd400', '<text x="50" y="52" text-anchor="middle" dominant-baseline="middle" style="font-family:Anton;font-size:27px" fill="#141414">WOW!</text>'),
    omg: cut('M14 22 C14 14 20 8 28 8 L72 8 C80 8 86 14 86 22 L86 58 C86 66 80 72 72 72 L44 72 L24 92 L28 72 L28 72 C20 72 14 66 14 58 Z', '#7c4dff', '<text x="50" y="41" text-anchor="middle" dominant-baseline="middle" style="font-family:Anton;font-size:30px" fill="#fff">OMG</text>'),
  }

  // ── EVENT PACKS (Seb, 2026-12-09: "build a holiday pack the best way you know how. Then ... a sales pack ...
  // Then ... Valentine's Day ... And then ... the biggest events of the year"). A pack is data (lib/event-packs):
  // which of these pieces, in what colours, in which windows of the video. The pieces: what falls or floats
  // (snow, hearts, petals, leaves, shamrocks, stars, confetti, bats, blossom, bubbles), a garland along the top
  // (string lights, bunting, hearts, lanterns), an edge (candy stripes, a glow, a gift ribbon, a coupon's
  // dashes, a notebook's rings, cobwebs, flowers or hearts, frost), sparkle around the product, fireworks.
  // For a sale, five titles below (badge, sash, ticket, ends, pricetag): their words only ever come from the
  // brand's offer or what is said in the video (lib/event-packs saleFacts). MVP never makes a number up.
  // THEY LOOP: what moves for a long time (falling snow, twinkling bulbs) repeats exactly every LOOP_S seconds,
  // worked out from the frame number, so the video server draws each of those pictures once and reuses it.
  const LOOP_S = 6, LOOPF = LOOP_S * FPS
  const TAU = Math.PI * 2
  const loopU = (F) => (((F % LOOPF) + LOOPF) % LOOPF) / LOOPF
  /** A pack's colours: #rrggbb only, else the piece's own. */
  const cols = (v, d) => { const list = (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter((x) => /^#[0-9a-f]{6}$/i.test(x)); return list.length ? list : d }
  /** How strongly a window shows at t: in over 0.4 s, out over 0.4 s. */
  const windowOp = (t, from, to, edge = 0.4) => Math.max(0, Math.min(1, (t - from) / edge, (to - t) / edge))
  const STAR5 = (() => { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 20 : 48; d += `${i ? 'L' : 'M'}${(50 + r * Math.cos(a)).toFixed(1)} ${(50 + r * Math.sin(a)).toFixed(1)} ` } return d + 'Z' })()
  const TWINKLE = 'M50 0 C54 38 62 46 100 50 C62 54 54 62 50 100 C46 62 38 54 0 50 C38 46 46 38 50 0 Z'
  const HEART = 'M50 88 C22 66 4 48 13 27 C21 9 42 9 50 27 C58 9 79 9 87 27 C96 48 78 66 50 88 Z'
  const LEAF = 'M50 4 L58 24 L72 15 L68 36 L91 31 L78 48 L95 58 L70 62 L75 80 L56 69 L53 96 L47 96 L44 69 L25 80 L30 62 L5 58 L22 48 L9 31 L32 36 L28 15 L42 24 Z'
  const PETAL = 'M50 4 C80 26 80 68 50 96 C20 68 20 26 50 4 Z'
  const BAT = 'M50 42 C47 36 45 35 43 38 C37 30 24 27 6 34 C15 38 19 45 19 52 C25 48 31 48 35 52 C39 47 44 47 50 56 C56 47 61 47 65 52 C69 48 75 48 81 52 C81 45 85 38 94 34 C76 27 63 30 57 38 C55 35 53 36 50 42 Z'
  const box100 = (inner) => `<svg viewBox="0 0 100 100" width="100%" height="100%" style="overflow:visible;display:block">${inner}</svg>`
  const FLAKE_ARM = 'M50 6 V94 M50 22 L40 12 M50 22 L60 12 M50 78 L40 88 M50 78 L60 88'
  /** What falls or floats, each in a 100 box in colour c (i: which one, for a little variety). */
  const SHAPE = {
    snow: (c, i) => (i % 3
      ? '<div style="width:100%;height:100%;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.96) 0 34%,rgba(255,255,255,.5) 52%,rgba(255,255,255,0) 70%)"></div>'
      : box100(`<g stroke-linecap="round" fill="none">${[0, 60, 120].map((a) => `<g transform="rotate(${a} 50 50)"><path d="${FLAKE_ARM}" stroke="rgba(0,0,0,.18)" stroke-width="11"/><path d="${FLAKE_ARM}" stroke="#fff" stroke-width="6"/></g>`).join('')}</g>`)),
    heart: (c) => box100(`<path d="${HEART}" fill="${c}" stroke="#fff" stroke-width="5" stroke-linejoin="round"/><path d="M28 30 C31 22 38 20 42 24" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="5" stroke-linecap="round"/>`),
    petal: (c) => box100(`<path d="${PETAL}" fill="${c}" opacity=".94"/><path d="M50 12 C56 40 56 64 50 88" fill="none" stroke="rgba(255,255,255,.45)" stroke-width="4"/>`),
    leaf: (c) => box100(`<path d="${LEAF}" fill="${c}" stroke="rgba(0,0,0,.22)" stroke-width="3" stroke-linejoin="round"/><path d="M50 96 V30 M50 60 L30 44 M50 60 L70 44" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="3"/>`),
    shamrock: (c) => box100(`${[0, 120, 240].map((a) => `<path transform="rotate(${a} 50 50)" d="M50 50 C36 42 28 28 36 18 C42 11 50 14 50 22 C50 14 58 11 64 18 C72 28 64 42 50 50 Z" fill="${c}" stroke="#fff" stroke-width="3"/>`).join('')}<path d="M50 52 Q56 74 66 92" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/>`),
    star: (c) => box100(`<path d="${STAR5}" fill="${c}" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>`),
    twinkle: (c) => box100(`<path d="${TWINKLE}" fill="${c}"/><circle cx="50" cy="50" r="9" fill="#fff"/>`),
    confetti: (c, i) => `<div style="width:100%;height:${i % 3 ? 55 : 100}%;margin-top:${i % 3 ? 22 : 0}%;border-radius:${i % 3 ? '2px' : '50%'};background:${c}"></div>`,
    bat: (c) => box100(`<path d="${BAT}" fill="${c}" stroke="rgba(255,255,255,.35)" stroke-width="2"/>`),
    blossom: (c) => box100(`${[0, 72, 144, 216, 288].map((a) => `<ellipse transform="rotate(${a} 50 50)" cx="50" cy="28" rx="15" ry="21" fill="${c}"/>`).join('')}<circle cx="50" cy="50" r="10" fill="#f5c542"/>`),
    bubble: () => box100('<circle cx="50" cy="50" r="44" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.85)" stroke-width="4"/><path d="M28 34 C32 26 40 22 46 22" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>'),
    bolt: (c) => box100(`<path d="M58 4 L22 56 L46 56 L38 96 L78 40 L54 40 Z" fill="${c}" stroke="#141414" stroke-width="5" stroke-linejoin="round"/>`),
    paw: (c) => box100(`<ellipse cx="50" cy="66" rx="22" ry="19" fill="${c}"/><ellipse cx="24" cy="40" rx="9" ry="12" fill="${c}" transform="rotate(-20 24 40)"/><ellipse cx="41" cy="26" rx="9" ry="12" fill="${c}" transform="rotate(-6 41 26)"/><ellipse cx="59" cy="26" rx="9" ry="12" fill="${c}" transform="rotate(6 59 26)"/><ellipse cx="76" cy="40" rx="9" ry="12" fill="${c}" transform="rotate(20 76 40)"/>`),
    balloon: (c) => box100(`<path d="M50 64 Q46 80 54 92 Q60 100 52 108" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2.5"/><ellipse cx="50" cy="32" rx="25" ry="31" fill="${c}"/><path d="M46 62 L54 62 L50 67 Z" fill="${c}"/><ellipse cx="40" cy="20" rx="6" ry="10" fill="rgba(255,255,255,.45)" transform="rotate(-20 40 20)"/>`),
  }
  /** How each moves: its size, whole turns per loop, flaps per loop, how far it sways, a rock instead of a turn. */
  const FEEL = {
    snow: { size: 1, spin: 1, flutter: 0, sway: 1 },
    heart: { size: 1.25, spin: 0, flutter: 0, sway: 1.2, tilt: 14 },
    petal: { size: 1.1, spin: 1, flutter: 3, sway: 1.6 },
    leaf: { size: 1.5, spin: 1, flutter: 2, sway: 2 },
    shamrock: { size: 1.3, spin: 1, flutter: 0, sway: 1.2 },
    star: { size: 1, spin: 1, flutter: 0, sway: 0.8 },
    twinkle: { size: 1, spin: 0, flutter: 0, sway: 0.6, tilt: 20 },
    confetti: { size: 0.8, spin: 2, flutter: 6, sway: 1.4 },
    bat: { size: 2, spin: 0, flutter: 12, sway: 2.4, tilt: 10, low: 0.6 },
    blossom: { size: 1.1, spin: 1, flutter: 0, sway: 1.4 },
    bubble: { size: 1.4, spin: 0, flutter: 0, sway: 1 },
    balloon: { size: 2.2, spin: 0, flutter: 0, sway: 1.1, tilt: 8 },
    paw: { size: 1.3, spin: 0, flutter: 0, sway: 0.8, tilt: 18 },
    bolt: { size: 1.3, spin: 0, flutter: 0, sway: 0.6, tilt: 14 },
  }
  const FALL_SHAPES = Object.keys(SHAPE)
  const GARLAND_KINDS = ['bulbs', 'bunting', 'hearts', 'lanterns', 'moons', 'picado']
  const EDGE_KINDS = ['stripe', 'glow', 'ribbon', 'dash', 'notebook', 'web', 'blooms', 'frost', 'powder']
  /** What falls (or floats up, dir 'up') through a window: n of them over the whole frame, or only down its
   *  sides (area 'edges', the middle kept clear for the face and the product). The far ones small and slow,
   *  the near ones bigger and twice as fast. */
  function FALL(o, F, op) {
    const shape = SHAPE[o.shape] ? o.shape : 'snow', feel = FEEL[shape]
    const n = Math.max(3, Math.min(48, Math.round(o.n || 22)))
    const cs = cols(o.colors, ['#ffffff'])
    const u = loopU(F)
    let out = ''
    for (let i = 0; i < n; i++) {
      const r1 = rnd(`${shape}x${i}`), r2 = rnd(`${shape}y${i}`), r3 = rnd(`${shape}n${i}`), r4 = rnd(`${shape}w${i}`)
      const near = r3 > 0.72
      const s = W * feel.size * (o.size || 1) * (near ? 0.055 + 0.028 * r4 : 0.028 + 0.02 * r4)
      const x0 = o.area === 'edges' ? (r1 < 0.5 ? 0.01 + 0.42 * r1 : 0.57 + 0.42 * r1) : r1
      const span = H + 2 * s
      const along = ((r2 + (near ? 2 : 1) * u) % 1) * span - s
      const y = o.dir === 'up' ? H - along : along
      const sway = W * 0.022 * feel.sway * Math.sin(TAU * ((1 + (i % 2)) * u + r4))
      const rot = feel.spin ? r1 * 360 + 360 * feel.spin * u * (i % 2 ? 1 : -1) : (feel.tilt || 0) * Math.sin(TAU * (u + r2))
      const sy = feel.flutter ? (feel.low ?? 0.35) + (1 - (feel.low ?? 0.35)) * Math.abs(Math.cos(TAU * (feel.flutter * u + r3))) : 1
      out += `<div style="position:absolute;left:${x0 * W + sway - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;transform:rotate(${rot}deg) scaleY(${sy});opacity:${(near ? 0.98 : 0.85) * op}">${SHAPE[shape](cs[i % cs.length], i)}</div>`
    }
    // White things (snow, bubbles) get a soft shade, so they still read on a bright shot.
    const pale = cs.every((c) => /^#f[a-f0-9]f[a-f0-9]f[a-f0-9]$/i.test(c)) || shape === 'bubble'
    return out ? `<div style="position:absolute;left:0;top:0;width:${W}px;height:${H}px${pale ? ';filter:drop-shadow(0 1px 3px rgba(40,60,90,.45))' : ''}">${out}</div>` : ''
  }
  /** A garland along the top edge in two swags: 'bulbs' (string lights that twinkle), 'bunting' (triangle
   *  flags), 'hearts', 'lanterns'. It drops in from above when its window starts. */
  function GARLAND(o, F, f, op) {
    const kind = GARLAND_KINDS.includes(o.kind) ? o.kind : 'bulbs'
    const cs = cols(o.colors, kind === 'lanterns' ? ['#d7262e'] : ['#e63946', '#f5c542', '#2a9d8f', '#3a86ff'])
    const u = loopU(F)
    const dropY = f > 45 ? 0 : -(1 - spring(f, 14, 120)) * 0.12 * H
    const y0 = 0.006 * H, sag = 0.045 * H
    const wire = kind === 'bulbs' ? '#1d3b2a' : kind === 'lanterns' || kind === 'moons' ? '#c9a227' : '#f4ead5'
    const per = kind === 'lanterns' ? 4 : kind === 'bunting' || kind === 'picado' ? 8 : kind === 'moons' ? 6 : 7
    let wires = '', things = '', j = 0
    for (const [x0, x1] of [[-0.02 * W, 0.5 * W], [0.5 * W, 1.02 * W]]) {
      const cx = (x0 + x1) / 2, cy = y0 + 2 * sag
      const d = `M${x0} ${y0} Q${cx} ${cy} ${x1} ${y0}`
      wires += `<path d="${d}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="${0.009 * W}"/><path d="${d}" fill="none" stroke="${wire}" stroke-width="${0.005 * W}"/>`
      for (let k = 0; k < per; k++, j++) {
        const s = (k + 0.5) / per
        const px = (1 - s) * (1 - s) * x0 + 2 * (1 - s) * s * cx + s * s * x1
        const py = (1 - s) * (1 - s) * y0 + 2 * (1 - s) * s * cy + s * s * y0
        const c = cs[j % cs.length]
        const swing = Math.sin(TAU * (u + 0.13 * j))
        if (kind === 'bulbs') {
          const glow = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(TAU * (3 * u + 0.37 * j)))
          const bw = 0.024 * W, bh = 0.036 * W
          things += `<g transform="translate(${px} ${py}) rotate(${4 * swing})"><circle cx="0" cy="${0.8 * bh}" r="${1.5 * bh}" fill="url(#mvpgl${j % cs.length})" opacity="${glow}"/><rect x="${-0.3 * bw}" y="0" width="${0.6 * bw}" height="${0.3 * bh}" rx="2" fill="#2f3b33"/><ellipse cx="0" cy="${0.8 * bh}" rx="${bw / 2}" ry="${bh / 2}" fill="${c}" opacity="${0.75 + 0.25 * glow}"/><ellipse cx="${-0.15 * bw}" cy="${0.62 * bh}" rx="${0.12 * bw}" ry="${0.2 * bh}" fill="#fff" opacity="${0.35 + 0.5 * glow}"/></g>`
        } else if (kind === 'bunting') {
          const fw = 0.068 * W, fh = 0.078 * W
          things += `<g transform="translate(${px} ${py}) rotate(${5 * swing})"><path d="M${-fw / 2} 0 L${fw / 2} 0 L0 ${fh} Z" fill="${c}" stroke="rgba(0,0,0,.25)" stroke-width="2" stroke-linejoin="round"/><path d="M${-fw / 2 + 8} 7 L${fw / 2 - 8} 7" stroke="rgba(255,255,255,.55)" stroke-width="3" stroke-dasharray="6 5"/></g>`
        } else if (kind === 'moons') {
          // Crescent moons and stars hanging at different lengths (Ramadan and Eid).
          const r = 0.03 * W, len = (0.014 + 0.012 * (j % 3)) * H
          const shape = j % 2 ? `<path transform="translate(${-0.05 * W} ${len - 0.012 * W}) scale(${(0.1 * W) / 100})" d="${STAR5}" fill="${c}"/>` : `<path transform="translate(0 ${len + r})" d="M0 ${-r} A${r} ${r} 0 0 0 0 ${r} A${1.25 * r} ${1.25 * r} 0 0 1 0 ${-r} Z" fill="${c}"/>`
          things += `<g transform="translate(${px} ${py}) rotate(${4 * swing})"><line x1="0" y1="0" x2="0" y2="${len}" stroke="${wire}" stroke-width="2.5"/>${shape}</g>`
        } else if (kind === 'picado') {
          // Papel picado: cut paper flags with a scalloped edge and little cut outs.
          const fw = 0.1 * W, fh = 0.085 * W, sc = 6
          let edge = `M${-fw / 2} 0 H${fw / 2} V${fh * 0.82}`
          for (let q = sc; q > 0; q--) edge += ` Q${-fw / 2 + (fw * (q - 0.5)) / sc} ${fh} ${-fw / 2 + (fw * (q - 1)) / sc} ${fh * 0.82}`
          const holes = [[-0.25, 0.3], [0, 0.22], [0.25, 0.3], [-0.12, 0.55], [0.12, 0.55]].map(([hx, hy]) => { const d = 0.055 * fw, x = hx * fw, y = hy * fh; return `M${x} ${y - d} L${x + d} ${y} L${x} ${y + d} L${x - d} ${y} Z` }).join(' ')
          things += `<g transform="translate(${px} ${py}) rotate(${5 * swing})"><path d="${edge} Z ${holes}" fill="${c}" fill-rule="evenodd" stroke="rgba(0,0,0,.18)" stroke-width="1.5"/></g>`
        } else if (kind === 'hearts') {
          const hs = 0.06 * W, len = (0.012 + 0.012 * (j % 2)) * H
          things += `<g transform="translate(${px} ${py}) rotate(${7 * swing})"><line x1="0" y1="0" x2="0" y2="${len}" stroke="${wire}" stroke-width="3"/><g transform="translate(${-hs / 2} ${len - 0.12 * hs}) scale(${hs / 100})"><path d="${HEART}" fill="${c}" stroke="#fff" stroke-width="6"/></g></g>`
        } else {
          const lw = 0.075 * W, lh = 0.062 * W, len = (0.018 + 0.01 * (j % 3)) * H
          things += `<g transform="translate(${px} ${py}) rotate(${5 * swing})"><line x1="0" y1="0" x2="0" y2="${len}" stroke="${wire}" stroke-width="3"/><g transform="translate(0 ${len + lh / 2})"><ellipse rx="${lw / 2}" ry="${lh / 2}" fill="${c}"/><path d="M0 ${-lh / 2} Q${-lw / 4} 0 0 ${lh / 2} M0 ${-lh / 2} Q${lw / 4} 0 0 ${lh / 2} M0 ${-lh / 2} Q${-lw / 2.4} 0 0 ${lh / 2} M0 ${-lh / 2} Q${lw / 2.4} 0 0 ${lh / 2}" fill="none" stroke="rgba(0,0,0,.28)" stroke-width="2"/><rect x="${-lw * 0.22}" y="${-lh / 2 - 5}" width="${lw * 0.44}" height="8" rx="2" fill="#f5c542"/><rect x="${-lw * 0.22}" y="${lh / 2 - 3}" width="${lw * 0.44}" height="8" rx="2" fill="#f5c542"/><path d="M0 ${lh / 2 + 5} V${lh * 1.1}" stroke="#f5c542" stroke-width="5"/><ellipse cx="${-lw * 0.18}" cy="${-lh * 0.12}" rx="${lw * 0.07}" ry="${lh * 0.2}" fill="rgba(255,255,255,.25)"/></g></g>`
        }
      }
    }
    const defs = kind === 'bulbs' ? `<defs>${cs.map((c, k) => `<radialGradient id="mvpgl${k}"><stop offset="0" stop-color="${c}" stop-opacity=".75"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')}</defs>` : ''
    return `<svg width="${W}" height="${0.2 * H}" viewBox="0 0 ${W} ${0.2 * H}" style="position:absolute;left:0;top:0;overflow:visible;transform:translateY(${dropY}px);opacity:${op};filter:drop-shadow(0 6px 8px rgba(0,0,0,.3))">${defs}${wires}${things}</svg>`
  }
  /** An edge around the picture: 'stripe' (candy stripes), 'glow' (the pack's colour in from the sides),
   *  'ribbon' (a gift ribbon and bow, top left), 'dash' (a coupon's dashes), 'notebook' (spiral rings down the
   *  left), 'web' (cobwebs in the top corners, a spider bobbing), 'blooms' (flowers, or hearts with shape
   *  'heart', in the top corners), 'frost' (frosted corners). */
  function EDGE(o, F, f, op) {
    const kind = EDGE_KINDS.includes(o.kind) ? o.kind : 'glow'
    const cs = cols(o.colors, ['#d62839', '#ffffff', '#f5c542'])
    const u = loopU(F), pop = f > 40 ? 1 : spring(f, 12, 140)
    const box = (inner, extra = '') => `<div style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;opacity:${op};${extra}">${inner}</div>`
    const svg = (inner, extra = '') => `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0;overflow:visible;${extra}">${inner}</svg>`
    if (kind === 'glow') return box('', `box-shadow:inset 0 0 ${0.14 * W}px ${0.035 * W}px ${cs[0]}b0`)
    if (kind === 'frost') {
      const w = (p, r, a) => `radial-gradient(circle at ${p},rgba(236,246,255,${a}),rgba(236,246,255,0) ${r}%)`
      const flake = (x, y, k, rot) => `<div style="position:absolute;left:${x - k / 2}px;top:${y - k / 2}px;width:${k}px;height:${k}px;transform:rotate(${rot}deg) scale(${pop})">${SHAPE.snow('#fff', 0)}</div>`
      const flakes = [[0.07, 0.035, 0.09, 10], [0.18, 0.02, 0.05, -20], [0.04, 0.085, 0.05, 25], [0.93, 0.035, 0.09, -10], [0.82, 0.02, 0.05, 20], [0.96, 0.085, 0.05, -25]].map(([x, y, k, r]) => flake(x * W, y * H, k * W, r)).join('')
      return box(`<div style="position:absolute;inset:0;background:${w('0 0', 32, 0.85)},${w('100% 0', 32, 0.85)},${w('0 100%', 22, 0.6)},${w('100% 100%', 22, 0.6)}"></div><div style="position:absolute;inset:0;filter:drop-shadow(0 1px 3px rgba(40,60,90,.5))">${flakes}</div>`)
    }
    if (kind === 'stripe') {
      const b = 0.022 * W, g = `repeating-linear-gradient(45deg,${cs[0]} 0 ${0.6 * b}px,${cs[1] || '#fff'} ${0.6 * b}px ${1.2 * b}px)`
      const side = (s) => `<div style="position:absolute;${s};background:${g}"></div>`
      return box(side(`left:0;top:0;width:${W}px;height:${b}px`) + side(`left:0;top:${H - b}px;width:${W}px;height:${b}px`) + side(`left:0;top:0;width:${b}px;height:${H}px`) + side(`left:${W - b}px;top:0;width:${b}px;height:${H}px`) + `<div style="position:absolute;left:${b}px;top:${b}px;width:${W - 2 * b}px;height:${H - 2 * b}px;box-sizing:border-box;border:3px solid ${cs[2] || '#f5c542'};box-shadow:inset 0 0 18px rgba(0,0,0,.25)"></div>`)
    }
    if (kind === 'ribbon') {
      const b = 0.034 * W, c = cs[0], bx = 0.075 * W, by = 0.055 * H, bw = 0.26 * W
      const band = (s) => `<div style="position:absolute;${s};background:linear-gradient(180deg,rgba(255,255,255,.25),rgba(255,255,255,0) 45%,rgba(0,0,0,.18)),${c};box-shadow:0 4px 10px rgba(0,0,0,.3)"></div>`
      const edge = 'stroke="rgba(0,0,0,.25)" stroke-width="3"'
      const bow = `<svg viewBox="0 0 200 140" width="${bw}" height="${0.7 * bw}" style="position:absolute;left:${bx + b / 2 - bw / 2}px;top:${by + b / 2 - 0.35 * bw}px;overflow:visible;transform:scale(${pop});filter:drop-shadow(0 8px 10px rgba(0,0,0,.35))"><path d="M100 70 C70 20 18 18 20 52 C22 84 70 84 100 70 Z" fill="${c}" ${edge}/><path d="M100 70 C130 20 182 18 180 52 C178 84 130 84 100 70 Z" fill="${c}" ${edge}/><path d="M92 74 L66 132 L80 126 L88 138 Z M108 74 L134 132 L120 126 L112 138 Z" fill="${c}" ${edge}/><path d="M44 46 C60 34 80 44 92 62 M156 46 C140 34 120 44 108 62" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="5" stroke-linecap="round"/><rect x="86" y="56" width="28" height="28" rx="8" fill="${c}" stroke="rgba(0,0,0,.3)" stroke-width="3"/></svg>`
      return box(band(`left:0;top:${by}px;width:${W}px;height:${b}px`) + band(`left:${bx}px;top:0;width:${b}px;height:${H}px`) + bow)
    }
    if (kind === 'dash') {
      const i = 0.035 * W, c = cs[0]
      const scissors = `<svg viewBox="0 0 100 60" width="${0.09 * W}" height="${0.054 * W}" style="position:absolute;left:${i + 0.1 * W}px;top:${i - 0.027 * W}px;overflow:visible"><circle cx="16" cy="14" r="11" fill="none" stroke="${c}" stroke-width="6"/><circle cx="16" cy="46" r="11" fill="none" stroke="${c}" stroke-width="6"/><path d="M25 20 L96 42 M25 40 L96 18" stroke="${c}" stroke-width="7" stroke-linecap="round"/></svg>`
      return box(`<div style="position:absolute;left:${i}px;top:${i}px;width:${W - 2 * i}px;height:${H - 2 * i}px;box-sizing:border-box;border:${0.009 * W}px dashed ${c};border-radius:${0.05 * W}px;filter:drop-shadow(0 0 2px rgba(0,0,0,.5))"></div>${scissors}`)
    }
    if (kind === 'notebook') {
      let rings = ''
      for (let k = 0; k < 16; k++) {
        const y = (k + 0.5) * (H / 16)
        rings += `<circle cx="${0.05 * W}" cy="${y}" r="${0.011 * W}" fill="#1b1b1b"/><path d="M${0.05 * W} ${y} C${-0.012 * W} ${y - 0.02 * W} ${-0.012 * W} ${y + 0.035 * W} ${0.05 * W} ${y + 0.012 * W}" fill="none" stroke="#c9ced6" stroke-width="${0.009 * W}" stroke-linecap="round"/>`
      }
      return box(`<div style="position:absolute;left:0;top:0;width:${0.085 * W}px;height:${H}px;background:#fbfaf5;box-shadow:4px 0 10px rgba(0,0,0,.25)"></div><div style="position:absolute;left:${0.075 * W}px;top:0;width:3px;height:${H}px;background:${cs[0]}"></div>${svg(rings)}`)
    }
    if (kind === 'web') {
      const r = 0.34 * W, spokes = 7
      const pts = Array.from({ length: spokes }, (_, k) => { const a = (k / (spokes - 1)) * (Math.PI / 2); return [Math.round(Math.cos(a) * 1e4) / 1e4, Math.round(Math.sin(a) * 1e4) / 1e4] })
      let d = ''
      for (const [x, y] of pts) d += `M0 0 L${x * r} ${y * r} `
      for (let ring = 1; ring <= 5; ring++) {
        const rr = (r * ring) / 5.4
        d += `M${pts[0][0] * rr} ${pts[0][1] * rr} `
        for (let k = 1; k < spokes; k++) d += `Q${((pts[k - 1][0] + pts[k][0]) / 2) * rr * 0.86} ${((pts[k - 1][1] + pts[k][1]) / 2) * rr * 0.86} ${pts[k][0] * rr} ${pts[k][1] * rr} `
      }
      const web = (flip) => `<g transform="${flip ? `translate(${W} 0) scale(-1 1)` : 'translate(0 0)'}"><path d="${d}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="5"/><path d="${d}" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2.5"/></g>`
      const sx = 0.83 * W, sy = 0.16 * H + 0.025 * H * Math.sin(TAU * u)
      const legs = [-1, 1].map((sd) => [0, 1, 2, 3].map((k) => `<path d="M0 ${k * 6 - 6} q${sd * 26} ${-14 + k * 6} ${sd * 40} ${8 + k * 8}" fill="none" stroke="#111" stroke-width="4" stroke-linecap="round"/>`).join('')).join('')
      const spider = `<line x1="${sx}" y1="0" x2="${sx}" y2="${sy}" stroke="rgba(255,255,255,.8)" stroke-width="2"/><g transform="translate(${sx} ${sy})">${legs}<ellipse cx="0" cy="0" rx="18" ry="22" fill="#111"/><circle cx="0" cy="-24" r="12" fill="#111"/><circle cx="-5" cy="-26" r="3" fill="#fff"/><circle cx="5" cy="-26" r="3" fill="#fff"/></g>`
      return box(svg(web(false) + web(true) + spider))
    }
    if (kind === 'powder') {
      // Soft clouds of colour in the corners and along the sides (Holi).
      const at = [['0% 0%', 34], ['100% 0%', 34], ['0% 100%', 30], ['100% 100%', 30], ['0% 50%', 22], ['100% 55%', 22]]
      return box(`<div style="position:absolute;inset:0;background:${at.map(([p, r], k) => `radial-gradient(circle at ${p},${cs[k % cs.length]}d0,${cs[k % cs.length]}00 ${r}%)`).join(',')}"></div>`)
    }
    if (kind === 'blooms') {
      const heart = o.shape === 'heart'
      const flower = (x, y, s, c, k) => `<g transform="translate(${x} ${y}) rotate(${4 * Math.sin(TAU * (u + 0.2 * k))}) scale(${(s / 100) * pop})">${heart ? `<path transform="translate(-50 -50)" d="${HEART}" fill="${c}" stroke="#fff" stroke-width="6"/>` : `${[0, 72, 144, 216, 288].map((a) => `<ellipse transform="rotate(${a})" cx="0" cy="-26" rx="17" ry="26" fill="${c}" stroke="rgba(0,0,0,.12)" stroke-width="2"/>`).join('')}<circle r="13" fill="#f5c542"/><circle r="6" fill="#e09f1f"/>`}</g>`
      const leaf = (x, y, a) => (heart ? '' : `<path transform="translate(${x} ${y}) rotate(${a}) scale(${pop})" d="M0 0 C30 -20 70 -10 90 0 C70 10 30 20 0 0 Z" fill="#3f9b5a"/>`)
      const cluster = (x, y, dir, k) => leaf(x, y, dir > 0 ? 20 : 160) + leaf(x, y, dir > 0 ? 70 : 110)
        + flower(x + dir * 0.02 * W, y + 0.01 * H, 0.16 * W, cs[k % cs.length], k) + flower(x + dir * 0.13 * W, y + 0.005 * H, 0.11 * W, cs[(k + 1) % cs.length], k + 1) + flower(x + dir * 0.04 * W, y + 0.065 * H, 0.1 * W, cs[(k + 2) % cs.length], k + 2)
      const top = (o.low ? 0.115 : 0.02) * H
      return box(svg(cluster(0.02 * W, top, 1, 0) + cluster(0.98 * W, top, -1, 2), 'filter:drop-shadow(0 6px 10px rgba(0,0,0,.3))'))
    }
    return ''
  }
  /** Twinkling stars around a box (x, y its centre, w, h its size, as shares of the frame), on its edge and a
   *  little outside it, so the product itself stays clear. */
  function SPARKLE(o, F, op) {
    const n = Math.max(3, Math.min(16, Math.round(o.n || 9)))
    const cs = cols(o.colors, ['#fff6c8', '#ffffff'])
    const u = loopU(F)
    const cx = W * (o.x ?? 0.5), cy = H * (o.y ?? 0.45), bw = W * (o.w ?? 0.5), bh = H * (o.h ?? 0.25)
    let out = ''
    for (let i = 0; i < n; i++) {
      const a = TAU * (i / n + 0.08 * rnd(`spa${i}`)), far = 0.5 + 0.18 * rnd(`spo${i}`)
      const tw = Math.max(0, Math.sin(TAU * ((2 + (i % 2)) * u + rnd(`spp${i}`))))
      const s = W * (0.05 + 0.04 * rnd(`sps${i}`)) * tw
      if (s < 2) continue
      out += `<div style="position:absolute;left:${cx + Math.cos(a) * bw * far - s / 2}px;top:${cy + Math.sin(a) * bh * far - s / 2}px;width:${s}px;height:${s}px;transform:rotate(${20 * tw}deg)">${SHAPE.twinkle(cs[i % cs.length])}</div>`
    }
    return out ? `<div style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;opacity:${op};filter:drop-shadow(0 0 6px rgba(255,214,120,.85))">${out}</div>` : ''
  }
  /** A firework at (x, y) going off at `at` seconds: sparks thrown out, falling and fading over 1.45 s. */
  function FIREWORK(o, t) {
    const age = t - o.at
    if (age < 0 || age > 1.5) return ''
    const cs = cols(o.colors, ['#ffd400', '#ff3b77', '#3bc9ff', '#ffffff'])
    const x0 = W * (o.x ?? 0.5), y0 = H * (o.y ?? 0.3), seed = `${o.x}|${o.y}|${o.at}`
    let out = ''
    for (let i = 0; i < 30; i++) {
      const a = TAU * (i / 30) + 0.1 * rnd(`fa${seed}${i}`), v = W * (0.38 + 0.18 * rnd(`fv${seed}${i}`)), c = cs[i % cs.length]
      for (let tr = 0; tr < 3; tr++) {
        const tt = Math.max(0, age - tr * 0.05)
        const d = (v * (1 - Math.exp(-2.2 * tt))) / 2.2
        const x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d + 0.18 * W * tt * tt
        const s = W * 0.012 * (1 - tr * 0.25)
        out += `<div style="position:absolute;left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;border-radius:50%;background:${c};box-shadow:0 0 ${2 * s}px ${c};opacity:${Math.max(0, 1 - age / 1.45) * (1 - tr * 0.3)}"></div>`
      }
    }
    const flash = Math.max(0, 1 - age / 0.12)
    if (flash > 0) out += `<div style="position:absolute;left:${x0 - 0.08 * W}px;top:${y0 - 0.08 * W}px;width:${0.16 * W}px;height:${0.16 * W}px;border-radius:50%;background:radial-gradient(circle,#fff,rgba(255,255,255,0) 70%);opacity:${flash}"></div>`
    return out
  }
  /** An event pack's layer at t, under the titles: its edges, what falls, the garland, sparkle, fireworks. A plan:
   *    { pack?, edge?: [{ kind, from, to, colors?, shape? }], fall?: [{ shape, from, to, n?, area?, dir?, size?, colors? }],
   *      garland?: [{ kind, from, to, colors? }], sparkle?: [{ x, y, w, h, from, to, n?, colors? }],
   *      bursts?: [{ x, y, at, colors? }] } */
  function SEASON(s, t) {
    const F = Math.round(t * FPS)
    let out = ''
    const each = (list, draw) => {
      for (const o of Array.isArray(list) ? list : []) {
        if (!o || t < o.from || t >= o.to) continue
        const op = windowOp(t, o.from, o.to)
        if (op > 0) out += draw(o, op, Math.round((t - o.from) * FPS))
      }
    }
    each(s.edge, (o, op, f) => EDGE(o, F, f, op))
    each(s.fall, (o, op) => FALL(o, F, op))
    each(s.garland, (o, op, f) => GARLAND(o, F, f, op))
    each(s.sparkle, (o, op) => SPARKLE(o, F, op))
    for (const b of Array.isArray(s.bursts) ? s.bursts : []) if (b) out += FIREWORK(b, t)
    return out
  }
  // The sale's titles. Placed and timed like any title (x, y its centre); the words are the plan's own.
  Object.assign(TITLE, {
    /** A starburst that spins in with the offer on it: the first line big ("30%"), the next under it ("OFF"),
     *  sub over it small ("UP TO", kept whenever the offer says it). */
    badge(o, f, dur) {
      const s = W * (o.size ?? 0.3), p = spring(f, 10, 150, 0.8), e = fadeOut(f, dur, 6)
      const ls = String(o.text).toUpperCase().split('\n').slice(0, 2)
      const c = hex(o.color, '#ffd400'), ink = inkOn(c)
      const big = Math.min(0.32 * s, (0.7 * s) / (Math.max(2, ls[0].length) * 0.5))
      const small = (l, k) => `<div style="font:400 ${Math.min(k * s, (0.6 * s) / (Math.max(3, l.length) * 0.5))}px Anton;line-height:1;color:${ink}">${esc(l)}</div>`
      const spin = (o.rotate ?? -10) - (1 - p) * 140 + (f > 20 ? 3 * Math.sin(((f - 20) / FPS) * TAU * 0.5) : 0)
      const inner = `<div style="position:relative;width:${s}px;height:${s}px;display:grid;place-items:center"><svg viewBox="0 0 100 100" width="${s}" height="${s}" style="position:absolute;left:0;top:0;overflow:visible;filter:drop-shadow(0 10px 18px rgba(0,0,0,.45))"><path d="${BURST}" fill="#141414" transform="translate(50 50) scale(1.07) translate(-50 -50)"/><path d="${BURST}" fill="${c}"/><circle cx="50" cy="50" r="31" fill="none" stroke="${ink}" stroke-opacity=".35" stroke-width="1.6" stroke-dasharray="3 3"/></svg><div style="position:relative;display:flex;flex-direction:column;align-items:center;line-height:.95">${o.sub ? small(String(o.sub).toUpperCase(), 0.12) : ''}<div style="font:400 ${big}px Anton;color:${ink};letter-spacing:1px">${esc(ls[0])}</div>${ls[1] ? small(ls[1], 0.16) : ''}</div></div>`
      return at(o.x ?? 0.78, o.y ?? 0.17, spin, p * (0.9 + 0.1 * e), inner, `opacity:${Math.min(1, 2 * p) * e}`)
    },
    /** A corner sash with a short word ("SALE", "BLACK FRIDAY"): across the top left corner, or the top right
     *  when x is over 0.5. It slides in from its corner. */
    sash(o, f, dur) {
      const right = (o.x ?? 0.2) > 0.5
      const text = String(o.text).toUpperCase().replace(/\n/g, ' ')
      const c = hex(o.color, '#e11d48'), ink = inkOn(c)
      const len = 0.78 * W, h = 0.085 * W
      const fs = Math.min(0.56 * h, (0.5 * len) / (Math.max(4, text.length) * 0.48))
      const p = spring(f, 16, 150), e = interp(f, [dur - 8, dur], [1, 0])
      const slide = (1 - p) * 0.35 * W, cx = right ? 0.83 * W : 0.17 * W, cy = 0.17 * W
      const band = `<div style="width:${len}px;height:${h}px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,rgba(255,255,255,.22),rgba(255,255,255,0) 45%,rgba(0,0,0,.2)),${c};box-shadow:0 10px 24px rgba(0,0,0,.4);border-top:2px dashed rgba(255,255,255,.55);border-bottom:2px dashed rgba(255,255,255,.55);font:400 ${fs}px Anton;letter-spacing:${0.06 * fs}px;color:${ink};white-space:nowrap">${esc(text)}</div>`
      return `<div style="position:absolute;left:${cx - len / 2 + (right ? slide : -slide)}px;top:${cy - h / 2 - slide}px;transform:rotate(${right ? 45 : -45}deg);opacity:${e}">${band}</div>`
    },
    /** A coupon with the code on it: its label (sub, "USE CODE") over the code, notches on both sides. */
    ticket(o, f, dur) {
      const code = String(o.text).toUpperCase().replace(/\n/g, ' ')
      const w = W * (o.size ?? 0.66), h = 0.36 * w, n = 0.09 * h, r = 0.06 * h
      const c = hex(o.color, '#ffd400'), ink = inkOn(c)
      const cs2 = Math.min(0.34 * h, (0.7 * w) / (Math.max(4, code.length) * 0.62))
      const p = spring(f, 14, 160), e = fadeOut(f, dur)
      const shape = `M${r} 0 H${w - r} Q${w} 0 ${w} ${r} V${h / 2 - n} A${n} ${n} 0 0 0 ${w} ${h / 2 + n} V${h - r} Q${w} ${h} ${w - r} ${h} H${r} Q0 ${h} 0 ${h - r} V${h / 2 + n} A${n} ${n} 0 0 0 0 ${h / 2 - n} V${r} Q0 0 ${r} 0 Z`
      const svgT = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;overflow:visible;filter:drop-shadow(0 14px 22px rgba(0,0,0,.45))"><path d="${shape}" fill="${c}"/><rect x="${0.06 * w}" y="${0.12 * h}" width="${0.88 * w}" height="${0.76 * h}" rx="${0.05 * h}" fill="none" stroke="${ink}" stroke-opacity=".45" stroke-width="3" stroke-dasharray="10 8"/></svg>`
      const inner = `<div style="position:relative;width:${w}px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${0.03 * h}px">${svgT}<div style="position:relative;font:800 ${0.15 * h}px Montserrat;letter-spacing:${0.02 * w}px;color:${ink};opacity:.85">${esc(String(o.sub || 'USE CODE').toUpperCase())}</div><div style="position:relative;font:700 ${cs2}px 'Space Mono';letter-spacing:${0.08 * cs2}px;color:${ink}">${esc(code)}</div></div>`
      return at(o.x ?? 0.5, o.y ?? 0.22, o.rotate ?? -3, 0.85 + 0.15 * p, inner, `margin-top:${(1 - p) * 0.06 * H}px;opacity:${Math.min(1, 2 * p) * e}`)
    },
    /** When the offer ends ("ENDS DEC 15"), beside a clock whose hand goes round. */
    ends(o, f, dur) {
      const text = String(o.text).toUpperCase().replace(/\n/g, ' ')
      const size = W * (o.size ?? 0.05)
      const c = hex(o.color, '#141414'), ink = inkOn(c)
      const p = spring(f, 13, 170), e = fadeOut(f, dur)
      const clock = `<svg viewBox="0 0 100 100" width="${1.3 * size}" height="${1.3 * size}" style="overflow:visible"><circle cx="50" cy="50" r="44" fill="#fff" stroke="#141414" stroke-width="8"/><line x1="50" y1="50" x2="50" y2="24" stroke="#141414" stroke-width="8" stroke-linecap="round"/><line x1="50" y1="50" x2="50" y2="16" stroke="#e11d48" stroke-width="6" stroke-linecap="round" transform="rotate(${(f / FPS) * 180} 50 50)"/><circle cx="50" cy="50" r="6" fill="#141414"/></svg>`
      const pill = `<div style="display:flex;align-items:center;gap:${0.35 * size}px;background:${c};color:${ink};font:800 ${size}px Montserrat;letter-spacing:1px;white-space:nowrap;padding:${0.22 * size}px ${0.6 * size}px ${0.22 * size}px ${0.3 * size}px;border-radius:${size}px;box-shadow:0 10px 24px rgba(0,0,0,.4)">${clock}${esc(text)}</div>`
      return at(o.x ?? 0.5, o.y ?? 0.3, o.rotate ?? 0, 0.8 + 0.2 * p, pill, `opacity:${Math.min(1, 2 * p) * e}`)
    },
    /** A price tag: the old price (sub) struck out, then the new one (text) pops. */
    pricetag(o, f, dur) {
      const now = String(o.text).replace(/\n/g, ' '), was = String(o.sub || '')
      const w = W * (o.size ?? 0.42), h = 0.62 * w
      const c = hex(o.color, '#fff8e6')
      const p = spring(f, 12, 140), e = fadeOut(f, dur)
      const q = interp(f, [8, 14], [0, 1], E.out(E.quad)), pop = was ? spring(f - 12, 10, 200, 0.7) : 1
      const ang = (o.rotate ?? 8) + 10 * Math.exp(-f / 12) * Math.cos(f / 3.5)
      const tag = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;overflow:visible;filter:drop-shadow(0 12px 20px rgba(0,0,0,.45))"><path d="M${0.22 * h} 0 H${w - 0.06 * h} Q${w} 0 ${w} ${0.06 * h} V${h - 0.06 * h} Q${w} ${h} ${w - 0.06 * h} ${h} H${0.22 * h} L0 ${h / 2} Z" fill="${c}" stroke="#141414" stroke-width="5" stroke-linejoin="round"/><circle cx="${0.2 * h}" cy="${h / 2}" r="${0.07 * h}" fill="#141414"/></svg>`
      const wasS = Math.min(0.26 * h, (0.6 * w) / (Math.max(3, was.length) * 0.55)), nowS = Math.min(0.42 * h, (0.66 * w) / (Math.max(3, now.length) * 0.55))
      const line = `<div style="position:absolute;left:-6%;top:48%;height:${Math.max(5, 0.09 * wasS)}px;width:${112 * q}%;background:#e11d48;border-radius:4px;transform:rotate(-8deg)"></div>`
      const inner = `<div style="position:relative;width:${w}px;height:${h}px;box-sizing:border-box;padding-left:${0.2 * h}px;display:flex;flex-direction:column;align-items:center;justify-content:center">${tag}${was ? `<div style="position:relative;font:800 ${wasS}px Montserrat;color:#6b6b6b">${esc(was)}${line}</div>` : ''}<div style="position:relative;font:400 ${nowS}px Anton;color:#e11d48;line-height:1;transform:scale(${pop})">${esc(now)}</div></div>`
      return at(o.x ?? 0.74, o.y ?? 0.2, ang, 0.8 + 0.2 * p, inner, `opacity:${Math.min(1, 2 * p) * e}`)
    },
  })

  // ── 4.6 captions ───────────────────────────────────────────────────────────
  const SENTENCE = ['sentence', 'boxed', 'karaoke']
  /** Cut a sentence longer than max characters at the word boundary nearest
   *  its middle, a comma's boundary preferred (4.6.1 step 7). */
  function cutLong(ws, max) {
    const text = ws.map((w) => w.text).join(' ')
    if (text.length <= max || ws.length < 2) return [ws]
    const total = text.length
    let best = 1, score = Infinity
    for (let i = 1; i < ws.length; i++) {
      const left = ws.slice(0, i).map((w) => w.text).join(' ').length
      const s = Math.abs(left - total / 2) - (/[,;:]$/.test(ws[i - 1].text) ? 0.22 * total : 0)
      if (s < score) { score = s; best = i }
    }
    return [...cutLong(ws.slice(0, best), max), ...cutLong(ws.slice(best), max)]
  }
  /** The captions from the words said ({text, start, end} in seconds), the
   *  way the kit groups them (4.6.1): word styles close after 3 words, 14
   *  characters or a stop; sentence styles run to the end of a sentence, cut
   *  near their middle past 46 characters. Each caption shows from its first
   *  word to the next caption, or 0.6 s after its last word. */
  function captionGroups(words, style, max = 46) {
    const ws = (Array.isArray(words) ? words : []).map((w) => ({ text: String(w.text || '').trim(), start: Number(w.start), end: Number(w.end) })).filter((w) => w.text && Number.isFinite(w.start))
    const out = []
    let cur = []
    const sentence = SENTENCE.includes(style)
    for (let i = 0; i < ws.length; i++) {
      cur.push(ws[i])
      const w = ws[i].text, joined = cur.map((x) => x.text).join(' ')
      const end = sentence ? /[.!?]["')\]]?$/.test(w) : /[.,;:!?]["')\]]?$/.test(w) || cur.length >= 3 || joined.length >= 14
      if (end || i === ws.length - 1) { out.push(...(sentence ? cutLong(cur, max) : [cur])); cur = [] }
    }
    return out.map((g, k) => {
      const last = g[g.length - 1]
      const next = out[k + 1]
      const to = Math.min(next ? next[0].start : Infinity, (Number.isFinite(last.end) ? last.end : last.start + 0.3) + 0.6)
      return { words: g.map((w) => ({ text: sentence ? w.text : w.text.replace(/[.,;:!?]+$/, ''), at: w.start })), from: g[0].start, to }
    })
  }
  /** One caption at t (seconds on the video), in its style. */
  function CAPTION(style, g, t, o) {
    if (!g) return ''
    const f = (t - g.from) * FPS
    const yy = o.y ?? (SENTENCE.includes(style) ? 0.79 : 0.7)
    const color = o.color
    if (style === 'pop') {
      const size = Math.round(0.074 * W)
      return `<div style="position:absolute;left:${0.07 * W}px;right:${0.07 * W}px;top:${H * yy}px;transform:translateY(-50%) scale(${interp(f, [0, 4], [0.86, 1])});text-align:center;font:800 ${size}px Montserrat;line-height:1.12;text-transform:uppercase;color:${hex(o.text, '#fff')};-webkit-text-stroke:${Math.round(0.16 * size)}px #000;paint-order:stroke fill;text-shadow:0 ${Math.round(0.06 * size)}px ${Math.round(0.18 * size)}px rgba(0,0,0,.55)">${g.words.map((w) => `<span style="white-space:nowrap">${esc(w.text)}</span>`).join(' ')}</div>`
    }
    if (style === 'wordbox') {
      const size = Math.round(0.072 * W)
      const active = [...g.words].reverse().find((w) => w.at <= t)
      return `<div style="position:absolute;left:${0.06 * W}px;right:${0.06 * W}px;top:${H * yy}px;transform:translateY(-50%) scale(${interp(f, [0, 4], [0.86, 1])});display:flex;flex-wrap:wrap;justify-content:center;gap:${0.08 * size}px ${0.18 * size}px;font:800 ${size}px Montserrat;line-height:1.18;text-transform:uppercase;color:#fff">${g.words.map((w) => {
        const bp = spring((t - w.at) * FPS, 12, 220)
        return w === active
          ? `<span style="padding:0 ${0.14 * size}px;border-radius:${0.18 * size}px;background:${hex(color, '#7b2ff7')};box-shadow:0 8px 18px rgba(0,0,0,.35);transform:scale(${(t - w.at) * FPS > 20 ? 1 : 0.88 + 0.12 * bp}) rotate(-2deg);text-shadow:0 ${0.05 * size}px ${0.16 * size}px rgba(0,0,0,.5)">${esc(w.text)}</span>`
          : `<span style="padding:0 ${0.14 * size}px;-webkit-text-stroke:${0.14 * size}px #000;paint-order:stroke fill;text-shadow:0 ${0.05 * size}px ${0.16 * size}px rgba(0,0,0,.5)">${esc(w.text)}</span>`
      }).join('')}</div>`
    }
    if (style === 'karaoke') {
      const size = Math.round(0.054 * W)
      return `<div style="position:absolute;left:${0.08 * W}px;right:${0.08 * W}px;top:${H * yy}px;transform:translateY(-50%);text-align:center;opacity:${interp(f, [0, 4], [0, 1])}"><span style="font:800 ${size}px 'DM Sans';line-height:1.3;background:rgba(0,0,0,.55);padding:${0.14 * size}px ${0.36 * size}px;border-radius:${0.22 * size}px;box-decoration-break:clone;-webkit-box-decoration-break:clone">${g.words.map((w) => `<span style="color:${w.at <= t ? hex(color, '#ffe14a') : 'rgba(255,255,255,.55)'}">${esc(w.text)}</span>`).join(' ')}</span></div>`
    }
    if (style === 'boxed') {
      const size = Math.round(0.052 * W)
      const box = hex(color, '#ffd400')
      return `<div style="position:absolute;left:${0.08 * W}px;right:${0.08 * W}px;top:${H * yy}px;transform:translateY(calc(-50% + ${interp(f, [0, 5], [12, 0])}px)) rotate(-1.5deg);text-align:center;opacity:${interp(f, [0, 4], [0, 1])}"><span style="font:800 ${size}px 'DM Sans';line-height:1.38;color:${inkOn(box)};background:${box};padding:${0.12 * size}px ${0.34 * size}px;box-decoration-break:clone;-webkit-box-decoration-break:clone;box-shadow:0 8px 20px rgba(0,0,0,.35)">${g.words.map((w) => esc(w.text)).join(' ')}</span></div>`
    }
    const size = Math.round(0.05 * W)
    return `<div style="position:absolute;left:${0.08 * W}px;right:${0.08 * W}px;top:${H * yy}px;transform:translateY(-50%);text-align:center;opacity:${interp(f, [0, 4], [0, 1])}"><span style="font:700 ${size}px 'DM Sans';line-height:1.3;color:${hex(o.text, '#fff')};background:rgba(0,0,0,.5);padding:${0.14 * size}px ${0.36 * size}px;border-radius:${0.22 * size}px;box-decoration-break:clone;-webkit-box-decoration-break:clone">${g.words.map((w) => esc(w.text)).join(' ')}</span></div>`
  }

  // ── 4.7 end cues ───────────────────────────────────────────────────────────
  /** Ink on a colour: dark on colours starting with #f, except the saturated
   *  reds and pinks (#ff2 to #ff5), which take white, as every other colour does (4.7). */
  const inkOn = (c) => (/^#(ff|fe|fd|fc|fb|fa|f[0-9a-f])/i.test(c) && !/^#ff[2-5]/i.test(c) ? '#141414' : '#fff')
  /** Words an end cue never says unless the brand's rules allow them (4.7). */
  function cueRefused(text, flags) {
    const f = flags || {}
    const words = f.saleOk && f.freeOk ? /%/ : f.saleOk ? /\bfree\b|%/i : /\b(free|sale|off|deal|discount)\b|%|\$/i
    return words.test(String(text || ''))
  }
  function CUE(o, f, dur) {
    const size = Math.round(0.058 * W), color = hex(o.color, '#ffd400'), ink = inkOn(color)
    const pop = spring(f, 12, 150), op = fadeOut(f, dur, 8)
    const bob = Math.sin((f / FPS) * 2 * Math.PI * 1.4) * 0.008 * H
    const label = (bg, fg) => `<div style="font:800 ${size}px Montserrat;letter-spacing:1px;white-space:nowrap;background:${bg};color:${fg};padding:${0.28 * size}px ${0.7 * size}px;border-radius:${size}px;box-shadow:0 12px 30px rgba(0,0,0,.4)">${esc(String(o.text).toUpperCase())}</div>`
    const v = o.variant || 'pill'
    if (v === 'flash') {
      // FLASHING (Seb, 2026-12-08): the colours swap FLASH_HZ times a second, under the 3 a second that is the
      // safe limit for viewers sensitive to flashing light; a small box, never the whole frame, its edge always lit.
      const on = Math.floor((f / FPS) * 2 * FLASH_HZ) % 2 === 0
      const box = `<div style="font:900 ${1.12 * size}px Montserrat;letter-spacing:2px;white-space:nowrap;background:${on ? color : '#141414'};color:${on ? ink : color};padding:${0.3 * size}px ${0.75 * size}px;border-radius:${0.3 * size}px;border:${0.1 * size}px solid ${color};box-shadow:0 12px 30px rgba(0,0,0,.45)">${esc(String(o.text).toUpperCase())}</div>`
      return `<div style="position:absolute;left:0;right:0;top:${H * (o.y ?? 0.79)}px;display:flex;justify-content:center;transform:translateY(-50%) scale(${pop});opacity:${op}">${box}</div>`
    }
    if (v === 'pill') {
      const inner = `<div style="display:flex;align-items:center;gap:${0.4 * size}px;background:${color};border-radius:${1.2 * size}px;padding:${0.25 * size}px ${0.35 * size}px ${0.25 * size}px ${0.8 * size}px;box-shadow:0 12px 30px rgba(0,0,0,.4);font:800 ${size}px Montserrat;letter-spacing:1px;white-space:nowrap;color:${ink}">${esc(String(o.text).toUpperCase())}
        <div style="width:${1.5 * size}px;height:${1.5 * size}px;border-radius:50%;background:${ink};display:grid;place-items:center;transform:translateY(${0.7 * bob}px)"><svg viewBox="0 0 100 100" style="width:${0.9 * size}px;height:${0.9 * size}px"><path d="M50 12 V80 M20 52 L50 84 L80 52" fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg></div></div>`
      return `<div style="position:absolute;left:0;right:0;top:${H * (o.y ?? 0.79)}px;display:flex;justify-content:center;transform:translateY(-50%) scale(${pop});opacity:${op}">${inner}</div>`
    }
    const stack = (gap, inner) => `<div style="position:absolute;left:0;right:0;top:${H * (o.y ?? 0.835)}px;display:flex;flex-direction:column;align-items:center;gap:${gap}px;transform:translateY(-100%) scale(${pop});transform-origin:50% 100%;opacity:${op}">${inner}</div>`
    if (v === 'chevrons') {
      const chev = [0, 1, 2].map((i) => { const ph = (((f / FPS) * 2.2 - 0.28 * i) % 1 + 1) % 1; return `<svg viewBox="0 0 120 50" style="width:${0.17 * W}px;height:${0.07 * W}px;margin-top:${-0.012 * W}px;opacity:${0.25 + 0.75 * Math.max(0, Math.sin(Math.PI * ph))};filter:drop-shadow(0 4px 8px rgba(0,0,0,.5))"><path d="M10 8 L60 42 L110 8" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/></svg>` }).join('')
      return stack(0.1 * size, `${label(color, ink)}<div style="display:flex;flex-direction:column;align-items:center">${chev}</div>`)
    }
    if (v === 'ring') {
      const ph = ((f / FPS) * 1.1) % 1
      return stack(0.35 * size, `${label('rgba(10,10,12,.85)', '#fff')}<div style="position:relative;width:${3 * size}px;height:${3 * size}px"><div style="position:absolute;inset:0;border:${0.16 * size}px solid ${color};border-radius:50%;transform:scale(${0.6 + 0.9 * ph});opacity:${1 - ph}"></div><div style="position:absolute;inset:${0.55 * size}px;border-radius:50%;background:${color};box-shadow:0 6px 16px rgba(0,0,0,.4)"></div></div>`)
    }
    return stack(0.3 * size, `${label('rgba(10,10,12,.85)', '#fff')}<svg viewBox="0 0 100 110" style="width:${0.17 * W}px;height:${0.187 * W}px;transform:translateY(${bob}px);filter:drop-shadow(0 8px 14px rgba(0,0,0,.45))"><path d="M35 4 H65 V58 H90 L50 104 L10 58 H35 Z" fill="${color}" stroke="#141414" stroke-width="7" stroke-linejoin="round"/></svg>`)
  }

  // ── 4.8 other overlays ─────────────────────────────────────────────────────
  /** Fine print (4.8.4): its top edge at y, to the end of the video. */
  function FINE(o, f) {
    return `<div style="position:absolute;left:${0.08 * W}px;right:${0.08 * W}px;top:${H * (o.y ?? 0.822)}px;text-align:center;font:700 ${Math.round(0.0165 * W)}px 'DM Sans';line-height:1.25;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.9),0 0 8px rgba(0,0,0,.6);opacity:${interp(f, [0, 6], [0, 0.92])}">${esc(o.text)}</div>`
  }
  /** The progress bar (4.8.6) at the top of the 4:5 area, marks at seconds from its start. */
  function PROGRESS(o, f, dur) {
    const h = 0.011 * W, top = (H - 1.25 * W) / 2 + 0.03 * W
    const fill = Math.min(1, f / Math.max(1, dur - 1))
    const passed = (m) => f >= m.at * FPS
    const cur = [...o.marks].reverse().find(passed)
    const since = cur ? f - cur.at * FPS : 0
    const c = hex(o.color, '#ffd400')
    return `<div style="position:absolute;left:${0.07 * W}px;width:${0.86 * W}px;top:${top}px;opacity:${fadeOut(f, dur, 8)}">
      <div style="height:${0.045 * W}px;font:800 ${0.032 * W}px 'DM Sans';letter-spacing:2px;color:#fff;text-transform:uppercase;text-shadow:0 2px 6px rgba(0,0,0,.7);opacity:${interp(since, [0, 6], [0, 1])}">${cur ? esc(cur.text) : ''}</div>
      <div style="position:relative;height:${h}px;border-radius:999px;background:rgba(255,255,255,.3);box-shadow:0 2px 8px rgba(0,0,0,.35)">
        <div style="position:absolute;left:0;top:0;bottom:0;width:${fill * 100}%;border-radius:999px;background:${c}"></div>
        ${o.marks.map((m) => `<div style="position:absolute;left:calc(${Math.min(100, (m.at * FPS / dur) * 100)}% - ${1.1 * h}px);top:${-0.6 * h}px;width:${2.2 * h}px;height:${2.2 * h}px;border-radius:50%;box-sizing:border-box;background:${passed(m) ? c : 'rgba(255,255,255,.75)'};border:${0.3 * h}px solid rgba(0,0,0,.35)"></div>`).join('')}
      </div></div>`
  }
  /** A paper list whose items are ticked off one by one as each is named (4.3.10, the gift list; editing with
   *  intent's checklist: K54's Shell, Wheels, Handle, Zippers). items: [{ text, at }] with `at` in seconds from
   *  its start; title the heading (none when empty); x, y its centre. */
  function CHECKLIST(o, f, dur) {
    const width = W * (o.r ?? 0.66), lh = 0.088 * W, items = o.items.slice(0, 6), n = items.length
    const longest = Math.max(4, ...items.map((m) => String(m.text).length))
    const fs = Math.min(0.055 * W, (0.62 * width) / (longest * 0.6))
    const c = hex(o.color, '#1f9d55')
    const card = spring(f, 13, 140)
    const head = o.title ? 1.25 : 0.35
    const rows = items.map((m, i) => {
      const tf = f - m.at * FPS
      const tick = interp(tf, [0, 7], [0, 1], E.out(E.quad)), strike = interp(tf, [5, 11], [0, 1])
      return `<div style="position:absolute;top:${lh * (head + i)}px;left:${0.14 * width}px;right:${0.06 * width}px;height:${lh}px;display:flex;align-items:center;gap:${0.3 * lh}px">
        <div style="position:relative;width:${0.52 * lh}px;height:${0.52 * lh}px;flex:none;box-sizing:border-box;border:${0.004 * W}px solid #3a3a3a;border-radius:${0.08 * lh}px">
          <svg viewBox="0 0 10 10" width="${0.9 * lh}" height="${0.9 * lh}" style="position:absolute;left:${-0.12 * lh}px;top:${-0.3 * lh}px;overflow:visible"><path d="M1.5 5.2 L4 7.8 L9 1.2" fill="none" stroke="${c}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="${1 - tick}"/></svg></div>
        <div style="position:relative;font:800 ${fs}px 'DM Sans';color:#2a2a2a;white-space:nowrap;text-transform:uppercase">${esc(m.text)}<div style="position:absolute;left:0;top:54%;height:${0.005 * W}px;width:${strike * 100}%;border-radius:2px;background:rgba(40,40,40,.75)"></div></div></div>`
    }).join('')
    const height = lh * (n + head + 0.25)
    return `<div style="position:absolute;left:${W * (o.x ?? 0.5)}px;top:${H * (o.y ?? 0.6)}px;width:${width}px;height:${height}px;transform:translate(-50%,-50%) translateY(${(1 - card) * 0.3 * W}px) rotate(${(o.rotate ?? -3) * card}deg);opacity:${Math.min(1, 1.5 * card) * fadeOut(f, dur)};border-radius:${0.012 * W}px;box-shadow:0 22px 44px rgba(0,0,0,.45);background:#fbf6ea repeating-linear-gradient(180deg,transparent 0,transparent ${0.62 * lh - 2}px,rgba(70,120,200,.25) ${0.62 * lh - 2}px,rgba(70,120,200,.25) ${0.62 * lh}px,transparent ${0.62 * lh}px,transparent ${lh}px)">
      <div style="position:absolute;top:0;bottom:0;left:${0.08 * width}px;width:2px;background:rgba(220,60,60,.45)"></div>
      ${o.title ? `<div style="position:absolute;left:${0.14 * width}px;top:${0.12 * lh}px;font-family:'Permanent Marker';font-size:${0.62 * lh}px;color:#c8102e;white-space:nowrap">${esc(o.title)}</div>` : ''}${rows}</div>`
  }
  /** The label strip (4.4.5) over another brand's logo: a box in frame fractions, no entrance. */
  function LABEL(o) {
    const bw = o.w * W, bh = o.h * H, text = String(o.label).toUpperCase()
    const size = Math.min(0.56 * bh, bw / (Math.max(4, text.length) * 0.62 * 1.14 + 1.2))
    return `<div style="position:absolute;left:${o.x * W}px;top:${o.y * H}px;width:${bw}px;height:${bh}px;transform:rotate(${o.rotate ?? -3}deg);filter:drop-shadow(0 6px 10px rgba(0,0,0,.45))"><div style="width:100%;height:100%;display:grid;place-items:center;background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,0) 40%,rgba(0,0,0,.18)),${hex(o.color, '#141414')};clip-path:polygon(0 12%,1.6% 0,98.4% 0,100% 12%,100% 88%,98.4% 100%,1.6% 100%,0 88%);font:700 ${size}px 'Space Mono';letter-spacing:${0.12 * size}px;color:${hex(o.ink, '#fff')};text-shadow:0 ${-0.03 * size}px 0 rgba(0,0,0,.6),0 ${0.03 * size}px 0 rgba(255,255,255,.3)">${esc(text)}</div></div>`
  }

  // ── 4.5 grades, for a preview in the browser (the video server uses ffmpeg's own) ─
  const GRADES = {
    natural: ['none', null],
    warm: ['saturate(1.06) contrast(1.05) sepia(0.14) brightness(1.03)', 'rgba(255,150,60,0.12)'],
    cool: ['saturate(0.9) contrast(1.06) brightness(1.04) hue-rotate(-6deg)', 'rgba(70,140,255,0.14)'],
    neon: ['saturate(1.3) contrast(1.12) brightness(0.98)', 'rgba(120,40,255,0.10)'],
    bright: ['saturate(1.2) contrast(1.06) brightness(1.05)', null],
    film: ['contrast(0.9) saturate(0.82) sepia(0.16) brightness(1.05)', 'rgba(255,190,120,0.14)'],
    teal: ['saturate(1.12) contrast(1.1) brightness(1.02)', 'rgba(0,150,170,0.16)'],
    pastel: ['saturate(0.78) contrast(0.88) brightness(1.1)', 'rgba(255,170,210,0.14)'],
    punch: ['saturate(1.38) contrast(1.16) brightness(1.02)', null],
  }

  const TITLE_STYLES = Object.keys(TITLE)
  const CAPTION_STYLES = ['pop', 'wordbox', 'karaoke', 'boxed', 'sentence']
  const CUE_VARIANTS = ['pill', 'chevrons', 'ring', 'arrow', 'flash']
  /** How many times a second the flashing cue swaps its colours: under 3, the safe limit for flashing. */
  const FLASH_HZ = 2
  const STACKED = ['chevrons', 'ring', 'arrow']

  // ── PRODUCT POP-OUTS (lib/product-cutout; Seb, 2026-12-10: "go with Product cutouts") ──────────────
  // The product cut out of the creator's own B-roll, popped on with a white die-cut edge and a soft
  // shadow, held still (so it is drawn once), and popped off. Its picture is a file the video server
  // fetched (src), or its address in a preview (url).
  const PRODUCT_EDGE = [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]].map(([x, y]) => `drop-shadow(${x}px ${y}px 0 #fff)`).join(' ') + ' drop-shadow(0 16px 22px rgba(0,0,0,.42))'
  function PRODUCT(o, f, dur) {
    const src = o.src || o.url
    if (!src) return ''
    const pin = spring(f, 9, 170, 0.8)
    const off = interp(f, [dur - 6, dur], [1, 0], E.inOut(E.quad))
    const tilt = (o.rotate ?? 0) + (1 - pin) * (o.rotate < 0 ? -10 : 10)
    const img = `<img src="${esc(src)}" alt="" style="display:block;width:${W * (o.w ?? 0.3)}px;height:auto;filter:${PRODUCT_EDGE}">`
    return at(o.x ?? 0.5, o.y ?? 0.4, tilt, Math.max(0, (0.3 + 0.7 * pin) * off), img, `opacity:${Math.min(1, 3 * pin) * off}`)
  }

  /** Two places at most, so a settled piece gives the same HTML each frame. */
  const round = (html) => html.replace(/-?\d+\.\d{3,}/g, (m) => String(Math.round(Number(m) * 100) / 100))

  /** Everything on screen at t seconds, in the kit's layer order (4.0.6):
   *  fine print, titles, the end cue, label strips, the progress bar, then
   *  the captions on top. A plan:
   *    { captions?: { style, words: [{text, start, end}], color?, text?, y?, capY? },
   *      titles?: [{ style, text, from, to, x?, y?, rotate?, size?, color?, accent?, label?, sub?, turn? }],
   *      cta?: { variant, text, from, to, color?, y? },
   *      cues?: [{ variant, text, from, to, color?, y? }]   (calls to action mid-video, drawn like the end cue),
   *      disclaimer?: { text, from, y? },
   *      masks?: [{ label, x, y, w, h, from, to, rotate?, color?, ink? }],
   *      progress?: { from, to, marks: [{ text, at }], color? },
   *      checklist?: { from, to, title?, items: [{ text, at }], x?, y?, color? },
 *      season?: an event pack's layer, drawn under the titles (SEASON above),
   *      products?: [{ src | url, x, y, w, from, to, rotate? }]   (product pop-outs, over the pack, under the titles) }
   *  Empty ('') when nothing is on screen. Pure. */
  function frame(plan, t, cache) {
    const p = plan || {}
    let html = ''
    const cta = p.cta && typeof p.cta === 'object' ? p.cta : null
    const stacked = cta && STACKED.includes(cta.variant)
    if (p.disclaimer && p.disclaimer.text && t >= (p.disclaimer.from || 0)) html += FINE({ text: p.disclaimer.text, y: p.disclaimer.y ?? (stacked && t >= cta.from ? 0.826 : 0.822) }, (t - (p.disclaimer.from || 0)) * FPS)
    // An event pack's layer (snow, lights, an edge, sparkle, fireworks), under every title.
    if (p.season && typeof p.season === 'object') html += SEASON(p.season, t)
    // The product popping out, over the pack and under every title.
    for (const q of p.products || []) if (q && (q.src || q.url) && t >= q.from && t < q.to) html += PRODUCT(q, (t - q.from) * FPS, (q.to - q.from) * FPS)
    for (const ti of p.titles || []) {
      if (!ti || !TITLE[ti.style] || !ti.text || t < ti.from || t >= ti.to) continue
      html += TITLE[ti.style](ti, (t - ti.from) * FPS, (ti.to - ti.from) * FPS)
    }
    if (cta && cta.text && t >= cta.from && t < cta.to) html += CUE({ ...cta, y: cta.y ?? (stacked ? (p.disclaimer && p.disclaimer.text ? 0.815 : 0.835) : 0.79) }, (t - cta.from) * FPS, (cta.to - cta.from) * FPS)
    const mid = (Array.isArray(p.cues) ? p.cues : []).find((q) => q && q.text && t >= q.from && t < q.to) || null
    if (mid) html += CUE({ ...mid, y: mid.y ?? (STACKED.includes(mid.variant) ? 0.835 : 0.79) }, (t - mid.from) * FPS, (mid.to - mid.from) * FPS)
    for (const m of p.masks || []) if (m && t >= m.from && t < m.to) html += LABEL(m)
    if (p.progress && Array.isArray(p.progress.marks) && t >= p.progress.from && t < p.progress.to) html += PROGRESS({ ...p.progress, marks: p.progress.marks.map((m) => ({ ...m, at: m.at - p.progress.from })) }, (t - p.progress.from) * FPS, (p.progress.to - p.progress.from) * FPS)
    if (p.checklist && Array.isArray(p.checklist.items) && t >= p.checklist.from && t < p.checklist.to) html += CHECKLIST({ ...p.checklist, items: p.checklist.items.map((m) => ({ ...m, at: m.at - p.checklist.from })) }, (t - p.checklist.from) * FPS, (p.checklist.to - p.checklist.from) * FPS)
    const c = p.captions
    if (c && c.style && CAPTION_STYLES.includes(c.style)) {
      const key = `${c.style}|${(c.words || []).length}`
      let gs = cache && cache.key === key ? cache.groups : null
      if (!gs) { gs = captionGroups(c.words, c.style); if (cache) { cache.key = key; cache.groups = gs } }
      const g = gs.find((x) => t >= x.from && t < x.to)
      if (g) {
        // While the end cue is up, a caption starting then sits higher (4.6.2): capY, 0.6 by default.
        const base = c.y ?? (SENTENCE.includes(c.style) ? 0.79 : 0.7)
        // A cue mid-video lifts the captions the same way while it is up.
        const up = cta && t >= cta.from ? cta : mid
        const y = up && g.from >= up.from - 3 / FPS && t >= up.from ? Math.min(base, c.capY ?? 0.6) : base
        html += CAPTION(c.style, g, t, { y, color: c.color, text: c.text })
      }
    }
    return round(html)
  }

  const KIT = { W, H, FPS, LOOP_S, FALL_SHAPES, GARLAND_KINDS, EDGE_KINDS, SEASON, TITLE_STYLES, CAPTION_STYLES, CUE_VARIANTS, REACT_KINDS, FLASH_HZ, GRADES, spring, interp, captionGroups, cueRefused, inkOn, frame, TITLE, CUE, FINE, PROGRESS, CHECKLIST, LABEL, CAPTION, PRODUCT }
  root.MVPKit = KIT
  if (typeof module === 'object' && module && module.exports) module.exports = KIT
})(typeof window !== 'undefined' ? window : globalThis)
