// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// MVP CREATOR STUDIO. MVP's own TRYBE pages, in an iPhone app that stands in
// for SCOUT so a finished video can go to a brand from the phone.
//
//   MVP      the web view the creator uses: MVP's site, signed in as usual.
//            Its SCOUT messages come here (lib/mvp-app.ts on the site) and
//            are answered by src/bridge.ts.
//   TRYBE    a second web view, kept open behind MVP's, holding the creator's
//            TRYBE sign-in (src/trybe-session.ts). It comes forward as the
//            "Sign in to TRYBE" screen when TRYBE needs the creator.
//
// Pages from anywhere but MVP open in Safari, and only MVP's own pages can
// talk to the app.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import WebView, { type WebViewMessageEvent } from 'react-native-webview'
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes'
import { APP_UA_NAME, APP_VERSION, MVP_HOSTS, MVP_START_URL, TRYBE_START_URL } from './src/config'
import { TrybeSession, type TrybeView } from './src/trybe-session'
import { TRYBE_HOOK } from './src/trybe-page'
import { handleScoutMessage } from './src/bridge'

/** The host of a URL, without relying on the URL class. */
function hostOf(url: string): string | null {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(url || '')
  return m ? m[1].toLowerCase() : null
}

const MARK_APP = `window.__MVP_APP__ = { version: ${JSON.stringify(APP_VERSION)} }; true;`

export default function App() {
  const mvp = useRef<TrybeView>(null)
  const trybeView = useRef<TrybeView>(null)
  const trybe = useMemo(() => new TrybeSession(), [])
  const [sheet, setSheet] = useState(false)

  useEffect(() => {
    trybe.onSheet = setSheet
    return () => { trybe.onSheet = () => {} }
  }, [trybe])

  const reply = useCallback((id: string, result: unknown) => {
    mvp.current?.injectJavaScript(`window.__mvpNativeReply && window.__mvpNativeReply(${JSON.stringify(id)}, ${JSON.stringify(result ?? null)}); true;`)
  }, [])

  // A SCOUT message from MVP's page. Only MVP's own pages are answered.
  const onMvpMessage = useCallback((e: WebViewMessageEvent) => {
    const host = hostOf(e.nativeEvent.url)
    if (!host || !MVP_HOSTS.test(host)) return
    let m: { __mvpNative?: string; message?: { type?: string } } | null = null
    try { m = JSON.parse(e.nativeEvent.data) } catch { return }
    if (!m || typeof m.__mvpNative !== 'string') return
    const id = m.__mvpNative
    handleScoutMessage(m.message ?? {}, trybe)
      .then((r) => reply(id, r))
      .catch((err) => reply(id, { ok: false, error: err instanceof Error ? err.message : 'app-error' }))
  }, [reply, trybe])

  // MVP's pages stay in the app; anywhere else opens in Safari.
  const onMvpNavigate = useCallback((req: ShouldStartLoadRequest) => {
    if (req.isTopFrame === false) return true
    if (!/^https?:/i.test(req.url)) return /^(about|blob|data):/i.test(req.url)
    const host = hostOf(req.url)
    if (host && MVP_HOSTS.test(host)) return true
    Linking.openURL(req.url).catch(() => {})
    return false
  }, [])

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
        <StatusBar style="dark" />
        <WebView
          ref={(v: unknown) => { mvp.current = (v as TrybeView | null) ?? null }}
          source={{ uri: MVP_START_URL }}
          applicationNameForUserAgent={APP_UA_NAME}
          injectedJavaScriptBeforeContentLoaded={MARK_APP}
          onMessage={onMvpMessage}
          onShouldStartLoadWithRequest={onMvpNavigate}
          sharedCookiesEnabled
          allowsInlineMediaPlayback
          allowsBackForwardNavigationGestures
          pullToRefreshEnabled
          // The teleprompter records with the camera and microphone on MVP's own page.
          mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
          setSupportMultipleWindows={false}
          style={styles.flex}
        />

        {/* TRYBE: hidden behind MVP, or the "Sign in to TRYBE" screen. */}
        <View style={sheet ? styles.sheet : styles.hidden} pointerEvents={sheet ? 'auto' : 'none'}>
          {sheet && (
            <View style={styles.sheetHead}>
              <View style={styles.flex}>
                <Text style={styles.sheetTitle}>Sign in to TRYBE</Text>
                <Text style={styles.sheetNote}>Once, on TRYBE's own page. The app then sends your videos to the brands you choose, from your own TRYBE account.</Text>
              </View>
              <Pressable onPress={() => trybe.sheetDismissed()} style={styles.done} accessibilityRole="button">
                <Text style={styles.doneText}>Close</Text>
              </Pressable>
            </View>
          )}
          <WebView
            ref={(v: unknown) => { const t = (v as TrybeView | null) ?? null; trybeView.current = t; trybe.attach(t) }}
            source={{ uri: TRYBE_START_URL }}
            applicationNameForUserAgent={APP_UA_NAME}
            injectedJavaScriptBeforeContentLoaded={`${TRYBE_HOOK}\n;true;`}
            onMessage={(e) => trybe.onMessage(e.nativeEvent.data)}
            onLoadEnd={() => trybe.onLoadEnd()}
            sharedCookiesEnabled
            setSupportMultipleWindows={false}
            style={styles.flex}
          />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#ffffff' },
  flex: { flex: 1 },
  // Kept alive and running, but out of sight and out of the way.
  hidden: { position: 'absolute', top: 0, left: 0, width: 1, height: 1, opacity: 0 },
  sheet: { ...StyleSheet.absoluteFill, backgroundColor: '#ffffff' },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#d4d4d8' },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: '#11151D' },
  sheetNote: { fontSize: 13, color: '#566070', marginTop: 2 },
  done: { paddingVertical: 6, paddingHorizontal: 10 },
  doneText: { fontSize: 16, fontWeight: '600', color: '#7C3AED' },
})
