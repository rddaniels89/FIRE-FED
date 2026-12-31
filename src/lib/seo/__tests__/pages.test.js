import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_PAGES,
  applyPageHead,
  canonicalUrl,
  findPublicPage,
  renderPageHtml,
  renderPrivateHtml,
  renderSitemap,
} from '../pages';

const read = (...p) => readFileSync(join(process.cwd(), ...p), 'utf8');
const indexHtml = read('index.html');
const parse = (html) => new DOMParser().parseFromString(html, 'text/html');
const canonicals = (doc) => [...doc.querySelectorAll('link[rel="canonical"]')].map((l) => l.getAttribute('href'));
const meta = (doc, sel) => doc.querySelector(sel)?.getAttribute('content');

describe('public page metadata', () => {
  it('gives every page its own title and description', () => {
    for (const key of ['path', 'title', 'description']) {
      expect(new Set(PUBLIC_PAGES.map((p) => p[key])).size).toBe(PUBLIC_PAGES.length);
    }
  });

  it('covers every signed-out route in App.jsx', () => {
    const app = read('src', 'App.jsx');
    const block = app.slice(app.indexOf('<Route element={<PublicLayout />}>'));
    const routes = [...block.matchAll(/<Route\s+path="([^"*]+)"\s+element=\{<(\w+)/g)]
      .filter(([, , component]) => component !== 'Navigate')
      .map(([, path]) => path)
      // One route serves every guide; guides.test.jsx checks each has its text.
      .flatMap((path) =>
        path === '/guides/:slug' ? PUBLIC_PAGES.map((p) => p.path).filter((p) => p.startsWith('/guides/')) : [path]
      );
    expect(routes.sort()).toEqual(PUBLIC_PAGES.map((p) => p.path).sort());
  });

  it.each(PUBLIC_PAGES)('writes HTML for $path that names itself, not the homepage', (page) => {
    const doc = parse(renderPageHtml(indexHtml, page));
    expect(doc.title).toBe(page.title);
    expect(canonicals(doc)).toEqual([canonicalUrl(page)]);
    expect(meta(doc, 'meta[property="og:url"]')).toBe(canonicalUrl(page));
    expect(meta(doc, 'meta[name="description"]')).toBe(page.description);
    expect(meta(doc, 'meta[name="robots"]')).toBeUndefined();
  });

  it('keeps the app and sign-in out of search', () => {
    const doc = parse(renderPrivateHtml(indexHtml));
    expect(canonicals(doc)).toEqual([]);
    expect(meta(doc, 'meta[name="robots"]')).toBe('noindex');
  });

  it('fails the build when index.html loses a tag', () => {
    expect(() => renderPageHtml('<html></html>', PUBLIC_PAGES[0])).toThrow();
  });

  it('lists every page in the sitemap that robots.txt points to', () => {
    const xml = renderSitemap();
    for (const page of PUBLIC_PAGES) expect(xml).toContain(`<loc>${canonicalUrl(page)}</loc>`);
    expect(read('public', 'robots.txt')).toContain('Sitemap: https://www.firefed.app/sitemap.xml');
  });

  it('serves the noindex page for unknown addresses', () => {
    const { rewrites } = JSON.parse(read('vercel.json'));
    expect(rewrites).toEqual([{ source: '/(.*)', destination: '/app.html' }]);
  });
});

describe('applyPageHead', () => {
  it('follows the visitor between public and private pages', () => {
    const doc = parse(indexHtml);
    const fers = findPublicPage('/calculators/fers-pension/');

    applyPageHead(fers.path, doc);
    expect(doc.title).toBe(fers.title);
    expect(canonicals(doc)).toEqual([canonicalUrl(fers)]);

    applyPageHead('/plan', doc);
    expect(canonicals(doc)).toEqual([]);
    expect(meta(doc, 'meta[name="robots"]')).toBe('noindex');

    applyPageHead('/pricing', doc);
    expect(canonicals(doc)).toEqual(['https://www.firefed.app/pricing']);
    expect(meta(doc, 'meta[name="robots"]')).toBeUndefined();
  });
});
