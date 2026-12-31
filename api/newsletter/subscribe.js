/* eslint-env node */
import { requireAuthedUser, sendError, sendJson } from '../stripe/_shared.js';
import {
  NewsletterProviderError,
  createContact,
  findContactByEmail,
  getNewsletterConfig,
  sendSubscribedEvent,
} from './_client.js';

/**
 * POST /api/newsletter/subscribe
 *
 * Subscribes the calling user to the FireFed newsletter, if and only if they
 * consented at signup.
 *
 * Nothing about the request body is trusted. The email comes from the
 * Supabase user the bearer token resolves to, the consent flag comes from the
 * metadata persisted on that user at signup, and a caller who has not opted in
 * gets a 403 with no side effects. The Resend key never leaves this process.
 *
 * Safe to repeat: an existing contact is not created again, and the welcome
 * event carries an idempotency key. Someone who has unsubscribed stays
 * unsubscribed, because their later choice outranks the box they once ticked.
 */

export const STATUS = Object.freeze({
  SUBSCRIBED: 'subscribed',
  EXISTING_SUBSCRIBED: 'existing_subscriber',
  UNSUBSCRIBED: 'unsubscribed',
  NOT_OPTED_IN: 'not_opted_in',
  EMAIL_NOT_CONFIRMED: 'email_not_confirmed',
  PROVIDER_UNAVAILABLE: 'provider_unavailable',
});

const defaultLog = (entry) => console.error('[newsletter]', entry);

/**
 * The whole decision, given an already-authenticated user.
 *
 * Returns `{ httpStatus, body }` so the handler stays thin and this can be
 * tested with a stubbed user and fetch.
 */
export async function subscribeAuthenticatedUser({ user, config, fetchImpl = fetch, log = defaultLog }) {
  const email = typeof user?.email === 'string' ? user.email.trim().toLowerCase() : '';
  const emailConfirmed = Boolean(user?.email_confirmed_at);
  const optedIn = user?.user_metadata?.newsletter_opt_in === true;

  if (!optedIn) {
    return { httpStatus: 403, body: { ok: false, status: STATUS.NOT_OPTED_IN } };
  }
  if (!email || !emailConfirmed) {
    return { httpStatus: 403, body: { ok: false, status: STATUS.EMAIL_NOT_CONFIRMED } };
  }

  try {
    const existing = await findContactByEmail({ email, config, fetchImpl });
    if (existing?.unsubscribed === true) {
      return { httpStatus: 200, body: { ok: true, status: STATUS.UNSUBSCRIBED } };
    }

    if (!existing) await createContact({ email, config, fetchImpl });
    // Sent for an existing contact too: if an earlier attempt added the contact
    // but failed here, the retry is what delivers the welcome email.
    await sendSubscribedEvent({ email, userId: user.id, config, fetchImpl });

    return {
      httpStatus: 200,
      body: { ok: true, status: existing ? STATUS.EXISTING_SUBSCRIBED : STATUS.SUBSCRIBED },
    };
  } catch (error) {
    // Status and Resend's message are useful; the key is never part of either.
    if (error instanceof NewsletterProviderError) {
      log({ step: error.step, status: error.status, message: error.providerMessage, userId: user?.id ?? null });
      return { httpStatus: 502, body: { ok: false, status: STATUS.PROVIDER_UNAVAILABLE } };
    }
    throw error;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const { user } = await requireAuthedUser(req);
    const config = getNewsletterConfig();
    const { httpStatus, body } = await subscribeAuthenticatedUser({ user, config });
    return sendJson(res, httpStatus, body);
  } catch (error) {
    return sendError(res, error);
  }
}
