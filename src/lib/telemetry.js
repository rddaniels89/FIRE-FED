import * as Sentry from '@sentry/react';
import posthog from 'posthog-js';

let telemetryInitialized = false;

/** An address without its query string or fragment: origin and path only. */
export function stripUrlDetails(value) {
  return typeof value === 'string' ? value.replace(/[?#].*$/s, '') : value;
}

const LOOKS_LIKE_URL = /^[a-z][a-z\d+.-]*:\/\//i;

/** Trims every address found in an event payload, however deeply it is nested. */
function stripUrlsDeep(value) {
  if (typeof value === 'string') return LOOKS_LIKE_URL.test(value) ? stripUrlDetails(value) : value;
  if (Array.isArray(value)) return value.map(stripUrlsDeep);
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, stripUrlsDeep(entry)]));
  }
  return value;
}

/**
 * PostHog attaches the page address to every event it sends, including the
 * automatic ones, so the trimming happens at the last step before sending
 * rather than at each call site. Campaign tags survive: PostHog records utm_*
 * as properties of their own.
 */
export function sanitizePostHogEvent(event) {
  if (!event) return event;
  const out = { ...event };
  for (const key of ['properties', '$set', '$set_once']) {
    if (out[key]) out[key] = stripUrlsDeep(out[key]);
  }
  return out;
}

/** Navigation breadcrumbs carry relative addresses, so they are trimmed by key. */
export function sanitizeSentryBreadcrumb(breadcrumb) {
  if (!breadcrumb?.data) return breadcrumb;
  const data = { ...breadcrumb.data };
  for (const key of ['url', 'from', 'to']) {
    if (key in data) data[key] = stripUrlDetails(data[key]);
  }
  return { ...breadcrumb, data };
}

export function sanitizeSentryEvent(event) {
  if (!event?.request) return event;
  const { query_string: _query, ...request } = event.request;
  const headers = request.headers?.Referer
    ? { ...request.headers, Referer: stripUrlDetails(request.headers.Referer) }
    : request.headers;
  return { ...event, request: { ...request, url: stripUrlDetails(request.url), ...(headers ? { headers } : {}) } };
}

export function initTelemetry() {
  if (telemetryInitialized) return;
  telemetryInitialized = true;

  const sentryDsn = import.meta.env.VITE_SENTRY_DSN;
  if (sentryDsn) {
    Sentry.init({
      dsn: sentryDsn,
      environment: import.meta.env.MODE,
      beforeSend: sanitizeSentryEvent,
      beforeBreadcrumb: sanitizeSentryBreadcrumb,
    });
  }

  const posthogKey = import.meta.env.VITE_POSTHOG_KEY;
  if (posthogKey) {
    posthog.init(posthogKey, {
      api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://app.posthog.com',
      capture_pageview: false,
      capture_pageleave: true,
      before_send: sanitizePostHogEvent,
      // Plan pages show salaries, pensions and balances. Neither the screen nor
      // the text and attributes of a clicked element (scenario names, amounts)
      // is collected, whatever the PostHog project settings say. The privacy
      // policy states this.
      disable_session_recording: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
    });
  }
}

/**
 * Sends an error a user has already been shown (or would never see) to Sentry.
 *
 * Reserved for failures that matter to the business rather than every caught
 * exception: a cloud save that did not land is the canonical case, because it
 * is exactly the failure that went unreported for eight months.
 */
export function reportError(error, { tags = {}, extra = {} } = {}) {
  try {
    if (!import.meta.env.VITE_SENTRY_DSN) return;
    Sentry.withScope((scope) => {
      for (const [k, v] of Object.entries(tags)) scope.setTag(k, String(v));
      for (const [k, v] of Object.entries(extra)) scope.setExtra(k, v);
      Sentry.captureException(error instanceof Error ? error : new Error(String(error?.message ?? error)));
    });
  } catch {
    // swallow
  }
}

/**
 * Property keys an event may carry. Anything else is dropped before it leaves
 * the browser: no dollar amounts, grades, service dates, ratings, points,
 * health-plan choices, or free text ever reach analytics (spec §11.3, §20.19).
 */
export const TELEMETRY_ALLOWED_KEYS = Object.freeze([
  'calculator', 'engaged', 'target', 'placement', 'path', 'status', 'mode', 'reason', 'code', 'operation',
  'count', 'limit', 'importedCount', 'skippedCount', 'selectedCount', 'simulations', 'fromAge', 'toAge',
  'includeCharts', 'detailLevel', 'plan', 'preset', 'kind', 'id', 'http_status', 'email_domain', 'message',
  'feature', 'section', 'screen', 'ruleId', 'a',
]);

const SENSITIVE_KEY = /amount|balance|pay\b|salary|grade|date|rating|points|premium|dollar|value|income|gross|net|disability|va|tsp|coverage|branch|component|system|dob|birth|ssn|name|email$|address|unit|location/i;
const LOOKS_LIKE_DATE = /^\d{4}-\d{2}(-\d{2})?$/;

/** The properties an event may carry, and nothing else. Exported for the redaction test. */
export function sanitizeTelemetryProperties(properties = {}) {
  const out = {};
  for (const [key, value] of Object.entries(properties ?? {})) {
    if (!TELEMETRY_ALLOWED_KEYS.includes(key)) continue;
    if (SENSITIVE_KEY.test(key)) continue;
    if (value === null || value === undefined) {
      out[key] = value;
      continue;
    }
    if (typeof value === 'boolean') {
      out[key] = value;
      continue;
    }
    if (typeof value === 'number') {
      // Counts and ages only; anything that could be a dollar figure is dropped.
      if (Number.isFinite(value) && Math.abs(value) <= 10000) out[key] = value;
      continue;
    }
    if (typeof value === 'string') {
      if (LOOKS_LIKE_DATE.test(value) || value.length > 80) continue;
      out[key] = value;
      continue;
    }
    // Objects and arrays are never sent.
  }
  return out;
}

export function trackEvent(eventName, properties = {}) {
  try {
    if (import.meta.env.VITE_POSTHOG_KEY) {
      posthog.capture(eventName, sanitizeTelemetryProperties(properties));
    }
  } catch {
    // swallow
  }
}

/**
 * Automatic pageviews are off because PostHog's default only fires on a full
 * page load, and this is a single-page app: every route change after the first
 * would be invisible. Routing calls this instead.
 *
 * Only the origin and path are reported.
 */
export function trackPageView(path) {
  try {
    if (import.meta.env.VITE_POSTHOG_KEY) {
      posthog.capture('$pageview', {
        $current_url: `${window.location.origin}${stripUrlDetails(path)}`,
        path: stripUrlDetails(path),
      });
    }
  } catch {
    // swallow
  }
}

/**
 * Ties the anonymous visitor to the account they just signed into.
 *
 * Without this, someone who lands, uses a calculator, then signs up and pays is
 * two unrelated people in the data — and the funnel this exists to measure
 * cannot be assembled at all.
 *
 * Only the user id is sent. Email and anything else identifying stays out; this
 * is a tool people put their salary and retirement plans into.
 */
export function identifyUser(userId) {
  try {
    if (import.meta.env.VITE_POSTHOG_KEY && userId) {
      posthog.identify(String(userId));
    }
  } catch {
    // swallow
  }
}

/** Called on sign-out so a shared machine does not merge two people. */
export function resetIdentity() {
  try {
    if (import.meta.env.VITE_POSTHOG_KEY) {
      posthog.reset();
    }
  } catch {
    // swallow
  }
}


