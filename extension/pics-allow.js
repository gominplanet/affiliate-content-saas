// The one place SCOUT can ask Chrome to read the pictures Ad Watch compares
// (1.74.0): Facebook's image server, and the server TRYBE keeps the creator's
// thumbnails on when SCOUT cannot read it yet. Only patterns SCOUT's manifest
// lists as optional can be asked for; anything else in the address is ignored.
// chrome.permissions.request only works from an extension page and only on a
// click, so the background opens this window and waits for the answer.
(function () {
  var LISTED = (chrome.runtime.getManifest().optional_host_permissions || [])
  var NAMES = { 'https://*.fbcdn.net/*': "fbcdn.net, Facebook's image server (the ads' pictures)" }
  var asked = []
  try { asked = String(new URLSearchParams(location.search).get('o') || '').split(',') } catch (e) { asked = [] }
  var ORIGINS = asked.filter(function (o, i) { return LISTED.indexOf(o) >= 0 && asked.indexOf(o) === i })
  var list = document.getElementById('hosts')
  ORIGINS.forEach(function (o) {
    var li = document.createElement('li')
    li.textContent = NAMES[o] || (o.replace(/^https:\/\/(\*\.)?/, '').replace(/\/\*$/, '') + ', where TRYBE keeps your video thumbnails')
    list.appendChild(li)
  })
  var said = document.getElementById('said')
  function answer(granted) {
    try { chrome.runtime.sendMessage({ type: 'SCOUT_PICS_ALLOW_RESULT', granted: !!granted }) } catch (e) {}
    said.textContent = granted ? 'Allowed. Back to MVP.' : 'Not allowed. Ad Watch carries on without comparing pictures.'
    setTimeout(function () { window.close() }, granted ? 600 : 1500)
  }
  document.getElementById('allow').addEventListener('click', function () {
    if (!ORIGINS.length) { answer(false); return }
    chrome.permissions.request({ origins: ORIGINS }, function (granted) { answer(granted) })
  })
  document.getElementById('no').addEventListener('click', function () { answer(false) })
})()
