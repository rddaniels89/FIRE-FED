/* eslint-env node */
/**
 * Resend client for the newsletter, server-side only.
 *
 * The API key lives in this process's environment and nowhere else. It is read
 * here, placed on an Authorization header, and never returned, thrown, or
 * logged. Every error this module produces carries Resend's status code and
 * message only.
 *
 * `fetchImpl` is injectable so the behaviour can be tested without the network.
 *
 * https://resend.com/docs/api-reference/introduction
 */

export const RESEND_API_BASE = 'https://api.resend.com';

/**
 * The event that starts the welcome automation. The automation's trigger in the
 * Resend dashboard must use exactly this name.
 */
export const SUBSCRIBED_EVENT = 'newsletter.subscribed';

/** Reads the newsletter settings from the environment. */
export function getNewsletterConfig(env = process.env) {
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) {
    const err = new Error('Missing required env var: RESEND_API_KEY');
    err.statusCode = 500;
    throw err;
  }
  return { apiKey };
}

/** An error carrying only what is safe to surface: Resend's status and text. */
export class NewsletterProviderError extends Error {
  constructor({ step, status, message }) {
    super(`Newsletter ${step} failed (${status}): ${message}`);
    this.name = 'NewsletterProviderError';
    this.step = step;
    this.status = status;
    this.providerMessage = message;
    // The handler maps this to a 502; the browser never sees the detail.
    this.statusCode = 502;
  }
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 300) };
  }
}

async function request({ config, fetchImpl, method, path, body, headers = {} }) {
  const response = await fetchImpl(`${RESEND_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'firefed-newsletter',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = await readBody(response);
  const message = typeof parsed?.message === 'string' ? parsed.message : '';
  return { status: response.status, ok: response.ok, body: parsed, message };
}

/**
 * The contact for an email, or null if Resend has never seen it.
 *
 * 404 is the expected answer for a new subscriber; it is not an error.
 */
export async function findContactByEmail({ email, config, fetchImpl = fetch }) {
  const r = await request({ config, fetchImpl, method: 'GET', path: `/contacts/${encodeURIComponent(email)}` });
  if (r.status === 404) return null;
  if (!r.ok) throw new NewsletterProviderError({ step: 'lookup', status: r.status, message: r.message });
  return r.body;
}

/** Adds a contact. Only the email address is sent. */
export async function createContact({ email, config, fetchImpl = fetch }) {
  const r = await request({
    config,
    fetchImpl,
    method: 'POST',
    path: '/contacts',
    body: { email, unsubscribed: false },
  });
  if (!r.ok) throw new NewsletterProviderError({ step: 'create', status: r.status, message: r.message });
}

/**
 * Starts the welcome automation for a contact.
 *
 * The idempotency key makes Resend answer a repeat within 24 hours from its
 * stored response instead of starting a second run, so a retry or two browser
 * tabs cannot send the welcome email twice.
 */
export async function sendSubscribedEvent({ email, userId, config, fetchImpl = fetch }) {
  const r = await request({
    config,
    fetchImpl,
    method: 'POST',
    path: '/events/send',
    headers: { 'Idempotency-Key': `newsletter-subscribed-${userId}` },
    body: { event: SUBSCRIBED_EVENT, email },
  });
  if (!r.ok) throw new NewsletterProviderError({ step: 'welcome', status: r.status, message: r.message });
}
