// Accessibility check for this tool, run on every pull request and push to main.
//
// Serves this repository as a static site, opens each page listed in
// .github/a11y/pages.json at phone (375px) and desktop (1280px) widths, and
// runs axe-core against WCAG 2.0, 2.1 and 2.2 A and AA rules. Any violation
// fails the check.
//
// Run it yourself:
//   npm install --no-save --no-package-lock --prefix .github/a11y playwright@1 @axe-core/playwright@4
//   .github/a11y/node_modules/.bin/playwright install chromium
//   node .github/a11y/axe-check.mjs
// (The tools install inside .github/a11y, so this repo's own package files are untouched.)
//
// Automated tools catch only some barriers. Disabled people still need to test.
// This file is shared across Nico Meyering's civic tech repos; keep the copies the same.

import { createServer } from 'node:http';
import { readFile, stat, appendFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(HERE, '..', '..');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const WIDTHS = [375, 1280];

let config = { pages: ['/'] };
try {
  config = { ...config, ...JSON.parse(await readFile(join(HERE, 'pages.json'), 'utf8')) };
} catch {
  // No pages.json: check the home page only.
}
// Each page is either "/path" or an object:
//   { "path": "/path",
//     "exclude": ["selector"], "why": "reason",
//     "allow": [{ "rule": "axe-rule-id", "selector": "css selector", "why": "reason" }] }
// "exclude" skips third-party markup this repo can't change (map tiles, embeds).
// "allow" accepts one axe rule on matching elements only, for a documented WCAG
// exception (for example 2.5.8's "equivalent control" exception). Every exclusion
// and allowance needs a reason, and each one is printed in the report.
const pages = config.pages.map((p) => (typeof p === 'string' ? { path: p } : p));
for (const p of pages) {
  const bad = (p.exclude?.length && !p.why) || (p.allow || []).some((a) => !a.rule || !a.selector || !a.why);
  if (bad) {
    console.error(`pages.json: "${p.path}" has an exclude or allow entry without a rule, selector or "why".`);
    process.exit(2);
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json', '.csv': 'text/csv', '.txt': 'text/plain',
};

const server = createServer(async (req, res) => {
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    let file = join(ROOT, path);
    if (!file.startsWith(ROOT)) throw new Error('outside root');
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const rows = [];
let total = 0;

for (const page of pages) {
  for (const width of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const tab = await context.newPage();
    const label = `${page.path} @ ${width}px`;
    try {
      await tab.goto(base + page.path, { waitUntil: 'load', timeout: 60000 });
      await tab.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await tab.waitForTimeout(1500);
      let axe = new AxeBuilder({ page: tab }).withTags(TAGS);
      for (const sel of page.exclude || []) axe = axe.exclude(sel);
      let { violations } = await axe.analyze();
      const notes = [];
      for (const a of page.allow || []) {
        let accepted = 0;
        for (const v of violations.filter((x) => x.id === a.rule)) {
          const keep = [];
          for (const node of v.nodes) {
            const sel = node.target[node.target.length - 1];
            const matches = await tab.evaluate(([s, m]) => !!document.querySelector(s)?.matches(m), [sel, a.selector]).catch(() => false);
            if (matches) accepted += 1; else keep.push(node);
          }
          v.nodes = keep;
        }
        violations = violations.filter((v) => v.nodes.length);
        if (accepted) notes.push(`  (accepted ${accepted} ${a.rule} on ${a.selector}: ${a.why})`);
      }
      const count = violations.reduce((n, v) => n + v.nodes.length, 0);
      total += count;
      rows.push({ label, count, violations });
      console.log(`\n${count ? 'FAIL' : 'PASS'}  ${label}  (${count} issue${count === 1 ? '' : 's'})`);
      for (const v of violations) {
        console.log(`  - ${v.help} [${v.id}, ${v.impact}] x${v.nodes.length}  ${v.helpUrl}`);
        for (const node of v.nodes.slice(0, 5)) {
          const d = node.any?.[0]?.data;
          const colors = d?.fgColor ? `  (text ${d.fgColor} on ${d.bgColor}, ratio ${d.contrastRatio})` : '';
          console.log(`      ${node.target.join(' ')}${colors}`);
        }
      }
      if (page.exclude?.length) console.log(`  (excluded ${page.exclude.join(', ')}: ${page.why})`);
      notes.forEach((n) => console.log(n));
    } catch (err) {
      total += 1;
      rows.push({ label, count: 1, violations: [], error: err.message });
      console.log(`\nERROR ${label}: ${err.message}`);
    }
    await context.close();
  }
}

await browser.close();
server.close();

// A readable summary on the workflow run page.
if (process.env.GITHUB_STEP_SUMMARY) {
  let md = `## Accessibility check (WCAG 2.2 AA, axe-core)\n\n| Page | Result |\n|---|---|\n`;
  for (const r of rows) {
    const what = r.error ? `Error: ${r.error}` : r.count ? `${r.count} issue(s): ${r.violations.map((v) => v.id).join(', ')}` : 'Pass';
    md += `| \`${r.label}\` | ${r.count ? '❌' : '✅'} ${what} |\n`;
  }
  md += `\nAutomated checks catch only some barriers. Disabled people still need to test.\n`;
  await appendFile(process.env.GITHUB_STEP_SUMMARY, md);
}

console.log(`\n${total === 0 ? 'All pages passed.' : `${total} issue(s) found.`}`);
process.exit(total === 0 ? 0 : 1);
