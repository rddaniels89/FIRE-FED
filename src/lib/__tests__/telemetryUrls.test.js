import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('posthog-js', () => ({ default: { init: vi.fn(), capture: vi.fn(), identify: vi.fn(), reset: vi.fn() } }));
vi.mock('@sentry/react', () => ({ init: vi.fn() }));

const posthog = (await import('posthog-js')).default;
const Sentry = await import('@sentry/react');
const { initTelemetry, sanitizePostHogEvent, sanitizeSentryBreadcrumb, sanitizeSentryEvent, trackPageView } =
  await import('../telemetry');

const DETAILS = '?code=abc123&utm_source=news#section=xyz789';

describe('addresses are reported as origin and path only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_POSTHOG_KEY', 'test-key');
    vi.stubEnv('VITE_SENTRY_DSN', 'https://k@example.com/1');
    window.history.replaceState(null, '', `/plan${DETAILS}`);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState(null, '', '/');
  });

  it('page views', () => {
    trackPageView('/plan');
    expect(posthog.capture).toHaveBeenCalledWith('$pageview', {
      $current_url: `${window.location.origin}/plan`,
      path: '/plan',
    });
  });

  it('registers the sanitizers with both services', () => {
    initTelemetry();
    expect(posthog.init.mock.calls[0][1].before_send).toBe(sanitizePostHogEvent);
    expect(Sentry.init.mock.calls[0][0]).toMatchObject({
      beforeSend: sanitizeSentryEvent,
      beforeBreadcrumb: sanitizeSentryBreadcrumb,
    });
  });

  it('turns off screen recording and masks clicked elements in code', async () => {
    vi.resetModules();
    const { initTelemetry: init } = await import('../telemetry');
    init();
    expect(posthog.init.mock.calls[0][1]).toMatchObject({
      disable_session_recording: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
    });
  });

  it('automatic PostHog events, including person properties and nested values', () => {
    const url = `https://app.test/plan${DETAILS}`;
    const out = sanitizePostHogEvent({
      event: '$pageleave',
      properties: { $current_url: url, $session_entry_url: url, utm_source: 'news', nested: [{ attr__href: url }], n: 1 },
      $set: { $current_url: url },
      $set_once: { $initial_current_url: url, $initial_referrer: '$direct' },
    });
    expect(JSON.stringify(out)).not.toMatch(/abc123|xyz789/);
    expect(out.properties).toMatchObject({ $current_url: 'https://app.test/plan', utm_source: 'news', n: 1 });
    expect(out.$set_once.$initial_referrer).toBe('$direct');
    expect(sanitizePostHogEvent(null)).toBeNull();
  });

  it('Sentry requests and breadcrumbs', () => {
    const event = sanitizeSentryEvent({
      message: 'boom',
      request: { url: `https://app.test/x${DETAILS}`, query_string: 'code=abc123', headers: { Referer: `https://app.test/y${DETAILS}` } },
    });
    const crumb = sanitizeSentryBreadcrumb({ category: 'navigation', data: { from: `/x${DETAILS}`, to: '/x' } });
    expect(JSON.stringify([event, crumb])).not.toMatch(/abc123|xyz789/);
    expect(event.request.url).toBe('https://app.test/x');
    expect(crumb.data).toEqual({ from: '/x', to: '/x' });
  });
});
