/**
 * Build-time prerender: renders the React tree to static HTML so the page is
 * complete (and crawlable) before any JavaScript runs. The client bundle then
 * hydrates it. Also injects font preloads and the absolute site URL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientDir = path.join(root, 'dist/client');
const serverEntry = path.join(root, 'dist/server/entry-server.js');

// SITE_URL wins; on Vercel, fall back to the project's production domain.
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '';
const siteUrl = (process.env.SITE_URL || vercelUrl || 'https://dazuvo.com').replace(/\/$/, '');

const { render } = await import(pathToFileURL(serverEntry).href);
const appHtml = render();

let html = fs.readFileSync(path.join(clientDir, 'index.html'), 'utf8');

// Preload the two critical latin font files (display + body).
const assets = fs.readdirSync(path.join(clientDir, 'assets'));
const critical = assets.filter(
  (f) => /^funnel-display-latin-wght-normal.*\.woff2$/.test(f) || /^instrument-sans-latin-wght-normal.*\.woff2$/.test(f),
);
const preloads = critical
  .map((f) => `<link rel="preload" href="/assets/${f}" as="font" type="font/woff2" crossorigin />`)
  .join('\n    ');

html = html
  .replace('<!--app-html-->', appHtml)
  .replace('<!--preload-fonts-->', preloads)
  .replaceAll('%SITE_URL%', siteUrl);

fs.writeFileSync(path.join(clientDir, 'index.html'), html);
console.log(`Prerendered index.html (${(appHtml.length / 1024).toFixed(1)} KiB of markup, ${critical.length} font preloads, site ${siteUrl})`);
