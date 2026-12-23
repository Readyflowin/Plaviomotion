// SEO / link audit for the built site in dist/. Run: npm run audit  (after npm run build)
// Checks every HTML page for: broken internal links and anchors, missing assets, title/description
// length, single <h1>, canonical, robots, JSON-LD validity, image alt text, orphan pages (no inbound
// links), unlinked internal paths written as plain text, and editorial notes left in published copy.
const fs = require('fs');
const path = require('path');

const DIST = path.join(__dirname, '..', 'dist');
const SITE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src/_data/site.json'), 'utf8'));
const ORIGIN = SITE.canonicalOrigin.replace(/\/$/, '');

const pages = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.html')) pages.push(p);
  }
})(DIST);

const routeOf = f => {
  const rel = path.relative(DIST, f).split(path.sep).join('/');
  if (rel === '404.html') return '/404.html';
  return '/' + rel.replace(/index\.html$/, '');
};
const strip = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();

const problems = [];
const warn = (route, msg) => problems.push(`${route}  ${msg}`);
const inbound = {};
const idsByRoute = {};
const htmlByRoute = {};

for (const f of pages) {
  const html = fs.readFileSync(f, 'utf8');
  const r = routeOf(f);
  htmlByRoute[r] = html;
  idsByRoute[r] = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
}

for (const [r, html] of Object.entries(htmlByRoute)) {
  const noindex = /<meta name="robots" content="noindex/.test(html);
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1];
  const canon = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  if (!title) warn(r, 'missing <title>');
  else if (!noindex && (strip(title).length < 25 || strip(title).length > 65)) warn(r, `title length ${strip(title).length}: "${strip(title)}"`);
  if (!desc) warn(r, 'missing meta description');
  else if (!noindex && (desc.length < 70 || desc.length > 165)) warn(r, `description length ${desc.length}`);
  if (!canon) warn(r, 'missing canonical');
  else if (!noindex && canon !== ORIGIN + r) warn(r, `canonical mismatch ${canon}`);
  const h1s = (html.match(/<h1[\s>]/g) || []).length;
  if (h1s !== 1) warn(r, `${h1s} <h1> elements`);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(m[1]); } catch { warn(r, 'invalid JSON-LD'); }
  }
  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt="/.test(m[0])) warn(r, `img without alt: ${m[0].slice(0, 80)}`);

  // heading order: no jumps of more than one level inside <main>
  const main = (html.match(/<main[\s\S]*<\/main>/) || [''])[0];
  let last = 1;
  for (const m of main.matchAll(/<h([1-6])[\s>]/g)) {
    const lv = +m[1];
    if (lv > last + 1) { warn(r, `heading jump h${last} -> h${lv}`); }
    last = lv;
  }

  // links
  for (const m of html.matchAll(/\s(?:href|src|poster|data-src)="([^"]+)"/g)) {
    let u = m[1].replace(/&amp;/g, '&');
    if (/^(https?:|mailto:|tel:|data:|javascript:)/.test(u)) {
      if (u.startsWith(ORIGIN)) u = u.slice(ORIGIN.length) || '/';
      else continue;
    }
    if (u.startsWith('#')) {
      const id = u.slice(1);
      if (id && !idsByRoute[r].has(id)) warn(r, `broken same-page anchor ${u}`);
      continue;
    }
    if (!u.startsWith('/')) { warn(r, `relative URL ${u}`); continue; }
    const [pathPart, hash] = u.split('?')[0].split('#');
    if (/\.[a-z0-9]{2,12}$/i.test(pathPart)) {
      if (!fs.existsSync(path.join(DIST, pathPart))) warn(r, `missing file ${pathPart}`);
      continue;
    }
    const target = pathPart.endsWith('/') ? pathPart : pathPart + '/';
    if (!htmlByRoute[target]) { warn(r, `broken link ${u}`); continue; }
    if (!pathPart.endsWith('/')) warn(r, `link without trailing slash ${u}`);
    if (hash && !idsByRoute[target].has(hash)) warn(r, `broken anchor ${u}`);
    if (target !== r && /\shref=/.test(m[0])) (inbound[target] = inbound[target] || new Set()).add(r);
  }

  // copy hygiene inside <main>
  const text = strip(main.replace(/<script[\s\S]*?<\/script>/g, ''));
  for (const m of text.matchAll(/(?<![\w"=])\/(?:insights|work|services|about|contact|book-a-call)\/[a-z0-9-]*\/?/g)) {
    warn(r, `internal path shown as text, not a link: ${m[0]}`);
  }
  const notes = /(unverified in session|before live link-out|confirm exact single|immediately before publishing|\[CONFIRM|PLACEHOLDER|TODO)/i;
  const n = text.match(notes);
  if (n && !noindex) warn(r, `editorial note in copy: "${n[0]}"`);
}

for (const r of Object.keys(htmlByRoute)) {
  if (r === '/' || r === '/404.html') continue;
  const noindex = /<meta name="robots" content="noindex/.test(htmlByRoute[r]);
  const ins = inbound[r] ? inbound[r].size : 0;
  if (!noindex && ins < 2) warn(r, `only ${ins} inbound internal link(s)`);
}

// sitemap coverage
const sm = fs.readFileSync(path.join(DIST, 'sitemap.xml'), 'utf8');
const smUrls = new Set([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
for (const [r, html] of Object.entries(htmlByRoute)) {
  const noindex = /<meta name="robots" content="noindex/.test(html);
  if (!noindex && r !== '/404.html' && !smUrls.has(ORIGIN + r)) warn(r, 'indexable but not in sitemap.xml');
  if (noindex && smUrls.has(ORIGIN + r)) warn(r, 'noindex page listed in sitemap.xml');
}
for (const f of ['robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt', 'humans.txt', '.well-known/security.txt', 'site.webmanifest', 'feed.xml']) {
  if (!fs.existsSync(path.join(DIST, f))) problems.push(`(site)  missing ${f}`);
}

// videos are served from Cloudflare R2: none may ship with the site, and every one used must be in videos.json
const VIDEOS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src/_data/videos.json'), 'utf8'));
const onR2 = new Set([...Object.values(VIDEOS.hosted).map(n => `${VIDEOS.folder}/${n}`), ...VIDEOS.previews.map(n => `preview/${n}`)]);
for (const f of fs.readdirSync(DIST, { recursive: true })) if (/\.(mp4|mov|webm)$/i.test(f)) problems.push(`(site)  video shipped with the site: ${f}`);
for (const [r, html] of Object.entries(htmlByRoute)) {
  for (const m of html.matchAll(/\/videos\/([a-z0-9-]+\/[a-z0-9-]+)\.mp4/g)) if (!onR2.has(m[1])) warn(r, `video not listed in videos.json: ${m[1]}`);
  for (const m of html.matchAll(/data-(?:watch|video)="([^"]+)"/g)) if (!VIDEOS.hosted[m[1]]) warn(r, `no hosted film for "${m[1]}"`);
  for (const m of html.matchAll(/data-video="([^"]+)"/g)) if (!VIDEOS.previews.includes(m[1])) warn(r, `no autoplay clip for "${m[1]}"`);
}

const inboundReport = Object.keys(htmlByRoute).filter(r => r.startsWith('/insights/') && r !== '/insights/')
  .map(r => [r, inbound[r] ? inbound[r].size : 0]).sort((a, b) => a[1] - b[1]);

console.log(`Pages: ${pages.length}`);
console.log(`Problems: ${problems.length}`);
problems.forEach(p => console.log('  ' + p));
if (process.argv.includes('--inbound')) {
  console.log('\nInbound links per article (fewest first):');
  inboundReport.forEach(([r, n]) => console.log(`  ${String(n).padStart(3)}  ${r}`));
}
process.exitCode = problems.length ? 1 : 0;
