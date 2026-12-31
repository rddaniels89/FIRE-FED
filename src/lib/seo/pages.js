/**
 * What search engines and link previews see for each public page.
 *
 * Used twice, so the two can never disagree: at build time vite.config.js
 * writes one HTML file per page (plus sitemap.xml) from this list, and in the
 * browser applyPageHead keeps the tab in step as the visitor moves around.
 *
 * Adding a public page means adding it here too. Anything not listed is treated
 * as private: it is served app.html, which carries noindex and no canonical.
 */

export const SITE_URL = 'https://www.firefed.app';

export const DEFAULT_TITLE = 'FireFed — Federal FIRE & Retirement Planning';

export const PUBLIC_PAGES = [
  {
    path: '/',
    title: DEFAULT_TITLE,
    description:
      'Retirement planning built for federal employees. Project your TSP, calculate your FERS pension, and see exactly how far you are from financial independence.',
  },
  {
    path: '/calculators/fers-pension',
    title: 'FERS Pension Calculator — Free, No Account | FireFed',
    description:
      'Estimate your FERS pension from your high-3, years of service and retirement age, with sick leave credit and survivor elections included. No account needed.',
  },
  {
    path: '/calculators/special-retirement-supplement',
    title: 'FERS Special Retirement Supplement Calculator | FireFed',
    description:
      'See whether you qualify for the FERS Special Retirement Supplement (SRS), and estimate what it pays each month between retirement and age 62.',
  },
  {
    path: '/calculators/military-retirement',
    title: 'Military Retirement Calculator: High-36, BRS, Reserve | FireFed',
    description:
      'Estimate active-duty or Guard and Reserve retired pay under Final Pay, High-36, REDUX and BRS, with every step shown. Free, no account needed.',
  },
  {
    path: '/guides',
    title: 'Federal Retirement Guides: FERS Questions Answered | FireFed',
    description:
      'Short answers to common FERS retirement questions, each with a worked example, the official OPM or SSA source, and a free calculator.',
  },
  {
    path: '/guides/retire-at-57-with-29-years',
    title: 'FERS at 57 With 29 Years vs 30: What Changes | FireFed',
    description:
      'On a $100,000 high-3, retiring at 57 with 29 years of service pays $21,750 a year. With 30 it pays $30,000. How MRA+10 works, and the three choices at 29.',
  },
  {
    path: '/guides/fers-supplement-earnings-limit-2027',
    title: 'FERS Supplement Earnings Limit for 2027: $25,560 | FireFed',
    description:
      'A federal retiree can earn $25,560 in 2027 before the FERS supplement is cut. What counts as earnings, when the cut arrives, and what a job costs.',
  },
  {
    path: '/guides/fers-retire-at-61-or-62',
    title: 'FERS at 61 or 62: The 1.1% Pension Rule | FireFed',
    description:
      'Leaving at 62 with 20 or more years raises the FERS rate from 1% to 1.1% for every year served. A worked example of retiring at 61 and at 62.',
  },
  {
    path: '/methodology',
    title: 'How FireFed Calculates Federal Retirement | Methodology',
    description:
      'Where every rule in FireFed comes from, the published examples its FERS, TSP and military calculations are tested against, and what those tests found.',
  },
  {
    path: '/pricing',
    title: 'Pricing: Free and Pro Plans | FireFed',
    description:
      'Every federal rule that changes your number is free. Pro adds scenario comparison, stress tests, household planning and PDF reports.',
  },
  { path: '/legal/terms', title: 'Terms of Service | FireFed', description: 'The terms for using FireFed, an educational retirement planning tool for federal employees.' },
  { path: '/legal/privacy', title: 'Privacy Policy | FireFed', description: 'What FireFed collects, who receives it, and the choices you have about your data.' },
  { path: '/legal/disclaimer', title: 'Disclaimer | FireFed', description: 'FireFed gives educational estimates, not financial, legal or tax advice.' },
];

export function findPublicPage(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PUBLIC_PAGES.find((p) => p.path === path) ?? null;
}

export const canonicalUrl = (page) => `${SITE_URL}${page.path}`;

/** The head tags that differ per page, as [selector attribute, name, value]. */
function metaFor(page) {
  return [
    ['name', 'description', page.description],
    ['property', 'og:title', page.title],
    ['property', 'og:description', page.description],
    ['property', 'og:url', canonicalUrl(page)],
    ['name', 'twitter:title', page.title],
    ['name', 'twitter:description', page.description],
  ];
}

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A silent miss would ship the homepage's tag on every page, which is the bug
// this file exists to prevent, so a missing tag fails the build instead.
function replaceOnce(html, pattern, replacement) {
  if (!pattern.test(html)) throw new Error(`index.html has no match for ${pattern}`);
  return html.replace(pattern, () => replacement);
}

const CANONICAL = /<link\s+rel="canonical"[^>]*>/;

/** index.html rewritten for one public page. */
export function renderPageHtml(html, page) {
  let out = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(page.title)}</title>`);
  out = replaceOnce(out, CANONICAL, `<link rel="canonical" href="${canonicalUrl(page)}" />`);
  for (const [attr, key, value] of metaFor(page)) {
    out = replaceOnce(
      out,
      new RegExp(`<meta\\s+${attr}="${key}"[^>]*>`),
      `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`,
    );
  }
  return out;
}

/** index.html for every address that is not a public page: sign-in and the app. */
export function renderPrivateHtml(html) {
  return replaceOnce(html, CANONICAL, '<meta name="robots" content="noindex" />');
}

export function renderSitemap() {
  const urls = PUBLIC_PAGES.map((p) => `  <url><loc>${canonicalUrl(p)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function upsert(doc, selector, tag, attrs) {
  let el = doc.head.querySelector(selector);
  if (!el) {
    el = doc.createElement(tag);
    doc.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
}

/** Bring the live document's head in line with the current address. */
export function applyPageHead(pathname, doc = document) {
  const page = findPublicPage(pathname);
  doc.title = page?.title ?? DEFAULT_TITLE;

  if (!page) {
    doc.head.querySelector('link[rel="canonical"]')?.remove();
    upsert(doc, 'meta[name="robots"]', 'meta', { name: 'robots', content: 'noindex' });
    return;
  }

  doc.head.querySelector('meta[name="robots"]')?.remove();
  upsert(doc, 'link[rel="canonical"]', 'link', { rel: 'canonical', href: canonicalUrl(page) });
  for (const [attr, key, value] of metaFor(page)) {
    upsert(doc, `meta[${attr}="${key}"]`, 'meta', { [attr]: key, content: value });
  }
}
