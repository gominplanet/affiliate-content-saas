// © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
//
// Human-friendly auth error messages for the login / signup / reset forms.
// Supabase surfaces raw provider errors (e.g. hCaptcha's "captcha protection:
// request disallowed (sitekey-secret-mismatch)") straight through — meaningless
// to a user, and often a server-side config issue they can do nothing about.
// Map the ones we know to a clear message + a real next step (email support).

export const SUPPORT_EMAIL = 'support@mvpaffiliate.io'

export function friendlyAuthError(message: string | null | undefined): string {
  const m = (message || '').toLowerCase()
  // hCaptcha / Supabase captcha failures — usually a sitekey↔secret mismatch or
  // an expired token. The user can't fix it, so point them at support.
  if (m.includes('captcha')) {
    return `We couldn't complete the security check. This is on our end, not yours. Email ${SUPPORT_EMAIL} and we'll get you signed in right away.`
  }
  if (m.includes('invalid login credentials')) {
    return "That email or password doesn't match. Double-check them, or use “Forgot password?” to reset."
  }
  if (m.includes('already registered') || m.includes('already been registered')) {
    return 'There is already an MVP account with this email. Sign in with it instead, or use Forgot password? on the sign in page to set a new password.'
  }
  if (m.includes('email not confirmed')) {
    return 'Please confirm your email first. Check your inbox (and spam) for the confirmation link.'
  }
  if (m.includes('rate limit') || m.includes('too many')) {
    return 'Too many attempts. Please wait a minute and try again.'
  }
  return message || 'Something went wrong. Please try again.'
}

/** Supabase answers a sign up for an address that already has a confirmed
 *  account with a stand-in user that has no identities, sends no email and
 *  returns no error (so no one can learn which addresses have accounts here).
 *  That stand-in is how this page knows to say "sign in" rather than "check
 *  your inbox". */
export function isExistingAccount(user: { identities?: unknown[] | null } | null | undefined): boolean {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0
}
