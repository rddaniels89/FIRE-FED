# Newsletter

FireFed's newsletter goes out through [Resend](https://resend.com). People who
tick the newsletter box at signup are added after they confirm their email.

## How it works

1. `src/lib/auth/newsletterSync.js` calls `POST /api/newsletter/subscribe` once
   for a confirmed, opted-in user, and records `newsletter_synced_at` on success.
2. `api/newsletter/subscribe.js` checks the consent stored on the account, adds
   the address as a Resend contact, and sends the `newsletter.subscribed` event.
3. A Resend automation listens for that event and sends the welcome email, plus
   any timed follow-ups. The emails themselves live in Resend, not in this code.

Someone who unsubscribes stays unsubscribed. The app never turns them back on.
If Resend is unavailable, the next page load tries again.

## Setup

1. In Resend, verify the sending domain by adding the DNS records it shows.
   Leave open and click tracking off; the privacy policy relies on that.
2. Create an automation triggered by `newsletter.subscribed`, and turn it on.
   Every email template needs `{{{RESEND_UNSUBSCRIBE_URL}}}` and a mailing
   address.
3. Create an API key with full access. Sending access alone cannot add contacts.
4. Add it in Vercel as `RESEND_API_KEY` (server only, never with a `VITE_`
   prefix) and redeploy.
5. Remove `BEEHIIV_API_KEY`, `BEEHIIV_PUBLICATION_ID` and
   `BEEHIIV_AUTOMATION_ID`. Nothing reads them now.

Until `RESEND_API_KEY` is set, signups still work and the newsletter step is
retried the next time each person opens FireFed.
