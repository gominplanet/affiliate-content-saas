// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// WHAT THE APP RUNS INSIDE TRYBE'S OWN PAGE. TRYBE's sign-in lives in TRYBE's
// page (jointrybe.com), so, like SCOUT, the app keeps TRYBE open in a web view
// and makes each TRYBE request from inside it, with the sign-in TRYBE's own
// page uses. The sign-in never leaves that page except back to TRYBE.
//
// These are source strings, not functions: the app's JavaScript engine
// (Hermes) does not keep function source, so code meant for the page has to
// be written as text. Each piece mirrors SCOUT's (extension/background.js).

/** SCOUT's extension/trybe-hook.js, word for word (scripts/test-mvp-app.ts
 *  checks they match). Loaded before TRYBE's own code: it notes the sign-in
 *  TRYBE's page attaches to its own requests. It changes nothing. */
export const TRYBE_HOOK = "// SCOUT, TRYBE outreach (Labs). Loaded into jointrybe.com before TRYBE's own\n// code. Since 1.53.2 it is in every TRYBE tab the creator opens (SCOUT works\n// through that tab and opens none of its own), and SCOUT adds it to a TRYBE\n// tab that was open before.\n//\n// It notes the sign-in TRYBE's own page attaches to its own requests, so SCOUT\n// can ask TRYBE for the brand list exactly as the page does. It changes\n// nothing: every request goes on exactly as the page sent it. The sign-in\n// stays in this tab; SCOUT never sends it anywhere but back to TRYBE.\n// 1.53.2: TRYBE renews its sign-in in memory, so the renewed one is noted\n// from the answer to TRYBE's own renewal (auth/v1/token) as well.\n(() => {\n  try {\n    if (window.__mvpTrybeHooked) return\n    window.__mvpTrybeHooked = true\n    const note = (v) => {\n      try {\n        const s = String(v || '')\n        if (/^Bearer\\s+\\S+/i.test(s)) window.__mvpTrybeAuth = { token: s.replace(/^Bearer\\s+/i, ''), at: Date.now() }\n      } catch (e) {}\n    }\n    const fromHeaders = (h) => {\n      if (!h) return\n      if (typeof h.get === 'function') { note(h.get('authorization')); return }\n      if (Array.isArray(h)) { for (const pair of h) if (pair && /^authorization$/i.test(pair[0])) note(pair[1]); return }\n      for (const k of Object.keys(h)) if (/^authorization$/i.test(k)) note(h[k])\n    }\n    const RENEWAL = /\\/auth\\/v1\\/token/\n    const fromRenewal = (text) => {\n      try { const j = JSON.parse(String(text || '')); if (j && typeof j.access_token === 'string') note('Bearer ' + j.access_token) } catch (e) {}\n    }\n    const realFetch = window.fetch\n    if (typeof realFetch === 'function') {\n      window.fetch = function (input, init) {\n        try { fromHeaders(init && init.headers); if (input && typeof input === 'object') fromHeaders(input.headers) } catch (e) {}\n        const p = realFetch.apply(this, arguments)\n        try {\n          const url = String(typeof input === 'string' ? input : (input && input.url) || '')\n          if (RENEWAL.test(url)) p.then((r) => { try { r.clone().text().then(fromRenewal, () => {}) } catch (e) {} }, () => {})\n        } catch (e) {}\n        return p\n      }\n    }\n    if (typeof XMLHttpRequest !== 'undefined') {\n      const realSet = XMLHttpRequest.prototype.setRequestHeader\n      XMLHttpRequest.prototype.setRequestHeader = function (k, v) {\n        try { if (/^authorization$/i.test(String(k))) note(v) } catch (e) {}\n        return realSet.apply(this, arguments)\n      }\n      const realSend = XMLHttpRequest.prototype.send\n      XMLHttpRequest.prototype.send = function () {\n        try { this.addEventListener('load', () => { try { if (RENEWAL.test(String(this.responseURL || ''))) fromRenewal(this.responseText) } catch (e) {} }) } catch (e) {}\n        return realSend.apply(this, arguments)\n      }\n    }\n  } catch (e) {}\n})()\n"

/** In page: the freshest TRYBE sign-in that is good for at least 30 more
 *  seconds, or null. From what TRYBE's page sent (the hook), else TRYBE's own
 *  stored session (localStorage, or its cookie, which may be split in parts). */
const READ_TOKEN = `
  var unb64 = function (x) {
    var t = String(x).replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    var bin = atob(t);
    try { return new TextDecoder().decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0) })) } catch (e) { return bin }
  };
  var fromValue = function (v) {
    try {
      var s = String(v || '');
      if (s.indexOf('base64-') === 0) s = unb64(s.slice(7));
      var o = JSON.parse(s);
      return (o && (o.access_token || (o.currentSession && o.currentSession.access_token))) || (Array.isArray(o) && typeof o[0] === 'string' ? o[0] : null);
    } catch (e) { return null }
  };
  var expOf = function (t) { try { var o = JSON.parse(unb64(String(t).split('.')[1] || '')); return Number(o && o.exp) || 0 } catch (e) { return 0 } };
  var readToken = function () {
    var list = [];
    try { var h = window.__mvpTrybeAuth; if (h && h.token) list.push(h.token) } catch (e) {}
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.+-auth-token$/.test(k || '')) { var t = fromValue(localStorage.getItem(k)); if (t) list.push(t) }
      }
    } catch (e) {}
    var parts = {};
    String(document.cookie || '').split('; ').forEach(function (c) {
      var eq = c.indexOf('=');
      var m = c.slice(0, eq).match(/^(sb-.+-auth-token)(?:\\.(\\d+))?$/);
      if (m) { (parts[m[1]] = parts[m[1]] || [])[Number(m[2] || 0)] = decodeURIComponent(c.slice(eq + 1)) }
    });
    Object.keys(parts).forEach(function (k) { var t = fromValue(parts[k].join('')); if (t) list.push(t) });
    var best = null, bestExp = 0;
    list.forEach(function (t) { var e = expOf(t); if (e > bestExp) { best = t; bestExp = e } });
    if (!best || bestExp * 1000 < Date.now() + 30000) return null;
    return { token: best, exp: bestExp };
  };
`

/** In page: is the creator signed in to TRYBE right now? */
export const PROBE_FN = `async function () {
  ${READ_TOKEN}
  var t = readToken();
  return { signedIn: !!t, exp: t ? t.exp : null, path: location.pathname };
}`

/** In page: one TRYBE request, as TRYBE's own page makes it. Answers
 *  { ok, status, json, text, signedIn }, the shape SCOUT answers. */
export const API_FN = `async function (method, path, body) {
  ${READ_TOKEN}
  var t = readToken();
  if (!t) return { ok: false, status: 0, error: 'sign-in-expired', signedIn: false };
  var headers = { accept: 'application/json', authorization: 'Bearer ' + t.token };
  if (body != null) headers['content-type'] = 'application/json';
  var r = await fetch(path, { method: method, credentials: 'include', headers: headers, body: body != null ? JSON.stringify(body) : undefined });
  var text = await r.text();
  var json = null;
  try { json = text ? JSON.parse(text) : null } catch (e) {}
  return { ok: r.ok, status: r.status, json: json, text: json ? null : text.slice(0, 500), signedIn: true };
}`
