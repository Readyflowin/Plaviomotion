// Zero-dependency static site builder for Plavio Motion
// Compiles src/_data + src/content + hardened homepage into an isolated dist/ folder.
// NEVER touches or copies scripts/, package.json, .git, or dev files into dist/.
// The browser script lives at assets/js/main.js (copied with assets/). Do not put app.js, index.js or
// server.js at the project root: Vercel treats those names as a Node server entrypoint.

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const SITE = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/_data/site.json'), 'utf8'));
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/_data/categories.json'), 'utf8'));
const FAQS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/_data/faqs.json'), 'utf8'));
const PROJECTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/work/projects.json'), 'utf8'));
const SERVICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/content/services/services.json'), 'utf8'));

const ORIGIN = SITE.canonicalOrigin.replace(/\/$/, '');

// Videos hosted on Cloudflare R2 (src/_data/videos.json). Only the public address is used here, never a key.
const VIDEOS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/_data/videos.json'), 'utf8'));
const VIDEO_BASE = VIDEOS.publicBaseUrl.replace(/\/$/, '');
if ((!/^https:\/\/[^/]+$/.test(VIDEO_BASE) || /r2\.cloudflarestorage\.com/.test(VIDEO_BASE))) {
  throw new Error('videos.json publicBaseUrl must be the public https address of the bucket, not the private S3 endpoint.');
}
// "/assets/video/full|preview/<name>.mp4" -> its R2 address. The build stops if a video is not listed there.
const hostVideos = str => str.replace(/\/assets\/video\/(full|preview)\/([a-z0-9-]+)\.mp4/g, (m, kind, name) => {
  const file = kind === 'full' ? VIDEOS.hosted[name] : VIDEOS.previews.includes(name) && name;
  if (!file) throw new Error(`${m} is not listed in src/_data/videos.json`);
  return `${VIDEO_BASE}/videos/${kind === 'full' ? VIDEOS.folder : 'preview'}/${file}.mp4`;
});
// `listed: false` keeps a film's data here but takes it off the site (redirect any old page in vercel.json).
const LISTED = PROJECTS.filter(p => p.listed !== false);
for (const p of PROJECTS) p.videoSrc = hostVideos(p.videoSrc);

// Guard: this is a static site. Root (or src/) files named app/index/server.{js,ts,...} are picked up by
// Vercel's zero-config backend detection and run as a serverless function, which crashes on `window`.
for (const dir of ['', 'src']) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) continue;
  const clash = fs.readdirSync(abs).filter(f => /^(app|index|server)\.(c|m)?(j|t)s$/.test(f));
  if (clash.length) throw new Error(`Rename ${clash.map(f => path.join(dir, f)).join(', ')}: Vercel would deploy it as a server entrypoint.`);
}
const YEAR = 2026;
const ROBOTS_INDEX = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
const ROBOTS_NOINDEX = 'noindex, follow';

// Load all 25 insights articles
const insightsDir = path.join(ROOT, 'src/content/insights');
const INSIGHTS = fs.readdirSync(insightsDir)
  .filter(f => f.endsWith('.json'))
  .map(f => {
    const meta = JSON.parse(fs.readFileSync(path.join(insightsDir, f), 'utf8'));
    const md = fs.readFileSync(path.join(insightsDir, f.replace(/\.json$/, '.md')), 'utf8');
    return { ...meta, md };
  })
  .sort((a, b) => a.rank - b.rank);

// Extract exact existing logo SVG verbatim from baseline index.html
const baselineHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const logoSvgMatch = baselineHtml.match(/<svg class="pm-logo"[\s\S]*?<\/svg>/);
if (!logoSvgMatch) throw new Error('Could not extract .pm-logo SVG from index.html');
const LOGO_SVG = logoSvgMatch[0];

// Content-hash cache busting for CSS/JS so browsers never keep a stale copy after an edit
const VER = Object.fromEntries(['styles.css', 'pages.css', 'assets/js/main.js'].map(f => [f,
  require('crypto').createHash('md5').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 8)]));

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const absUrl = p => /^https:\/\//.test(p) ? p : ORIGIN + (p.startsWith('/') ? p : '/' + p);

// Minimal, safe Markdown -> semantic HTML parser (headings, GFM tables, lists, blockquotes, hr, inline)
function renderMarkdown(md) {
  const linkedPaths = new Set();
  const toc = [];
  // Drop a leading horizontal rule (front-matter remnant) so articles don't open with a divider
  const lines = md.replace(/\r\n/g, '\n').replace(/^\s*---+\s*\n/, '').split('\n');
  const inline = txt => {
    let out = esc(txt);
    // A bare URL in backticks (sources lists) becomes a real external link; other code stays code
    out = out.replace(/`(https?:\/\/[^`\s]+)`/g, (_, u) => `<a href="${u}" target="_blank" rel="noopener">${u.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a>`);
    out = out.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
    out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
      const cleanHref = href.replace(/&amp;/g, '&');
      const isExt = /^https?:\/\//.test(cleanHref) && !cleanHref.startsWith(ORIGIN);
      if (!isExt) linkedPaths.add(cleanHref.replace(ORIGIN, '').split('#')[0]);
      return `<a href="${esc(cleanHref)}"${isExt ? ' target="_blank" rel="noopener"' : ''}>${label}</a>`;
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return out;
  };
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (!ln.trim()) { i++; continue; }
    // Horizontal rule
    if (/^---+\s*$/.test(ln)) { blocks.push('<hr />'); i++; continue; }
    // Heading (H2–H4 only inside article body; single H1 lives in hero!)
    const hm = ln.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      const lv = Math.max(2, hm[1].length);
      const rawText = hm[2].replace(/\*/g, '').replace(/`/g, '').trim();
      const id = slugify(rawText);
      if (lv === 2) toc.push({ id, text: rawText });
      blocks.push(`<h${lv} id="${id}">${inline(hm[2])}</h${lv}>`);
      i++; continue;
    }
    // Blockquote
    if (ln.startsWith('>')) {
      const qLines = [];
      while (i < lines.length && lines[i].startsWith('>')) { qLines.push(lines[i].replace(/^>\s?/, '')); i++; }
      blocks.push(`<blockquote><p>${inline(qLines.join(' ').trim())}</p></blockquote>`);
      continue;
    }
    // GFM Table
    if (ln.includes('|') && i + 1 < lines.length && /^\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])) {
      const parseRow = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const head = parseRow(ln);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        bodyRows.push(parseRow(lines[i])); i++;
      }
      blocks.push(
        `<div class="pm-table-wrap"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${bodyRows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      );
      continue;
    }
    // Unordered list (incl. task checkboxes)
    if (/^[-*]\s+/.test(ln)) {
      const items = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        let item = lines[i].replace(/^[-*]\s+/, '');
        item = item.replace(/^\[ \]\s*/, '☐ ').replace(/^\[x\]\s*/i, '☑ ');
        items.push(`<li>${inline(item)}</li>`);
        i++;
      }
      blocks.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    // Ordered list (with optional indented "- " sub-items)
    if (/^\d+\.\s+/.test(ln)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        let item = inline(lines[i].replace(/^\d+\.\s+/, ''));
        i++;
        const sub = [];
        while (i < lines.length && /^\s{2,}[-*]\s+/.test(lines[i])) {
          sub.push(`<li>${inline(lines[i].replace(/^\s+[-*]\s+/, ''))}</li>`);
          i++;
        }
        if (sub.length) item += `<ul>${sub.join('')}</ul>`;
        items.push(`<li>${item}</li>`);
      }
      blocks.push(`<ol>${items.join('')}</ol>`);
      continue;
    }
    // Paragraph
    const pLines = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|>|---+\s*$|[-*]\s+|\d+\.\s+)/.test(lines[i]) && !(lines[i].includes('|') && i + 1 < lines.length && /^\|?[\s:\-|]+\|/.test(lines[i + 1]))) {
      pLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p>${inline(pLines.join(' '))}</p>`);
  }
  return { html: blocks.join('\n'), toc, linkedPaths };
}

// Plain-text copy of an article's Markdown with absolute links, for llms-full.txt and /insights/<slug>.md
function mdForMachines(md) {
  return md.replace(/\r\n/g, '\n').replace(/^\s*---+\s*\n/, '').trim()
    .replace(/\]\((\/[^)]*)\)/g, (_, p) => `](${ORIGIN}${p})`);
}

const fmtDate = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const wordCount = md => md.replace(/[#*`>|\-\[\]()]/g, ' ').split(/\s+/).filter(Boolean).length;

// Which commercial page each article should hand readers to (keeps service pages well linked)
const ARTICLE_SERVICE = {
  'saas-explainer-video-vs-product-demo': 'saas-explainer-videos',
  'saas-explainer-video-cost-2027': 'saas-explainer-videos',
  'why-saas-product-demo-isnt-converting': 'saas-explainer-videos',
  'types-of-saas-marketing-videos': 'saas-explainer-videos',
  'marketing-complex-ai-saas-products': 'saas-explainer-videos',
  'saas-features-vs-outcomes-messaging': 'saas-explainer-videos',
  'how-to-choose-saas-video-agency': 'saas-explainer-videos',
  'ai-saas-vs-traditional-saas': 'saas-explainer-videos',
  'saas-feature-launch-content-checklist': 'product-launch-videos',
  'how-to-launch-a-saas': 'product-launch-videos',
  'turn-one-saas-feature-into-a-month-of-content': 'product-launch-videos',
  'should-you-build-a-saas-2027': 'product-launch-videos',
  'validate-a-saas-idea': 'product-launch-videos',
  'saas-business-opportunities-2027': 'product-launch-videos',
  'best-ai-saas-builders-2027': 'product-launch-videos'
  // everything else -> content-partnership
};

// Reusable chrome
function headHtml({ title, description, canonicalPath, robots = ROBOTS_INDEX, ogType = 'website', ogImage = SITE.defaultOgImage, ogAlt, publishedTime, modifiedTime, jsonLd = [], extraCss = true, isHome = false, author, alternateMd }) {
  const canon = absUrl(canonicalPath);
  const ogAbs = absUrl(ogImage);
  const schemaTags = jsonLd.map(obj => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`).join('\n');
  const pmConfig = JSON.stringify({
    videos: { base: `${VIDEO_BASE}/videos`, folder: VIDEOS.folder, hosted: VIDEOS.hosted },
    formEndpoint: SITE.formEndpoint,
    contactEmail: SITE.contactEmail,
    bookingUrl: SITE.bookingUrl
  });
  return `<!DOCTYPE html>
<html lang="en"${isHome ? ' class="intro-on"' : ''}>
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta name="robots" content="${esc(robots)}" />
<meta name="theme-color" content="${esc(SITE.themeColor)}" />
<link rel="canonical" href="${esc(canon)}" />
<meta property="og:type" content="${esc(ogType)}" />
<meta property="og:site_name" content="${esc(SITE.name)}" />
<meta property="og:locale" content="${esc(SITE.locale)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(canon)}" />
<meta property="og:image" content="${esc(ogAbs)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(ogAlt || title)}" />
${publishedTime ? `<meta property="article:published_time" content="${esc(publishedTime)}" />\n` : ''}${modifiedTime ? `<meta property="article:modified_time" content="${esc(modifiedTime)}" />\n` : ''}<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(ogAbs)}" />
${author ? `<meta name="author" content="${esc(author)}" />\n` : ''}<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />
<link rel="alternate" type="application/rss+xml" title="${esc(SITE.name)} Insights" href="/feed.xml" />
${alternateMd ? `<link rel="alternate" type="text/markdown" title="Markdown version" href="${esc(alternateMd)}" />\n` : ''}<link rel="preconnect" href="https://api.fontshare.com" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="preconnect" href="https://cdn.fontshare.com" crossorigin />
<link rel="preconnect" href="https://unpkg.com" />\n<link rel="preconnect" href="${VIDEO_BASE}" />
<link href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap" rel="stylesheet" />
${isHome ? '<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400&display=swap" rel="stylesheet" />\n<link rel="preload" as="image" href="/assets/posters/reel.webp" />\n' : ''}<link rel="stylesheet" href="/styles.css?v=${VER['styles.css']}" />
${extraCss ? `<link rel="stylesheet" href="/pages.css?v=${VER['pages.css']}" />\n` : ''}<noscript><style>.intro,.intro-skip-btn{display:none}html.intro-on .brand,html.intro-on .nav>*{opacity:1!important;transform:none!important}[data-reveal],.lines .ln>span{opacity:1!important;transform:none!important}html.intro-on body{overflow:auto}</style></noscript>
<script>window.PM_CONFIG=${pmConfig};</script>
${schemaTags}
</head>`;
}

function headerHtml(theme = 'light', isHome = false) {
  return `${isHome ? '<div class="intro" id="intro" aria-hidden="true"><div class="intro-glow"></div></div>\n<button class="intro-skip-btn" id="introSkipBtn" type="button">Skip intro</button>\n' : ''}<a class="skip" href="#main">Skip to content</a>
<header class="nav" id="nav" data-theme="${theme}">
  <a href="/" class="brand" aria-label="Plavio Motion — home">
    ${LOGO_SVG}
  </a>
  <nav class="nav-links" aria-label="Primary">
    <a href="/work/">Work</a>
    <a href="/services/">Services</a>
    <a href="/insights/">Insights</a>
    <a href="/about/">About</a>
    <a href="/contact/">Contact</a>
  </nav>
  <a class="btn-pill" href="/book-a-call/">Book a call</a>
  <button class="menu-btn" id="menuBtn" aria-expanded="false" aria-controls="mobileMenu"><span></span><span></span><span class="sr">Menu</span></button>
</header>
<div class="mobile-menu" id="mobileMenu" hidden>
  <a href="/work/">Work</a><a href="/services/">Services</a><a href="/insights/">Insights</a><a href="/about/">About</a><a href="/contact/">Contact</a><a href="/book-a-call/" class="btn-orange">Book a call</a>
</div>`;
}

// Shown under every film. The button opens the short form, which then links to the full-quality folder.
const QUALITY_NOTE = SITE.finalQualityUrl
  ? '<p class="q-note">This is not the final quality. To see the final quality, <button type="button" data-quality>click here</button></p>' : '';
const QUALITY_DIALOG = !SITE.finalQualityUrl ? '' : `<dialog class="quality" id="quality" aria-labelledby="qualityTitle">
  <div class="quality-card" data-lenis-prevent>
    <button type="button" class="quality-close" id="qualityClose" aria-label="Close">✕</button>
    <form id="qualityForm" novalidate>
      <h2 id="qualityTitle">See the <b>final quality</b></h2>
      <p>Films here are compressed so they load fast. Tell us who's watching and we'll open the full-quality versions.</p>
      <div class="field-row">
        <label>Name <em>*</em><input name="name" required autocomplete="name" placeholder="Jordan Lee" /></label>
        <label>Email <em>*</em><input name="email" required type="email" autocomplete="email" placeholder="jordan@company.com" /></label>
      </div>
      <label>Website<input name="website" autocomplete="url" inputmode="url" placeholder="company.com" /></label>
      <fieldset class="needs">
        <legend>What brings you here? <em>*</em></legend>
        <label><input type="radio" name="intent" value="Just checking" /><span>Just checking</span></label>
        <label><input type="radio" name="intent" value="Need a video" /><span>I need a video</span></label>
        <label><input type="radio" name="intent" value="Need ongoing content" /><span>I need ongoing content</span></label>
        <label><input type="radio" name="intent" value="Something else" /><span>Something else</span></label>
      </fieldset>
      <div class="hp-field" aria-hidden="true"><label>Leave blank<input name="fax_number" tabindex="-1" autocomplete="off" /></label></div>
      <button class="btn-orange" type="submit">Continue</button>
      <p class="quality-err" role="alert"></p>
      <p class="quality-small">How we handle your details: <a href="/privacy/">privacy</a>.</p>
    </form>
    <div class="quality-done" id="qualityDone" tabindex="-1" hidden>
      <h2>Ready <b>to watch</b></h2>
      <p>The full-quality films are in our Google Drive folder. It opens in a new tab.</p>
      <a class="btn-orange" href="${esc(SITE.finalQualityUrl)}" target="_blank" rel="noopener">See the final quality <span aria-hidden="true">↗</span></a>
    </div>
  </div>
</dialog>`;

function footerHtml() {
  return `<footer class="footer" id="footer" data-theme="dark">
  <div class="footer-cta wrap">
    <h2>You built it.<br /><b>Let's make sure they get it.</b></h2>
    <p>Tell us what you're launching, who it's for, and what's not landing yet. <br />We'll come back with how we'd approach it.</p>
    <a href="/book-a-call/" class="btn-orange">Book an intro call</a>
  </div>
  <div class="foot-cards wrap">
    <div class="fc fc-brand">
      <svg viewBox="0 0 300 205" class="mark-only" aria-hidden="true"></svg>
      <p>Strategic video content for US-based B2B SaaS and AI companies — from research and scripts to motion and distribution.</p>
    </div>
    <div class="fc"><b>Explore</b><ul><li><a href="/">Home</a></li><li><a href="/work/">Selected work</a></li><li><a href="/insights/">Insights</a></li><li><a href="/about/">About</a></li><li><a href="/#process">Process</a></li><li><a href="/#faq">FAQ</a></li></ul></div>
    <div class="fc"><b>Services</b><ul><li><a href="/services/">All services</a></li><li><a href="/services/saas-explainer-videos/">Explainers &amp; demos</a></li><li><a href="/services/product-launch-videos/">Launch videos</a></li><li><a href="/services/content-partnership/">Content partnerships</a></li></ul></div>
    <div class="fc fc-contact"><b>Contact</b><ul id="contactLinks"><li><a href="/contact/">Send an inquiry</a></li><li><a href="/book-a-call/">Book a call</a></li></ul></div>
  </div>
  <div class="foot-bottom wrap">
    <span>© <span id="year">${YEAR}</span> Plavio Motion</span>
    <span class="foot-meta"><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a></span>
    <span class="foot-note">Films are independent work, not commissioned by the brands shown. All trademarks belong to their owners.</span>
  </div>
  <div class="mega" aria-hidden="true">
    <div class="mega-grid"></div>
    <svg class="mega-word" viewBox="335 40 680 112"></svg>
  </div>
</footer>
<dialog class="player" id="player" aria-label="Video player">
  <div class="player-inner">
    <video id="playerVideo" controls playsinline preload="none"></video>
    <div class="player-bar"><span id="playerTitle"></span><button type="button" id="playerClose" aria-label="Close player">Close ✕</button></div>
    ${QUALITY_NOTE}
  </div>
</dialog>
${QUALITY_DIALOG}
<script id="lenisJs" src="https://unpkg.com/lenis@1.1.13/dist/lenis.min.js" async></script>
<script src="/assets/js/main.js?v=${VER['assets/js/main.js']}" defer></script>
</body>
</html>`;
}

function breadcrumbs(items) {
  return {
    html: `<nav aria-label="Breadcrumb"><ol class="pm-crumb">${items.map((it, i) => i === items.length - 1 ? `<li aria-current="page">${esc(it.name)}</li>` : `<li><a href="${esc(it.path)}">${esc(it.name)}</a></li>`).join('')}</ol></nav>`,
    ld: {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map((it, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: it.name,
        item: absUrl(it.path)
      }))
    }
  };
}

function orgNode() {
  const node = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORIGIN + '/#organization',
    name: SITE.name,
    url: ORIGIN + '/',
    description: SITE.description,
    logo: absUrl('/favicon.svg')
  };
  if (SITE.socialProfiles.length) node.sameAs = SITE.socialProfiles;
  if (SITE.contactEmail) node.email = SITE.contactEmail;
  return node;
}

function contactCardHtml() {
  return `<div class="contact-card">
  <div class="contact-side">
    <div class="side-mark" aria-hidden="true"><svg viewBox="0 0 300 205" class="mark-only"></svg></div>
    <div class="next">
      <h2>What happens next</h2>
      <ol>
        <li><b>You tell us</b> about your product, your audience, and what isn't landing yet.</li>
        <li><b>We talk</b> for 30 minutes about goals, channels, and timing.</li>
        <li><b>We come back</b> with how we'd approach it — direction, formats, and scope.</li>
      </ol>
    </div>
  </div>
  <form class="contact-form" id="contactForm" novalidate>
    <span class="tag tag-darker">Start a conversation</span>
    <h2>Tell us what you're<br /><b>building.</b></h2>
    <p>Whether it's one launch video or an ongoing content partnership, it starts with a short conversation.</p>
    <div class="hp-field" aria-hidden="true"><label>Leave blank<input name="website_url" tabindex="-1" autocomplete="off" /></label></div>
    <div class="field-row">
      <label>Full name <em>*</em><input name="name" required autocomplete="name" placeholder="Jordan Lee" /></label>
      <label>Work email <em>*</em><input name="email" required type="email" autocomplete="email" placeholder="jordan@company.com" /></label>
    </div>
    <label>Company / website<input name="company" autocomplete="organization" placeholder="company.com" /></label>
    <fieldset class="needs">
      <legend>What do you need?</legend>
      <label><input type="checkbox" name="need" value="Explainer / demo" /><span>Explainer / demo</span></label>
      <label><input type="checkbox" name="need" value="Launch video" /><span>Launch video</span></label>
      <label><input type="checkbox" name="need" value="Motion graphics" /><span>Motion graphics</span></label>
      <label><input type="checkbox" name="need" value="Short-form content" /><span>Short-form content</span></label>
      <label><input type="checkbox" name="need" value="Project" data-key="project" /><span>One-off project</span></label>
      <label><input type="checkbox" name="need" value="Ongoing partnership" data-key="partnership" /><span>Ongoing partnership</span></label>
      <label><input type="checkbox" name="need" value="Not sure yet" /><span>Not sure yet</span></label>
    </fieldset>
    <label>Message<textarea name="message" rows="3" placeholder="What are you launching, who is it for, and what's not landing yet?"></textarea></label>
    <button class="btn-orange" type="submit">Send inquiry</button>
    <div class="form-ok" role="status" aria-live="polite"></div>
  </form>
</div>`;
}

// Track emitted routes for sitemap.xml & QA
const builtRoutes = [];
const videoSitemapEntries = [];

function writeRoute(routePath, html, { indexable = true, lastmod = SITE.publishDate } = {}) {
  const outFile = routePath === '/404.html'
    ? path.join(DIST, '404.html')
    : path.join(DIST, routePath.replace(/^\/|\/$/g, ''), 'index.html');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, html, 'utf8');
  builtRoutes.push({ routePath, indexable, lastmod, outFile });
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// 1. Clean dist/ & copy ONLY explicit production runtime files
if (fs.existsSync(DIST)) fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
['styles.css', 'pages.css', 'favicon.svg', 'apple-touch-icon.png'].forEach(f => fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f)));
copyDir(path.join(ROOT, 'assets'), path.join(DIST, 'assets'));

// 2. Build "/" Homepage — preserves exact existing main sections, moves FAQs into static HTML, fixes US spelling + semantics!
{
  const mainMatch = baselineHtml.match(/<main id="main">([\s\S]*?)<footer class="footer"/);
  if (!mainMatch) throw new Error('Could not extract <main> from index.html');
  let mainInner = mainMatch[1];

  // Use root-absolute /assets/ paths everywhere + US English polish
  mainInner = mainInner
    .replace(/(src|poster|data-src)="assets\//g, '$1="/assets/')
    .replace(/labelled/g, 'labeled')
    .replace(/favourite/g, 'favorite')
    .replace(/organised/g, 'organized')
    .replace(/visualisation/g, 'visualization')
    .replace(/optimisation/g, 'optimization')
    .replace(/colour/g, 'color')
    .replace(/Work e-mail/g, 'Work email')
    // Fix heading skips in .caps (h4 -> h3) and decorative flow-card (#sumTitle h4 -> div)
    .replace(/<div class="cap" data-reveal><h4>([^<]+)<\/h4>/g, '<div class="cap" data-reveal><h3>$1</h3>')
    .replace(/<h4 id="sumTitle">([^<]+)<\/h4>/g, '<div class="sum-title" id="sumTitle">$1</div>')
    // Wire CTA links cleanly to dedicated routes while keeping smooth scroll fallback
    .replace(/<a href="#contact" class="btn-orange" data-book>Book an intro call<\/a>/g, '<a href="/book-a-call/" class="btn-orange">Book an intro call</a>')
    // Replace contact card with hardened honeypot + US email version
    .replace(/<div class="contact-card" data-reveal>[\s\S]*?<\/form>\s*<\/div>/, contactCardHtml());

  // Render ALL 16 FAQs directly inside static HTML (exact same visual tabs/accordions!)
  const faqTabsHtml = FAQS.map((tab, i) =>
    `<button${i === 0 ? ' class="active"' : ''} id="faq-tab-${tab.id}" role="tab" aria-selected="${i === 0}" aria-controls="faq-panel-${tab.id}" tabindex="${i === 0 ? '0' : '-1'}" data-tab="${i}">${esc(tab.label)}</button>`
  ).join('');
  const faqPanelsHtml = FAQS.map((tab, ti) =>
    `<div class="faq-panel" id="faq-panel-${tab.id}" role="tabpanel" aria-labelledby="faq-tab-${tab.id}"${ti === 0 ? '' : ' hidden'}>` +
    tab.items.map((it, qi) =>
      `<div class="faq-item${qi === 0 ? ' open' : ''}"><button type="button" aria-expanded="${qi === 0}">${esc(it.q)}<i aria-hidden="true">+</i></button><div class="faq-a"><p>${esc(it.a)}</p></div></div>`
    ).join('') + `</div>`
  ).join('');
  mainInner = mainInner.replace(
    /<div class="faq-grid">[\s\S]*?<\/div>\s*<\/div>\s*<\/section>/,
    `<div class="faq-grid">\n        <div class="faq-tabs" role="tablist" aria-label="FAQ categories">${faqTabsHtml}<div class="faq-help"><p>Didn't find your answer?</p><a href="/contact/" class="btn-gray">Ask us directly</a></div></div>\n        <div class="faq-list">${faqPanelsHtml}</div>\n      </div>\n    </div>\n  </section>`
  );

  // Insights teaser above the FAQ: gives the blog a homepage link and readers a next step
  const homeInsights = INSIGHTS.slice(0, 3).map(a => `<article class="hi-card" data-reveal>
            <span class="hi-cat">${esc(a.categoryLabel)} · ${esc(a.readTime)}</span>
            <h3><a href="/insights/${a.slug}/">${esc(a.h1)}</a></h3>
            <p>${esc(a.metaDescription)}</p>
            <span class="hi-go" aria-hidden="true">Read the guide →</span>
          </article>`).join('\n          ');
  const insightsSection = `<!-- ===================================================== INSIGHTS -->
  <section class="home-insights" id="insights" data-theme="light" aria-labelledby="hi-h">
    <div class="wrap">
      <div class="hi-head">
        <div>
          <span class="tag" data-reveal>Insights</span>
          <h2 id="hi-h" data-reveal>Guides for teams <br /><b>that ship software.</b></h2>
        </div>
        <p data-reveal>The research we run before every script, written up: explaining, launching and marketing B2B software. <a href="/insights/">Browse all ${INSIGHTS.length} guides →</a></p>
      </div>
      <div class="hi-grid">
          ${homeInsights}
      </div>
    </div>
  </section>

  `;
  if (!/<section class="faq"/.test(mainInner)) throw new Error('FAQ section not found for insights teaser');
  mainInner = mainInner.replace(/(<!-- =+ FAQ -->\s*)?<section class="faq"/, m => insightsSection + m);

  // Add subtle route links inside Work/Services headers? Keep homepage clean & untouched visually—add 1 clean link in services CTA note
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.flatMap(t => t.items.map(it => ({
      '@type': 'Question',
      name: it.q,
      acceptedAnswer: { '@type': 'Answer', text: it.a }
    })))
  };
  const webSiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': ORIGIN + '/#website',
    url: ORIGIN + '/',
    name: SITE.name,
    description: SITE.description
  };

  const homeHtml = headHtml({
    title: 'Plavio Motion — Strategic video content for SaaS',
    description: 'End-to-end video content partner for US B2B SaaS and AI companies: ICP research, scripts, motion graphics, explainers, launch films, and short-form content.',
    canonicalPath: '/',
    extraCss: false,
    isHome: true,
    jsonLd: [orgNode(), webSiteSchema, faqSchema]
  }) + `\n<body>\n${headerHtml('light', true)}\n<main id="main">${mainInner}</main>\n${footerHtml()}`;
  writeRoute('/', hostVideos(homeHtml), { indexable: true });
}

// 3. Build /about/
{
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'About', path: '/about/' }]);
  const html = headHtml({
    title: 'About Plavio Motion — Strategic SaaS Video Partner',
    description: 'Learn how Plavio Motion approaches B2B SaaS and AI video content: buyer research first, then scripts, motion design and US-focused strategic storytelling.',
    canonicalPath: '/about/',
    jsonLd: [orgNode(), { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About Plavio Motion', url: absUrl('/about/') }, bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <span class="tag">About Plavio Motion</span>
    <h1>Strategy first. <b>Built for SaaS and AI.</b></h1>
    <p class="lead">Plavio Motion is an end-to-end video content and motion graphics partner serving US-based B2B SaaS companies, AI startups, software founders, and lean marketing teams.</p>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap pm-grid-2">
    <div>
      <h2>Why we exist</h2>
      <p class="sub">Most software teams don't struggle to build great products — they struggle to make busy buyers understand what they built inside sixty seconds. Hiring a pure video editor still leaves founders and product marketers doing the research, ideation, hook writing, and brief prep themselves.</p>
      <p class="sub" style="margin-top:2rem">We close that gap as a single partner covering audience research, content strategy, scriptwriting, creative direction, 2D/3D and UI motion production, repurposing, and ongoing performance review.</p>
    </div>
    <div class="pm-card">
      <span class="pm-badge pm-badge-accent">How we operate</span>
      <h3>Honest about where we are</h3>
      <p>We are a focused, early-stage agency. The films on this site are independent projects: we picked real software products and made the video we thought each one deserved. They weren't commissioned by those brands, and we'd rather say so plainly.</p>
      <p style="margin-top:1.4rem">If you want a straight conversation about whether video even fits your current stage, we'll tell you honestly.</p>
      <a class="pm-card-link" href="/work/">See the work →</a>
    </div>
  </div></section>
  <section class="pm-sec-alt" data-theme="light"><div class="wrap">
    <h2>What guides every engagement</h2>
    <div class="pm-grid-3" style="margin-top:3rem">
      <div class="pm-card"><span class="pm-badge">01</span><h3>Buyers before aesthetics</h3><p>Every script starts with ICP pain points, competitive alternatives, and exact customer phrasing — before style frames or animation.</p></div>
      <div class="pm-card"><span class="pm-badge">02</span><h3>Clarity over fluff</h3><p>Visual metaphors and recreated UI exist to make abstract workflows legible in seconds, never to decorate vague buzzwords.</p></div>
      <div class="pm-card"><span class="pm-badge">03</span><h3>Low-friction collaboration</h3><p>Milestone locks (Brief → Script → Style Frames → Final Cut) respect US SaaS team calendars with async updates and focused reviews.</p></div>
    </div>
    <div class="pm-cta-box" style="margin-top:6rem">
      <div><h2>Building something complex?</h2><p>Tell us who you're selling to and what isn't landing yet. We'll walk through how we'd approach it.</p></div>
      <a href="/book-a-call/" class="btn-orange">Book an intro call</a>
    </div>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute('/about/', html);
}

// 4. Build /work/ (filterable hub)
{
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Work', path: '/work/' }]);
  const filterBtns = CATEGORIES.workCategories.map((c, i) =>
    `<button type="button" class="pm-filter${i === 0 ? ' active' : ''}" data-filter="${c.id}" aria-pressed="${i === 0}">${esc(c.label)}</button>`
  ).join('');
  // Every listed film belongs to exactly one section below; the build stops if one is forgotten.
  const SECTIONS = [
    { id: 'worlds', title: 'Ideas with <b>no screen to show</b>', text: 'Queues, secrets, compliance. These products do their work out of sight, so each one became a physical world you can follow.',
      groups: [{ grid: 'pm-grid-2', slugs: ['inngest', 'qstash', 'sprinto', 'infisical'] }] },
    { id: 'product', title: 'The product, <b>in motion</b>', text: 'Interfaces rebuilt and animated around the one moment that makes the product click.',
      groups: [{ grid: 'pm-grid-2', slugs: ['jam', 'knock', 'orb', 'luminos-ai'] }] },
    { id: 'openings', title: 'Launches <b>and openings</b>', text: 'The first seconds decide whether a film gets watched. Tinybird opens on a sale, Argos on a puzzle, and Flagsmith three different ways.',
      groups: [{ grid: 'pm-grid-2', slugs: ['tinybird', 'argos'] }, { sub: 'Flagsmith: one film, three openings', grid: 'pm-grid-3', slugs: ['flagsmith', 'flagsmith-hook2', 'flagsmith-hook3'] }] },
    { id: 'vertical', title: 'Recut <b>for the phone</b>', text: 'Six of these films, recomposed for vertical feeds rather than cropped.',
      groups: [{ grid: 'pm-grid-3', slugs: ['jam-mobile', 'qstash-mobile', 'tinybird-mobile', 'knock-mobile', 'argos-mobile', 'infisical-mobile'] }] }
  ];
  const placed = SECTIONS.flatMap(s => s.groups.flatMap(g => g.slugs));
  const wrong = [...LISTED.map(p => p.slug).filter(s => placed.filter(x => x === s).length !== 1), ...placed.filter(s => !LISTED.some(p => p.slug === s))];
  if (wrong.length) throw new Error('Work page sections: place each listed film exactly once: ' + wrong.join(', '));
  const card = (slug, H) => {
    const p = LISTED.find(x => x.slug === slug);
    const isVert = p.aspectRatio === '9:16';
    // videoSrc already points at the hosted file, so turn that file name back into the name the player knows.
    const file = (p.videoSrc.match(/([a-z0-9-]+)\.mp4$/) || [])[1];
    const player = Object.keys(VIDEOS.hosted).find(k => VIDEOS.hosted[k] === file);
    if (!player) throw new Error(`Work page: no player name for ${file}; add it to hosted in src/_data/videos.json`);
    const play = `data-watch="${player}" data-title="${esc(p.title)}"${isVert ? ' data-vertical' : ''}`;
    const action = p.indexableWatchPage
      ? `<a class="pm-card-link" href="/work/${p.slug}/">Read the breakdown →</a>`
      : `<button class="pm-card-link" type="button" ${play}>Play video →</button>`;
    return `<article id="${p.slug}" class="pm-card pm-card-dark${isVert ? ' pm-card-side' : ''}" data-filter-item="work" data-categories="${p.categories.join(' ')}">
      <button type="button" class="pm-card-media pm-play${isVert ? ' vertical' : ''}" ${play} aria-label="Play ${esc(p.title)}"><img src="${p.posterWebp}" alt="${esc(p.title)} preview frame" width="${p.width}" height="${p.height}" loading="lazy" /><span class="watch" aria-hidden="true"><span class="play-ico"></span></span></button>
      <div class="pm-card-copy">
        <${H}>${esc(p.shortTitle)}</${H}>
        <p class="pm-card-format">${esc(p.formatLabel)} · ${esc(p.durationDisplay)}</p>
        <p>${esc(p.problem)} ${esc(p.approach)}</p>
        ${action}
      </div>
    </article>`;
  };
  const cards = SECTIONS.map(s => `<section class="pm-films" id="${s.id}" data-filter-section aria-labelledby="${s.id}-t">
      <div class="pm-films-head"><h2 id="${s.id}-t">${s.title}</h2><p>${s.text}</p></div>
      ${s.groups.map(g => `<div data-filter-section>${g.sub ? `<h3 class="pm-films-sub">${g.sub}</h3>` : ''}<div class="${g.grid}">${g.slugs.map(x => card(x, g.sub ? 'h4' : 'h3')).join('\n')}</div></div>`).join('\n')}
    </section>`).join('\n');

  const itemListLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Selected Work — Plavio Motion',
    url: absUrl('/work/'),
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: LISTED.filter(p => p.indexableWatchPage).map((p, i) => ({
        '@type': 'ListItem', position: i + 1, name: p.title, url: absUrl(`/work/${p.slug}/`)
      }))
    }
  };
  const html = headHtml({
    title: 'Selected Work: SaaS Explainers & Films | Plavio Motion',
    description: 'Browse Plavio Motion explainer videos, launch films, 2D/3D motion graphics, and short-form social videos for SaaS, AI and developer products.',
    canonicalPath: '/work/',
    jsonLd: [itemListLd, bc.ld]
  }) + `\n<body>\n${headerHtml('dark')}\n<main id="main" class="pm-page-dark">
  <section class="pm-hero-dark" data-theme="dark"><div class="wrap">
    ${bc.html}
    <span class="tag tag-dark">Selected work</span>
    <h1>Hard ideas, <b>made obvious.</b></h1>
    <p class="lead">Explainers, launch films and vertical cuts for real software products, each built around one communication problem.  </p>
    <div class="pm-filters" data-filter-group="work" role="group" aria-label="Filter work by format">${filterBtns}</div>
  </div></section>
  <section class="pm-sec-dark" data-theme="dark"><div class="wrap">
    ${cards}
    <div class="pm-cta-box" style="margin-top:10rem;border:1px solid var(--line-d);background:var(--night-2)">
      <div><h2>Need a film like this for your product?</h2><p>Tell us what you're launching and who needs to understand it.</p></div>
      <a href="/book-a-call/" class="btn-orange">Book an intro call</a>
    </div>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute('/work/', html);
}

// 5. Build one watch page per project with indexableWatchPage
const watchProjects = LISTED.filter(p => p.indexableWatchPage);
for (let idx = 0; idx < watchProjects.length; idx++) {
  const p = watchProjects[idx];
  const nextP = watchProjects[(idx + 1) % watchProjects.length];
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Work', path: '/work/' }, { name: p.shortTitle, path: `/work/${p.slug}/` }]);
  const videoLd = {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: p.title,
    description: p.metaDescription,
    thumbnailUrl: [absUrl(p.posterJpg), absUrl(p.posterWebp)],
    uploadDate: p.uploadDate,
    duration: p.durationISO,
    contentUrl: absUrl(p.videoSrc),
    creator: { '@id': ORIGIN + '/#organization' }
  };
  videoSitemapEntries.push({
    pageUrl: absUrl(`/work/${p.slug}/`),
    thumb: absUrl(p.posterJpg),
    title: p.title,
    desc: p.metaDescription,
    contentUrl: absUrl(p.videoSrc),
    duration: p.durationSeconds,
    pubDate: p.uploadDate
  });
  const relServices = (p.relatedServices || []).map(s => SERVICES.find(x => x.slug === s)).filter(Boolean);
  const relInsights = (p.relatedInsights || []).map(s => INSIGHTS.find(x => x.slug === s)).filter(Boolean);

  const html = headHtml({
    title: p.seoTitle,
    description: p.metaDescription,
    canonicalPath: `/work/${p.slug}/`,
    ogType: 'video.other',
    ogImage: p.ogImage,
    ogAlt: `${p.title} — still frame`,
    jsonLd: [videoLd, bc.ld]
  }) + `\n<body>\n${headerHtml('dark')}\n<main id="main" class="pm-page-dark">
  <section class="pm-hero-dark" data-theme="dark"><div class="wrap">
    ${bc.html}
    <div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
      <span class="pm-badge pm-badge-accent">${esc(p.formatLabel)}</span>
    </div>
    <h1>${esc(p.shortTitle)} — <b>${esc(p.headline)}</b></h1>
    <div class="pm-player-wrap">
      <video controls playsinline preload="metadata" width="${p.width}" height="${p.height}" poster="${p.posterJpg}" aria-label="${esc(p.title)}">
        <source src="${p.videoSrc}" type="video/mp4" />
        Your browser does not support HTML5 video.
      </video>
    </div>
    ${QUALITY_NOTE}
    <p class="pm-disclaimer">Independent film by Plavio Motion, not commissioned or endorsed by ${esc(p.brandName)}. All trademarks belong to their owners.</p>
    <dl class="pm-specs">
      <div class="pm-spec"><dt>Format</dt><dd>${esc(p.formatLabel)}</dd></div>
      <div class="pm-spec"><dt>Duration</dt><dd>${esc(p.durationDisplay)}</dd></div>
      <div class="pm-spec"><dt>Aspect Ratio</dt><dd>${esc(p.aspectRatio)} (${p.width}×${p.height})</dd></div>
      <div class="pm-spec"><dt>Made by</dt><dd>Plavio Motion</dd></div>
    </dl>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap pm-watch-body">
    <div>
      <h2>The communication problem</h2>
      <p>${esc(p.problem)}</p>
      <h2>Our strategic approach</h2>
      <p>${esc(p.approach)}</p>
      <h2>Creative notes</h2>
      <ul>${p.creativeNotes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      <h2>Visual summary &amp; accessibility description</h2>
      <p>${esc(p.visualDescription)}</p>
    </div>
    <aside class="pm-aside-box">
      <div>
        <h3>Related services</h3>
        <ul>${relServices.map(s => `<li><a href="/services/${s.slug}/">${esc(s.name)} →</a></li>`).join('')}</ul>
      </div>
      <div>
        <h3>Related insights</h3>
        <ul>${relInsights.map(a => `<li><a href="/insights/${a.slug}/">${esc(a.h1)}</a></li>`).join('')}</ul>
      </div>
      <div>
        <h3>Next film</h3>
        <ul><li><a href="/work/${nextP.slug}/">${esc(nextP.title)} →</a></li><li><a href="/work/">View all work</a></li></ul>
      </div>
      <a href="/book-a-call/" class="btn-orange" style="justify-content:center">Build something like this</a>
    </aside>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute(`/work/${p.slug}/`, html, { lastmod: p.uploadDate });
}

// 6. Build /services/ hub + 3 commercial service pages
{
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Services', path: '/services/' }]);
  const cards = SERVICES.map(s => `<article class="pm-card">
    <span class="pm-badge pm-badge-accent">${esc(s.eyebrow)}</span>
    <h2>${esc(s.name)}</h2>
    <p>${esc(s.lead)}</p>
    <a class="pm-card-link" href="/services/${s.slug}/">Explore service →</a>
  </article>`).join('\n');
  const html = headHtml({
    title: 'SaaS Video Content & Motion Services | Plavio Motion',
    description: 'End-to-end B2B SaaS video services: ICP research, scripts, product explainers, software demos, launch films, motion graphics, and monthly content partnerships.',
    canonicalPath: '/services/',
    jsonLd: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Services — Plavio Motion', url: absUrl('/services/') }, bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <span class="tag">What we make</span>
    <h1>Video for every stage of <b>how software gets bought.</b></h1>
    <p class="lead">An editor waits for a brief. We write it — combining buyer research, storytelling, motion craft, and repurposing across every format your SaaS needs.</p>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap">
    <div class="pm-grid-3">${cards}</div>
    <div class="pm-cta-box" style="margin-top:6rem">
      <div><h2>Start with one video. Or hand us the engine.</h2><p>Pricing is scoped after a 30-minute call — clear proposal, no confusing packages.</p></div>
      <a href="/book-a-call/" class="btn-orange">Book an intro call</a>
    </div>
  </div></section>
  <section class="pm-sec-alt" data-theme="light"><div class="wrap">
    <h2>Also included inside every engagement</h2>
    <div class="pm-grid-2" style="margin-top:3rem">
      <div class="pm-card"><h3>Strategy &amp; Story</h3><ul class="pm-list-check"><li>ICP, buyer, and competitor research</li><li>Content strategy and format planning</li><li>Hooks, scriptwriting, and product storytelling</li><li>Creative direction, style frames, and storyboards</li></ul></div>
      <div class="pm-card"><h3>Production &amp; Growth</h3><ul class="pm-list-check"><li>2D, 3D, and clean recreated UI motion graphics</li><li>Founder-led and short-form vertical social video</li><li>Platform-native repurposing (16:9, 9:16, 1:1, captions)</li><li>Performance review feeding learnings into the next round</li></ul></div>
    </div>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute('/services/', html);
}

for (const s of SERVICES) {
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Services', path: '/services/' }, { name: s.navLabel, path: `/services/${s.slug}/` }]);
  const featured = s.featuredWork.map(slug => PROJECTS.find(p => p.slug === slug)).filter(Boolean);
  const relInsights = s.relatedInsights.map(slug => INSIGHTS.find(a => a.slug === slug)).filter(Boolean);
  const serviceLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: s.name,
    serviceType: s.serviceType,
    description: s.metaDescription,
    areaServed: 'United States',
    provider: { '@id': ORIGIN + '/#organization' },
    url: absUrl(`/services/${s.slug}/`)
  };
  const html = headHtml({
    title: s.seoTitle,
    description: s.metaDescription,
    canonicalPath: `/services/${s.slug}/`,
    jsonLd: [orgNode(), serviceLd, bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <span class="tag">${esc(s.eyebrow)}</span>
    <h1>${esc(s.h1)}</h1>
    <p class="lead">${esc(s.lead)}</p>
    <div style="margin-top:3.2rem;display:flex;flex-wrap:wrap;gap:1.4rem">
      <a href="/book-a-call/" class="btn-orange">${esc(s.ctaLabel)}</a>
      <a href="/work/" class="btn-line" style="color:var(--ink);border-color:#bdb7aa">See the work</a>
    </div>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap pm-grid-2">
    <div>
      <h2>${esc(s.problemHeading)}</h2>
      <p class="sub">${esc(s.problemBody)}</p>
    </div>
    <div class="pm-card">
      <span class="pm-badge pm-badge-accent">What's included</span>
      <ul class="pm-list-check">${s.deliverables.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
    </div>
  </div></section>
  <section class="pm-sec-alt" data-theme="light"><div class="wrap">
    <h2>Where teams deploy this</h2>
    <div class="pm-grid-2" style="margin-top:3rem">${s.whenToUse.map(w => `<div class="pm-card"><h3>${esc(w.label)}</h3><p>${esc(w.detail)}</p></div>`).join('')}</div>
  </div></section>
  <section class="pm-sec-dark" data-theme="dark"><div class="wrap">
    <h2>Related films</h2>
    <p class="sub" style="margin-bottom:3rem"> </p>
    <div class="pm-grid-3">${featured.map(p => `<article class="pm-card pm-card-dark"><div class="pm-card-media"><img src="${p.posterWebp}" alt="${esc(p.title)}" width="${p.width}" height="${p.height}" loading="lazy" /></div><span class="pm-badge">${esc(p.statusLabel)}</span><h3>${esc(p.shortTitle)}</h3><p>${esc(p.formatLabel)}</p><a class="pm-card-link" href="/work/${p.slug}/">Watch breakdown →</a></article>`).join('')}</div>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap">
    <h2>Helpful reading</h2>
    <div class="pm-grid-3" style="margin-top:2.8rem">${relInsights.map(a => `<article class="pm-card"><span class="pm-badge">${esc(a.categoryLabel)}</span><h3>${esc(a.h1)}</h3><p>${esc(a.metaDescription)}</p><a class="pm-card-link" href="/insights/${a.slug}/">Read guide →</a></article>`).join('')}</div>
    <div class="pm-cta-box" style="margin-top:6rem">
      <div><h2>Ready to talk through scope?</h2><p>Bring your product, launch timeline, and goals. We'll send back a clear, tailored proposal after a 30-minute call.</p></div>
      <a href="/book-a-call/" class="btn-orange">${esc(s.ctaLabel)}</a>
    </div>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute(`/services/${s.slug}/`, html);
}

// 7. Build /insights/ hub + all articles
// Render every article first so cross-links (who links to whom) can drive "Keep reading".
const RENDERED = new Map(INSIGHTS.map(a => [a.slug, renderMarkdown(a.md)]));
const linksTo = slug => [...RENDERED.get(slug).linkedPaths]
  .map(p => (p.match(/^\/insights\/([a-z0-9-]+)\/$/) || [])[1]).filter(s => s && s !== slug);
const INBOUND = new Map(INSIGHTS.map(a => [a.slug, new Set()]));
for (const a of INSIGHTS) for (const t of linksTo(a.slug)) if (INBOUND.has(t)) INBOUND.get(t).add(a.slug);
const serviceFor = slug => SERVICES.find(s => s.slug === (ARTICLE_SERVICE[slug] || 'content-partnership'));
const insightCats = CATEGORIES.insightCategories.filter(c => c.id !== 'all');
const CAT_INTRO = {
  discovery: 'Deciding what to build, who it is for and how to reach your first customers.',
  authority: 'Explainers, demos, launches and the messaging that makes a product understood.',
  commercial: 'Budgets, retainers, agencies and partners: how to buy video and content well.'
};

function relatedFor(a) {
  // 1) articles this one links to, 2) articles that link here, 3) same category by rank, 4) top-ranked overall
  const picked = [];
  const add = s => { if (s && s !== a.slug && !picked.includes(s)) picked.push(s); };
  linksTo(a.slug).forEach(add);
  [...INBOUND.get(a.slug)].sort((x, y) => INSIGHTS.find(i => i.slug === x).rank - INSIGHTS.find(i => i.slug === y).rank).forEach(add);
  INSIGHTS.filter(x => x.category === a.category).forEach(x => add(x.slug));
  INSIGHTS.forEach(x => add(x.slug));
  // keep it varied: at most two from the explicit link list so the third surfaces something new
  const fromLinks = picked.filter(s => linksTo(a.slug).includes(s)).slice(0, 2);
  const rest = picked.filter(s => !fromLinks.includes(s));
  return [...fromLinks, ...rest].slice(0, 3).map(s => INSIGHTS.find(x => x.slug === s));
}

const insightCard = (a, tag = 'h3') => `<article class="pm-card">
    <div style="display:flex;gap:.8rem;flex-wrap:wrap;align-items:center">
      <span class="pm-badge">${esc(a.categoryLabel)}</span>
      <span style="font-size:1.25rem;color:#625d54">${esc(a.readTime)}</span>
    </div>
    <${tag}><a href="/insights/${a.slug}/" class="pm-card-title">${esc(a.h1)}</a></${tag}>
    <p>${esc(a.metaDescription)}</p>
    <a class="pm-card-link" href="/insights/${a.slug}/" aria-hidden="true" tabindex="-1">Read article →</a>
  </article>`;

{
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Insights', path: '/insights/' }]);
  const featured = INSIGHTS.slice(0, 3);
  const jump = insightCats.map(c => `<a class="pm-filter" href="#${c.id}">${esc(c.label)} <span aria-hidden="true">↓</span></a>`).join('');
  const sections = insightCats.map(c => {
    const items = INSIGHTS.filter(a => a.category === c.id);
    return `<section class="pm-sec${c.id === 'authority' ? '' : '-alt'} pm-cat" id="${c.id}" data-theme="light" aria-labelledby="${c.id}-h"><div class="wrap">
    <div class="pm-cat-head"><h2 id="${c.id}-h">${esc(c.label)}</h2><p class="sub">${esc(CAT_INTRO[c.id] || '')} <span class="pm-count">${items.length} guides</span></p></div>
    <div class="pm-grid-3" style="margin-top:3rem">${items.map(a => insightCard(a)).join('\n')}</div>
  </div></section>`;
  }).join('\n');
  const blogLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': absUrl('/insights/') + '#blog',
    name: `${SITE.name} Insights`,
    description: 'Guides on B2B SaaS positioning, explainer and demo videos, feature launches, AI product communication, budgets and content partnerships.',
    url: absUrl('/insights/'),
    inLanguage: 'en-US',
    publisher: { '@id': ORIGIN + '/#organization' },
    blogPost: INSIGHTS.map(a => ({
      '@type': 'BlogPosting', headline: a.h1, url: absUrl(`/insights/${a.slug}/`), datePublished: a.datePublished, dateModified: a.dateModified
    }))
  };
  const html = headHtml({
    title: 'Insights — B2B SaaS Strategy & Video | Plavio Motion',
    description: 'Practical guides on B2B SaaS positioning, explainer and demo videos, feature launches, AI product communication, budgets, and content partnerships.',
    canonicalPath: '/insights/',
    jsonLd: [orgNode(), blogLd, bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <span class="tag">Insights</span>
    <h1>SaaS positioning, launches &amp; <b>video strategy.</b></h1>
    <p class="lead">Practical, cited guides for US B2B SaaS founders, product marketers and agency leaders, focused on buyer clarity and sustainable distribution. ${INSIGHTS.length} guides across three topics.</p>
    <nav class="pm-filters" aria-label="Jump to a topic">${jump}</nav>
  </div></section>
  <section class="pm-sec" data-theme="light" aria-labelledby="start-h"><div class="wrap">
    <div class="pm-cat-head"><h2 id="start-h">Start here</h2><p class="sub">The three guides SaaS teams ask us about most.</p></div>
    <div class="pm-grid-3" style="margin-top:3rem">${featured.map(a => insightCard(a)).join('\n')}</div>
  </div></section>
  ${sections}
  <section class="pm-sec" data-theme="light"><div class="wrap">
    <div class="pm-cta-box">
      <div><h2>Rather talk it through?</h2><p>Tell us what you're launching and who it's for. We'll tell you honestly which format, if any, is worth making first. Or start with our <a href="/services/" style="color:#ffb39b;text-decoration:underline">services</a> and <a href="/work/" style="color:#ffb39b;text-decoration:underline">work</a>.</p></div>
      <a href="/book-a-call/" class="btn-orange">Book an intro call</a>
    </div>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute('/insights/', html, { lastmod: INSIGHTS.map(a => a.dateModified).sort().pop() });
}

for (const a of INSIGHTS) {
  const { html: bodyHtml, toc } = RENDERED.get(a.slug);
  const svc = serviceFor(a.slug);
  const items = [{ name: 'Home', path: '/' }, { name: 'Insights', path: '/insights/' }, { name: a.h1, path: `/insights/${a.slug}/` }];
  const bc = breadcrumbs(items);
  const words = wordCount(a.md);
  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': absUrl(`/insights/${a.slug}/`) + '#article',
    headline: a.h1,
    name: a.seoTitle,
    description: a.metaDescription,
    datePublished: a.datePublished,
    dateModified: a.dateModified,
    inLanguage: 'en-US',
    wordCount: words,
    articleSection: a.categoryLabel,
    mainEntityOfPage: absUrl(`/insights/${a.slug}/`),
    isPartOf: { '@id': absUrl('/insights/') + '#blog' },
    image: { '@type': 'ImageObject', url: absUrl(a.ogImage), width: 1200, height: 630 },
    author: { '@type': 'Organization', name: SITE.authorName, url: absUrl(SITE.authorUrl) },
    publisher: { '@id': ORIGIN + '/#organization' },
    about: { '@type': 'Thing', name: a.categoryLabel }
  };
  const tocHtml = `<aside class="pm-toc" aria-label="On this page">${toc.length >= 2 ? `<h2 class="pm-toc-h">On this page</h2><ul>${toc.map(t => `<li><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ul>` : ''}
    <div class="pm-toc-svc"><span>Related service</span><a href="/services/${svc.slug}/">${esc(svc.name)} →</a></div>
    <div style="margin-top:1.6rem"><a href="/book-a-call/" class="btn-orange" style="width:100%;justify-content:center">Book a call</a></div></aside>`;
  const related = relatedFor(a);
  const updated = a.dateModified && a.dateModified !== a.datePublished
    ? `<span>Updated <time datetime="${a.dateModified}">${fmtDate(a.dateModified)}</time></span>` : '';
  const html = headHtml({
    title: `${a.seoTitle}`,
    description: a.metaDescription,
    canonicalPath: `/insights/${a.slug}/`,
    ogType: 'article',
    ogImage: a.ogImage,
    ogAlt: a.h1,
    publishedTime: a.datePublished,
    modifiedTime: a.dateModified,
    author: SITE.authorName,
    alternateMd: `/insights/${a.slug}.md`,
    jsonLd: [orgNode(), articleLd, bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <a class="tag" href="/insights/#${a.category}">${esc(a.categoryLabel)}</a>
    <h1>${esc(a.h1)}</h1>
    <div class="pm-meta-row">
      <span>By <a href="${SITE.authorUrl}" style="text-decoration:underline">${esc(SITE.authorName)}</a></span>
      <span>Published <time datetime="${a.datePublished}">${fmtDate(a.datePublished)}</time></span>
      ${updated}
      <span>${esc(a.readTime)}</span>
    </div>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap pm-article-layout">
    <article class="pm-prose">${bodyHtml}</article>
    ${tocHtml}
  </div></section>
  <section class="pm-sec-alt" data-theme="light" aria-labelledby="more-h"><div class="wrap">
    <h2 id="more-h">Keep reading</h2>
    <div class="pm-grid-3" style="margin-top:2.8rem">${related.map(r => insightCard(r)).join('')}</div>
    <p class="pm-more-links"><a href="/insights/">All insights</a><a href="/insights/#${a.category}">More in ${esc(a.categoryLabel)}</a><a href="/services/${svc.slug}/">${esc(svc.name)}</a><a href="/work/">Our work</a></p>
  </div></section>
</main>\n${footerHtml()}`;
  writeRoute(`/insights/${a.slug}/`, html, { lastmod: a.dateModified });
}

// 8. Build /contact/
{
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Contact', path: '/contact/' }]);
  const html = headHtml({
    title: 'Contact Plavio Motion — Start a Video Project',
    description: 'Send Plavio Motion a short brief about your SaaS product, launch timeline, or monthly video goals. Response within one business day.',
    canonicalPath: '/contact/',
    jsonLd: [orgNode(), { '@context': 'https://schema.org', '@type': 'ContactPage', name: 'Contact Plavio Motion', url: absUrl('/contact/') }, bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <span class="tag">Contact</span>
    <h1>Start a <b>conversation.</b></h1>
    <p class="lead">Prefer to book a live slot instead? <a href="/book-a-call/" style="color:#b83712;text-decoration:underline">Schedule a 30-minute intro call</a>.</p>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap">${contactCardHtml()}</div></section>
</main>\n${footerHtml()}`;
  writeRoute('/contact/', html);
}

// 9. Build /book-a-call/
{
  const bc = breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Book a call', path: '/book-a-call/' }]);
  // Cal.com inline calendar. bookingUrl in src/_data/site.json is the only thing to change if the link changes.
  const calLink = (SITE.bookingUrl.match(/^https:\/\/cal\.com\/([\w-]+\/[\w-]+)$/) || [])[1];
  if (!calLink) throw new Error('site.json bookingUrl must look like https://cal.com/<name>/<event>');
  const embed = `<div id="calInline" class="pm-cal"></div>
      <p class="pm-cal-alt">Calendar not showing? <a href="${esc(SITE.bookingUrl)}" target="_blank" rel="noopener">Open it in a new tab</a>.</p>`;
  const calScript = `<script>
(function (C, A, L) { var p = function (a, ar) { a.q.push(ar); }; var d = C.document; C.Cal = C.Cal || function () { var cal = C.Cal, ar = arguments; if (!cal.loaded) { cal.ns = {}; cal.q = cal.q || []; d.head.appendChild(d.createElement('script')).src = A; cal.loaded = true; } if (ar[0] === L) { var api = function () { p(api, arguments); }; var ns = ar[1]; api.q = api.q || []; if (typeof ns === 'string') { cal.ns[ns] = cal.ns[ns] || api; p(cal.ns[ns], ar); p(cal, ['initNamespace', ns]); } else p(cal, ar); return; } p(cal, ar); }; })(window, 'https://app.cal.com/embed/embed.js', 'init');
Cal('init', 'intro', { origin: 'https://app.cal.com' });
Cal.ns.intro('inline', { elementOrSelector: '#calInline', calLink: ${JSON.stringify(calLink)}, config: { layout: 'month_view', theme: 'light' } });
Cal.ns.intro('ui', { theme: 'light', layout: 'month_view', hideEventTypeDetails: false, cssVarsPerTheme: { light: { 'cal-brand': '#c83c14' }, dark: { 'cal-brand': '#c83c14' } } });
</script>`;
  const html = headHtml({
    title: 'Book an Intro Call | Plavio Motion',
    description: 'Schedule a 30-minute, no-pressure intro call with Plavio Motion to discuss your SaaS explainer, product launch video, or monthly content partnership.',
    canonicalPath: '/book-a-call/',
    jsonLd: [bc.ld]
  }) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    ${bc.html}
    <span class="tag">30-minute intro call</span>
    <h1>Pick a time that <b>fits your calendar.</b></h1>
    <p class="lead">No slide deck, no high-pressure pitch. We'll look at your product, what isn't landing yet, and tell you honestly which formats make sense. Prefer async? <a href="/contact/" style="color:#b83712;text-decoration:underline">Send a brief instead</a>.</p>
  </div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap">
    <div class="pm-book-frame">${embed}</div>
    <div class="pm-card pm-book-notes">
      <h2>What we'll cover in 30 minutes</h2>
      <ul class="pm-list-check">
        <li>Your product, ideal customers, and current communication bottleneck</li>
        <li>Whether one project or a monthly rhythm fits your next quarter</li>
        <li>Realistic formats, timeline, and next steps toward a clear proposal</li>
      </ul>
      <p style="margin-top:2.4rem;font-size:1.45rem;color:#625d54">No slots work in your timezone? <a href="/contact/" style="color:#b83712;text-decoration:underline">Send an inquiry note</a> and we'll follow up within one business day.</p>
    </div>
  </div></section>
</main>\n${footerHtml()}`.replace('</body>', () => calScript + '\n</body>');
  writeRoute('/book-a-call/', html);
}

// 10. Build Utility Pages: /thank-you/, /404.html, /privacy/, /terms/ (noindex!)
writeRoute('/thank-you/', headHtml({
  title: 'Thank You | Plavio Motion',
  description: 'Thanks for reaching out to Plavio Motion. Here is what happens next.',
  canonicalPath: '/thank-you/',
  robots: ROBOTS_NOINDEX
}) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap">
    <span class="tag">Received</span>
    <h1 id="tyTitle">Thanks for <b>reaching out.</b></h1>
    <p class="lead" id="tyBody">We'll review your note and get back to you within one business day. While you wait, feel free to watch two of our films below.</p>
  </div></section>
  <section class="pm-sec-dark" data-theme="dark"><div class="wrap">
    <h2>While you wait</h2>
    <div class="pm-grid-2" style="margin-top:2.8rem">
      <article class="pm-card pm-card-dark"><div class="pm-card-media"><img src="/assets/posters/inngest.webp" alt="Inngest explainer film" width="1280" height="720" /></div><span class="pm-badge">Film</span><h3>Inngest — Durable workflows</h3><a class="pm-card-link" href="/work/inngest/">Watch breakdown →</a></article>
      <article class="pm-card pm-card-dark"><div class="pm-card-media"><img src="/assets/posters/sprinto.webp" alt="Sprinto explainer film" width="1280" height="720" /></div><span class="pm-badge">Film</span><h3>Sprinto — Compliance without chaos</h3><a class="pm-card-link" href="/work/sprinto/">Watch breakdown →</a></article>
    </div>
  </div></section>
</main>\n${footerHtml()}`, { indexable: false });

writeRoute('/404.html', headHtml({
  title: 'Page Not Found (404) | Plavio Motion',
  description: 'The requested page could not be found on Plavio Motion.',
  canonicalPath: '/404.html',
  robots: ROBOTS_NOINDEX
}) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-404"><div class="wrap">
  <span class="tag">Error 404</span>
  <h1>That page isn't <b>here.</b></h1>
  <p class="lead" style="margin:0 auto 3.2rem">The link may have moved or been mistyped. Jump back into our core pages below.</p>
  <div style="display:flex;flex-wrap:wrap;gap:1.2rem;justify-content:center">
    <a href="/" class="btn-orange">Back to home</a>
    <a href="/work/" class="btn-line" style="color:var(--ink);border-color:#bdb7aa">Selected work</a>
    <a href="/insights/" class="btn-line" style="color:var(--ink);border-color:#bdb7aa">Insights</a>
    <a href="/contact/" class="btn-line" style="color:var(--ink);border-color:#bdb7aa">Contact</a>
  </div>
</div></main>\n${footerHtml()}`, { indexable: false });

writeRoute('/privacy/', headHtml({
  title: 'Privacy Policy | Plavio Motion',
  description: 'Privacy policy draft explaining how Plavio Motion handles inquiry submissions, scheduling, and analytics.',
  canonicalPath: '/privacy/',
  robots: ROBOTS_NOINDEX
}) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap"><span class="tag">Legal Draft</span><h1>Privacy <b>Policy</b></h1><p class="lead">Draft template — confirm legal entity, jurisdiction, email, and live processors before removing <code>noindex</code>.</p></div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap pm-prose">
    <div class="pm-notice"><strong>Action required before public launch:</strong> Replace bracketed placeholders in <code>src/_data/site.json</code> and have qualified legal counsel review this policy to reflect your actual registered jurisdiction, form backend, booking provider, and analytics setup.</div>
    <h2>Who we are</h2>
    <p>This website is operated by ${esc(SITE.legalEntity)} (${esc(SITE.jurisdiction)}).</p>
    <h2>Information we collect</h2>
    <p>When you submit our inquiry form, we collect your name, work email, company/website (optional), selected needs, message, and basic referral metadata (landing page and UTM parameters) strictly to respond to your inquiry.</p>
    <p>When you ask to see a film in final quality, we collect your name, email, website (optional) and what brought you here, so we know who is watching and can follow up about video work. Your browser remembers that you filled in the form, so you are not asked again. The films themselves open in Google Drive, which has its own privacy policy.</p>
    <h2>Third-party services</h2>
    <ul><li><strong>Form delivery:</strong> Both forms are delivered to us by Formspree, which processes and stores the details you submit.</li><li><strong>Scheduling:</strong> If you book a call, your name, email and any answers you give are processed by Cal.com, which runs the calendar on our booking page.</li><li><strong>Analytics:</strong> Add disclosure matching your live analytics provider (cookieless analytics vs. GA4).</li></ul>
    <h2>Contact &amp; data requests</h2>
    <p>To request access, correction, or deletion of submitted inquiry data, reach out via our <a href="/contact/">contact page</a>.</p>
  </div></section>
</main>\n${footerHtml()}`, { indexable: false });

writeRoute('/terms/', headHtml({
  title: 'Terms of Service | Plavio Motion',
  description: 'Website terms of service and independent-work trademark notice for Plavio Motion.',
  canonicalPath: '/terms/',
  robots: ROBOTS_NOINDEX
}) + `\n<body>\n${headerHtml('light')}\n<main id="main" class="pm-page">
  <section class="pm-hero" data-theme="light"><div class="wrap"><span class="tag">Legal Draft</span><h1>Terms of <b>Service</b></h1><p class="lead">Draft template — confirm legal entity and governing jurisdiction before public launch.</p></div></section>
  <section class="pm-sec" data-theme="light"><div class="wrap pm-prose">
    <div class="pm-notice"><strong>Action required before public launch:</strong> Have qualified counsel review these baseline website terms for your jurisdiction (${esc(SITE.jurisdiction)}).</div>
    <h2>Independent films &amp; trademarks</h2>
    <p>The films on this website are independent projects, started and produced by ${esc(SITE.name)} to illustrate storytelling and motion capabilities. They are not commissioned, sponsored, affiliated with, or endorsed by the companies shown. All third-party product names, logos, and trademarks remain the property of their respective owners.</p>
    <h2>No guarantee of business outcomes</h2>
    <p>Articles, pricing benchmarks, and frameworks published on this site are informational only and do not constitute legal, financial, or guaranteed marketing performance advice.</p>
    <h2>Intellectual property</h2>
    <p>Original site copy, branding, and site design belong to ${esc(SITE.legalEntity)}. Client project IP ownership and licensing are governed by separate signed written agreements.</p>
  </div></section>
</main>\n${footerHtml()}`, { indexable: false });

// 11. Technical discovery & deployment hygiene files
const indexableUrls = builtRoutes.filter(r => r.indexable);
const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  indexableUrls.map(r => `  <url>\n    <loc>${esc(absUrl(r.routePath))}</loc>\n    <lastmod>${r.lastmod}</lastmod>\n  </url>`).join('\n') +
  `\n</urlset>\n`;
fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemapXml);

const videoSitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n` +
  videoSitemapEntries.map(v => `  <url>\n    <loc>${esc(v.pageUrl)}</loc>\n    <video:video>\n      <video:thumbnail_loc>${esc(v.thumb)}</video:thumbnail_loc>\n      <video:title>${esc(v.title)}</video:title>\n      <video:description>${esc(v.desc)}</video:description>\n      <video:content_loc>${esc(v.contentUrl)}</video:content_loc>\n      <video:duration>${v.duration}</video:duration>\n      <video:publication_date>${v.pubDate}</video:publication_date>\n    </video:video>\n  </url>`).join('\n') +
  `\n</urlset>\n`;
fs.writeFileSync(path.join(DIST, 'video-sitemap.xml'), videoSitemapXml);

// robots.txt — every crawler may read the public site. AI crawlers are listed by name so the policy is explicit:
// "open" lets AI search, AI assistants and model-training crawlers read everything; "search-only" keeps
// AI search/assistant access but opts out of training crawlers. Set SITE.aiCrawlerPolicy in src/_data/site.json.
const AI_SEARCH_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User'];
const AI_TRAINING_BOTS = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'meta-externalagent', 'Amazonbot'];
const openToTraining = SITE.aiCrawlerPolicy !== 'search-only';
const robotsTxt = [
  `# robots.txt for ${SITE.name} — ${ORIGIN}`,
  `# Site guide for AI assistants: ${ORIGIN}/llms.txt`,
  '',
  'User-agent: *',
  'Allow: /',
  'Disallow: /thank-you/',
  '',
  '# AI search engines and assistants (answering a user\'s question)',
  ...AI_SEARCH_BOTS.map(b => `User-agent: ${b}`),
  'Allow: /',
  'Disallow: /thank-you/',
  '',
  openToTraining ? '# AI model-training crawlers (allowed: brand and service facts should be known to AI models)' : '# AI model-training crawlers (opted out; AI search above stays allowed)',
  ...AI_TRAINING_BOTS.map(b => `User-agent: ${b}`),
  openToTraining ? 'Allow: /' : 'Disallow: /',
  ...(openToTraining ? ['Disallow: /thank-you/'] : []),
  '',
  `Sitemap: ${ORIGIN}/sitemap.xml`,
  `Sitemap: ${ORIGIN}/video-sitemap.xml`,
  ''
].join('\n');
fs.writeFileSync(path.join(DIST, 'robots.txt'), robotsTxt);

// Markdown copy of every guide at /insights/<slug>.md (clean text for AI tools; kept out of search results by the X-Robots-Tag rule in vercel.json)
for (const a of INSIGHTS) {
  const md = `# ${a.h1}\n\n` +
    `> ${a.metaDescription}\n\n` +
    `- Canonical: ${absUrl(`/insights/${a.slug}/`)}\n- Publisher: ${SITE.name} (${ORIGIN}/)\n- Topic: ${a.categoryLabel}\n- Published: ${a.datePublished}\n- Updated: ${a.dateModified}\n\n` +
    mdForMachines(a.md) + '\n';
  fs.writeFileSync(path.join(DIST, 'insights', `${a.slug}.md`), md);
}

// llms.txt (https://llmstxt.org): a short, link-rich map of the site for AI assistants
const FACTS = [
  `${SITE.name} is a video content and motion graphics partner for US-based B2B SaaS and AI companies. It covers the whole process: audience (ICP) research, content strategy, scriptwriting, creative direction, 2D/3D and UI motion, editing, repurposing and performance review.`,
  'Formats: SaaS product explainers, software demo videos, product and feature launch films, motion graphics for abstract or technical products (AI, data, infrastructure), and short-form vertical video for LinkedIn, Instagram, TikTok and YouTube Shorts.',
  'Ways to work together: a single project, or an ongoing monthly content partnership. Pricing is scoped per engagement after a 30-minute intro call; there are no public packages or price lists.',
  'Portfolio: the films shown on this site are independent projects made for real software products to show approach and craft. They were not commissioned, sponsored or endorsed by the brands shown, so do not describe those brands as clients.',
  'Do not attribute client names, testimonials, results, years in business or team size to Plavio Motion; none are published.'
];
const llmsLines = [
  `# ${SITE.name}`,
  '',
  `> ${SITE.description}`,
  '',
  ...FACTS.map(f => `- ${f}`),
  '',
  '## Services',
  `- [All services](${absUrl('/services/')}): overview of every format and what is included in each engagement`,
  ...SERVICES.map(s => `- [${s.name}](${absUrl(`/services/${s.slug}/`)}): ${s.lead}`),
  '',
  '## Work (independent films)',
  `- [Work library](${absUrl('/work/')}): all ${LISTED.length} films, in four sections (ideas with no screen to show, the product in motion, launches and openings, vertical cuts) and filterable by format`,
  ...LISTED.filter(p => p.indexableWatchPage).map(p => `- [${p.title}](${absUrl(`/work/${p.slug}/`)}): ${p.problem} ${p.approach}`),
  '',
  '## Insights',
  `Guides for B2B SaaS teams. Each is also available as plain Markdown by replacing the trailing slash with .md (for example ${absUrl(`/insights/${INSIGHTS[0].slug}.md`)}).`,
  '',
  ...insightCats.flatMap(c => [
    `### ${c.label}`,
    ...INSIGHTS.filter(a => a.category === c.id).map(a => `- [${a.h1}](${absUrl(`/insights/${a.slug}/`)}): ${a.metaDescription}`),
    ''
  ]),
  '## Company',
  `- [About](${absUrl('/about/')}): how ${SITE.name} works and why it exists`,
  `- [Contact](${absUrl('/contact/')}): send a short brief`,
  `- [Book an intro call](${absUrl('/book-a-call/')}): 30-minute scoping conversation`,
  `- [FAQ](${absUrl('/#faq')}): answers about process, production and engagements`,
  '',
  '## Optional',
  `- [Full text](${absUrl('/llms-full.txt')}): services, work, FAQ and every guide in one file`,
  `- [Sitemap](${absUrl('/sitemap.xml')})`,
  `- [Video sitemap](${absUrl('/video-sitemap.xml')})`,
  `- [RSS feed](${absUrl('/feed.xml')})`,
  ''
];
fs.writeFileSync(path.join(DIST, 'llms.txt'), llmsLines.join('\n'));

// llms-full.txt: the same facts plus the full text of services, work, FAQ and every guide
const full = [
  `# ${SITE.name} — full site text for AI assistants`,
  '',
  `> ${SITE.description}`,
  '',
  `Source: ${ORIGIN}/ · Generated ${SITE.publishDate} · Short version: ${absUrl('/llms.txt')}`,
  '',
  ...FACTS.map(f => `- ${f}`),
  '',
  '## Services',
  '',
  ...SERVICES.flatMap(s => [
    `### ${s.name}`, '', `URL: ${absUrl(`/services/${s.slug}/`)}`, '', s.lead, '',
    `**${s.problemHeading}** ${s.problemBody}`, '',
    'Included:', ...s.deliverables.map(d => `- ${d}`), '',
    'When teams use it:', ...s.whenToUse.map(w => `- ${w.label}: ${w.detail}`), ''
  ]),
  '## Work (independent films, not commissioned by the brands)',
  '',
  ...LISTED.flatMap(p => [
    `### ${p.title}`, '',
    `${p.formatLabel} · ${p.durationDisplay} · ${p.aspectRatio}${p.indexableWatchPage ? ` · ${absUrl(`/work/${p.slug}/`)}` : ` · ${absUrl(`/work/#${p.slug}`)}`}`, '',
    `Problem: ${p.problem}`, '', `Approach: ${p.approach}`, ''
  ]),
  '## Frequently asked questions',
  '',
  ...FAQS.flatMap(t => t.items.flatMap(it => [`### ${it.q}`, '', it.a, ''])),
  '## Insights',
  '',
  ...INSIGHTS.flatMap(a => [
    '---', '',
    `# ${a.h1}`, '',
    `URL: ${absUrl(`/insights/${a.slug}/`)} · Topic: ${a.categoryLabel} · Published ${a.datePublished}`, '',
    mdForMachines(a.md), ''
  ])
];
fs.writeFileSync(path.join(DIST, 'llms-full.txt'), full.join('\n'));

// RSS 2.0 feed for the Insights guides
const rfc822 = iso => new Date(iso + 'T12:00:00Z').toUTCString();
const byDate = [...INSIGHTS].sort((x, y) => (y.datePublished + (99 - y.rank)).localeCompare(x.datePublished + (99 - x.rank)));
const feedXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>${esc(SITE.name)} Insights</title>
  <link>${absUrl('/insights/')}</link>
  <atom:link href="${absUrl('/feed.xml')}" rel="self" type="application/rss+xml" />
  <description>Guides on B2B SaaS positioning, explainer and demo videos, launches, AI product communication and content partnerships.</description>
  <language>en-us</language>
  <lastBuildDate>${rfc822(SITE.publishDate)}</lastBuildDate>
${byDate.map(a => `  <item>
    <title>${esc(a.h1)}</title>
    <link>${absUrl(`/insights/${a.slug}/`)}</link>
    <guid isPermaLink="true">${absUrl(`/insights/${a.slug}/`)}</guid>
    <pubDate>${rfc822(a.datePublished)}</pubDate>
    <category>${esc(a.categoryLabel)}</category>
    <description>${esc(a.metaDescription)}</description>
  </item>`).join('\n')}
</channel>
</rss>
`;
fs.writeFileSync(path.join(DIST, 'feed.xml'), feedXml);

// humans.txt, security.txt and the web app manifest
fs.writeFileSync(path.join(DIST, 'humans.txt'), `/* TEAM */
Studio: ${SITE.name}
Focus: Strategic video content and motion graphics for B2B SaaS and AI companies
Contact: ${absUrl('/contact/')}

/* SITE */
Last update: ${SITE.publishDate}
Language: English (US)
Standards: HTML5, CSS3, schema.org, RSS 2.0, llms.txt
Components: General Sans, Outfit, Lenis
Software: Hand-written static site with a zero-dependency Node build
`);
fs.mkdirSync(path.join(DIST, '.well-known'), { recursive: true });
const expires = new Date(Date.parse(SITE.publishDate + 'T00:00:00Z') + 365 * 864e5).toISOString().replace(/\.\d{3}Z$/, 'Z');
fs.writeFileSync(path.join(DIST, '.well-known', 'security.txt'),
  `Contact: ${SITE.contactEmail ? 'mailto:' + SITE.contactEmail : absUrl('/contact/')}\nExpires: ${expires}\nPreferred-Languages: en\nCanonical: ${absUrl('/.well-known/security.txt')}\n`);
fs.writeFileSync(path.join(DIST, 'site.webmanifest'), JSON.stringify({
  name: SITE.name,
  short_name: 'Plavio',
  description: SITE.description,
  start_url: '/',
  scope: '/',
  display: 'browser',
  background_color: '#0b0b0d',
  theme_color: SITE.themeColor,
  icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }, { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }]
}, null, 2) + '\n');

// HTTP headers, caching and noindex rules for the Markdown copies live in vercel.json (the site is hosted on Vercel).


console.log(`Built ${builtRoutes.length} routes (${indexableUrls.length} indexable in sitemap.xml, ${videoSitemapEntries.length} in video-sitemap.xml), llms.txt, llms-full.txt, feed.xml and ${INSIGHTS.length} Markdown guides -> ${DIST}`);
if (!SITE.formEndpoint) console.warn('NOTE: formEndpoint is empty in src/_data/site.json, so neither the contact form nor the final-quality form delivers anything to you yet.');
