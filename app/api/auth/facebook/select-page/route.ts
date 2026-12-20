import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { syncFacebookAccounts, setDefaultSocialAccount } from '@/lib/social-accounts'
import { encryptIntegrationWrite } from '@/lib/integration-secrets'
import { subscribePageToFeed } from '@/services/facebook'

export async function POST(request: NextRequest) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { pageId } = await request.json()
  if (!pageId) return NextResponse.json({ error: 'pageId required' }, { status: 400 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: row } = await supabase
    .from('integrations')
    .select('facebook_pages_json')
    .eq('user_id', user.id)
    .single()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pages: { id: string; name: string; access_token: string }[] = JSON.parse((row as any)?.facebook_pages_json || '[]')
  const page = pages.find((p) => p.id === pageId)
  if (!page) return NextResponse.json({ error: 'Page not found' }, { status: 404 })

  // Encrypt access token at rest (2026-06-02).
  // A failed save used to fall through to ok:true, so the screen said the Page
  // was connected when nothing was stored (overnight audit, 2026-12-20).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error: saveErr } = await supabase.from('integrations').upsert(
    encryptIntegrationWrite({ user_id: user.id, facebook_page_id: page.id, facebook_page_name: page.name, facebook_page_access_token: page.access_token }),
    { onConflict: 'user_id' },
  )
  if (saveErr) {
    console.error('[facebook/select-page] save failed:', saveErr.message)
    return NextResponse.json({ error: 'Could not save your Facebook Page. Nothing was changed, please try again.' }, { status: 500 })
  }

  // Keep social_accounts in sync: ensure all pages exist, then make the
  // selected one the default so the legacy "active page" and the
  // multi-account default agree.
  try {
    await syncFacebookAccounts(supabase, user.id, pages, page.id)
    await setDefaultSocialAccount(supabase, user.id, 'facebook', page.id)
  } catch (e) {
    console.warn('[facebook/select-page] social_accounts sync failed:', e)
  }

  // Auto-subscribe the Page to `feed` webhooks so comment→DM works the moment
  // it's connected (the manual per-Page toggle users can't do themselves). Only
  // succeeds if the token carries pages_manage_metadata; harmless no-op otherwise.
  try {
    await subscribePageToFeed({ pageId: page.id, pageAccessToken: page.access_token })
  } catch (e) {
    console.warn('[facebook/select-page] subscribePageToFeed failed:', e)
  }

  return NextResponse.json({ ok: true, page: { id: page.id, name: page.name } })
}
