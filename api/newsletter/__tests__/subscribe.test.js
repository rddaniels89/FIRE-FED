/* eslint-env node */
import { describe, expect, it } from 'vitest';
import handler, { STATUS, subscribeAuthenticatedUser } from '../subscribe.js';
import { getNewsletterConfig } from '../_client.js';

const API_KEY = 're_secret_key_DO_NOT_LEAK';

const config = { apiKey: API_KEY };

const optedInUser = {
  id: 'user-1',
  email: 'Fed.Employee@Example.gov',
  email_confirmed_at: '2026-09-10T12:00:00.000Z',
  user_metadata: {
    newsletter_opt_in: true,
    newsletter_opt_in_at: '2026-09-10T11:59:00.000Z',
    newsletter_opt_in_source: 'firefed_signup',
  },
};

/**
 * A scripted fetch. Each call pops the next response and records the request,
 * so a test can assert both what was sent and in what order.
 */
function fakeFetch(script) {
  const calls = [];
  const queue = [...script];
  const impl = async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body ? JSON.parse(init.body) : undefined });
    const next = queue.shift();
    if (!next) throw new Error(`fakeFetch: no scripted response for ${init?.method ?? 'GET'} ${url}`);
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      text: async () => (next.body === undefined ? '' : JSON.stringify(next.body)),
    };
  };
  return { impl, calls };
}

const captureLog = () => {
  const entries = [];
  return { log: (e) => entries.push(e), entries };
};

describe('gating before any network call', () => {
  it('refuses a user who did not opt in, with no side effects', async () => {
    const { impl, calls } = fakeFetch([]);
    const r = await subscribeAuthenticatedUser({
      user: { ...optedInUser, user_metadata: { newsletter_opt_in: false } },
      config,
      fetchImpl: impl,
    });
    expect(r.httpStatus).toBe(403);
    expect(r.body).toEqual({ ok: false, status: STATUS.NOT_OPTED_IN });
    expect(calls).toHaveLength(0);
  });

  it('treats a missing consent record as not opted in', async () => {
    const { impl, calls } = fakeFetch([]);
    const r = await subscribeAuthenticatedUser({ user: { ...optedInUser, user_metadata: {} }, config, fetchImpl: impl });
    expect(r.body.status).toBe(STATUS.NOT_OPTED_IN);
    expect(calls).toHaveLength(0);
  });

  it('refuses an unconfirmed email even with consent', async () => {
    const { impl, calls } = fakeFetch([]);
    const r = await subscribeAuthenticatedUser({
      user: { ...optedInUser, email_confirmed_at: null },
      config,
      fetchImpl: impl,
    });
    expect(r.httpStatus).toBe(403);
    expect(r.body.status).toBe(STATUS.EMAIL_NOT_CONFIRMED);
    expect(calls).toHaveLength(0);
  });
});

describe('a new subscriber', () => {
  it('looks up, creates the contact, then starts the welcome automation', async () => {
    const { impl, calls } = fakeFetch([
      { status: 404, body: { message: 'Contact not found' } },
      { status: 201, body: { object: 'contact', id: 'c_new' } },
      { status: 202, body: { object: 'event', event: 'newsletter.subscribed' } },
    ]);
    const r = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl });

    expect(r).toEqual({ httpStatus: 200, body: { ok: true, status: STATUS.SUBSCRIBED } });
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['GET', 'https://api.resend.com/contacts/fed.employee%40example.gov'],
      ['POST', 'https://api.resend.com/contacts'],
      ['POST', 'https://api.resend.com/events/send'],
    ]);
    // The authenticated email, normalised, and nothing else about the user.
    expect(calls[1].body).toEqual({ email: 'fed.employee@example.gov', unsubscribed: false });
    expect(calls[2].body).toEqual({ event: 'newsletter.subscribed', email: 'fed.employee@example.gov' });
    expect(calls[2].headers['Idempotency-Key']).toBe('newsletter-subscribed-user-1');
  });
});

describe('an existing contact', () => {
  it('is not created again, but still gets the welcome event', async () => {
    const { impl, calls } = fakeFetch([
      { status: 200, body: { id: 'c_1', unsubscribed: false } },
      { status: 202, body: {} },
    ]);
    const r = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl });

    expect(r).toEqual({ httpStatus: 200, body: { ok: true, status: STATUS.EXISTING_SUBSCRIBED } });
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toBe('https://api.resend.com/events/send');
  });

  it('who unsubscribed is left alone', async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body: { id: 'c_1', unsubscribed: true } }]);
    const r = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl });

    expect(r).toEqual({ httpStatus: 200, body: { ok: true, status: STATUS.UNSUBSCRIBED } });
    expect(calls).toHaveLength(1);
  });
});

describe('a retry after the welcome event failed', () => {
  it('reports the failure, then finishes without a second create', async () => {
    const { impl, calls } = fakeFetch([
      { status: 404 },
      { status: 201, body: { id: 'c_1' } },
      { status: 500, body: { message: 'boom' } },
      { status: 200, body: { id: 'c_1', unsubscribed: false } },
      { status: 202, body: {} },
    ]);
    const { log, entries } = captureLog();
    const first = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl, log });
    const second = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl, log });

    expect(first.httpStatus).toBe(502);
    expect(entries[0]).toMatchObject({ step: 'welcome', status: 500 });
    expect(second.body.status).toBe(STATUS.EXISTING_SUBSCRIBED);
    expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/contacts'))).toHaveLength(1);
  });
});

describe('provider failure', () => {
  it('returns 502 with a plain status and logs the step, status and message', async () => {
    const { impl } = fakeFetch([{ status: 503, body: { message: 'Resend is down' } }]);
    const { log, entries } = captureLog();
    const r = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl, log });

    expect(r).toEqual({ httpStatus: 502, body: { ok: false, status: STATUS.PROVIDER_UNAVAILABLE } });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ step: 'lookup', status: 503, message: 'Resend is down', userId: 'user-1' });
  });

  it('never puts the API key in a log entry or the response', async () => {
    const { impl } = fakeFetch([{ status: 500, body: { message: 'boom' } }]);
    const { log, entries } = captureLog();
    const r = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl, log });
    const everything = JSON.stringify({ entries, r });
    expect(everything).not.toContain(API_KEY);
  });

  it('propagates a create failure the same way', async () => {
    const { impl } = fakeFetch([{ status: 404 }, { status: 422, body: { message: 'invalid email' } }]);
    const { log, entries } = captureLog();
    const r = await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl, log });
    expect(r.httpStatus).toBe(502);
    expect(entries[0]).toMatchObject({ step: 'create', status: 422, message: 'invalid email' });
  });
});

describe('the key only ever travels as a bearer header', () => {
  it('sets Authorization on every request', async () => {
    const { impl, calls } = fakeFetch([{ status: 404 }, { status: 201 }, { status: 202 }]);
    await subscribeAuthenticatedUser({ user: optedInUser, config, fetchImpl: impl });
    expect(calls).toHaveLength(3);
    for (const c of calls) expect(c.headers.Authorization).toBe(`Bearer ${API_KEY}`);
  });
});

describe('configuration', () => {
  it('reads the API key', () => {
    expect(getNewsletterConfig({ RESEND_API_KEY: 'k' })).toEqual({ apiKey: 'k' });
  });

  it('fails loudly when it is missing', () => {
    expect(() => getNewsletterConfig({})).toThrow(/RESEND_API_KEY/);
  });
});

describe('the HTTP handler', () => {
  const fakeRes = () => {
    const res = { headers: {}, statusCode: 0, body: '' };
    res.setHeader = (k, v) => { res.headers[k] = v; };
    res.end = (s) => { res.body = s; };
    return res;
  };

  it('is POST-only', async () => {
    const res = fakeRes();
    await handler({ method: 'GET', headers: {} }, res);
    expect(res.statusCode).toBe(405);
    expect(res.headers.Allow).toBe('POST');
  });

  it('rejects a request with no bearer token before touching Resend', async () => {
    const res = fakeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'Missing Authorization header' });
  });
});
