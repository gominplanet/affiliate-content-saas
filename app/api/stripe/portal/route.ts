import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { getStripe } from '@/lib/stripe'
import { portalSetupFor } from '@/lib/portal-setup'

export async function POST(req: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: ig } = await supabase
    .from('integrations')
    .select('stripe_customer_id')
    .eq('user_id', user.id)
    .single()

  if (!ig?.stripe_customer_id) {
    return NextResponse.json({ error: 'No subscription found' }, { status: 400 })
  }

  const stripe = getStripe()
  const base = { customer: ig.stripe_customer_id as string, return_url: `${process.env.NEXT_PUBLIC_APP_URL}/billing` }
  // The portal without a cancel button, when MVP's own cancel card is on the
  // page. If Stripe refuses that setup (a test key, a setup taken away), the
  // default portal opens instead: a member is never left without a portal.
  const setup = portalSetupFor(await req.json().catch(() => null))
  if (setup) {
    try {
      const s = await stripe.billingPortal.sessions.create({ ...base, configuration: setup })
      return NextResponse.json({ url: s.url, cancelHere: false })
    } catch (e) {
      console.warn('[stripe/portal] the no-cancel setup was refused, opening the default:', e instanceof Error ? e.message : e)
    }
  }
  const session = await stripe.billingPortal.sessions.create(base)

  return NextResponse.json({ url: session.url, cancelHere: true })
}
