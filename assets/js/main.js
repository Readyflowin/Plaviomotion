(() => {
  'use strict';

  /* Config injected from src/_data/site.json into window.PM_CONFIG */
  const CONFIG = Object.assign({
    formEndpoint: '',
    contactEmail: '',
    bookingUrl: ''
  }, window.PM_CONFIG || {});

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // All videos come from Cloudflare R2: 'full' is the click-to-watch film, 'preview' the small silent autoplay clip.
  const videoUrl = (kind, name) => {
    const v = CONFIG.videos;
    return kind === 'full' ? `${v.base}/${v.folder}/${v.hosted[name]}.mp4` : `${v.base}/preview/${name}.mp4`;
  };
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const canAutoplay = !reduceMotion && !saveData;
  const unit = () => parseFloat(getComputedStyle(root).fontSize) / 10;

  /* ------------------------------------------------------------ UTM / landing-page capture for lead attribution */
  try {
    const params = new URLSearchParams(location.search);
    if (!sessionStorage.getItem('pm_landing')) sessionStorage.setItem('pm_landing', location.pathname + location.search);
    if (!sessionStorage.getItem('pm_referrer') && document.referrer) sessionStorage.setItem('pm_referrer', document.referrer);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(k => {
      const v = params.get(k);
      if (v) sessionStorage.setItem('pm_' + k, v);
    });
  } catch { /* storage blocked */ }

  /* ------------------------------------------------------------ smooth scroll */
  // Lenis loads async from its CDN, so this script never waits for it: smooth scroll attaches whenever it arrives.
  let lenis = null;
  const initLenis = () => {
    if (lenis || !window.Lenis || reduceMotion) return;
    lenis = new Lenis({ lerp: 0.14, smoothWheel: true });
    const raf = t => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
    const menuEl = document.getElementById('mobileMenu');
    if (root.classList.contains('intro-on') || (menuEl && !menuEl.hidden)) lenis.stop();
  };
  initLenis();
  if (!lenis) { const ls = document.getElementById('lenisJs'); if (ls) ls.addEventListener('load', initLenis, { once: true }); }
  let glideTimer = 0;
  const scrollToY = (target, immediate = false) => {
    const off = -(unit() * 8);
    if (lenis) {
      // Longer trips take a little longer, and every trip starts and ends gently.
      const dist = Math.abs(typeof target === 'number' ? target - scrollY : target.getBoundingClientRect().top + off);
      lenis.scrollTo(target, {
        immediate, force: true, offset: typeof target === 'number' ? 0 : off,
        duration: Math.min(1.9, 0.7 + dist / 3600), easing: t => (1 - Math.cos(Math.PI * t)) / 2,
        onComplete: () => root.classList.remove('gliding')
      });
      // Decorative loops hold still during the trip, so the browser only has to draw the page itself.
      if (!immediate) { root.classList.add('gliding'); clearTimeout(glideTimer); glideTimer = setTimeout(() => root.classList.remove('gliding'), 2200); }
    } else {
      const y = typeof target === 'number' ? target : target.getBoundingClientRect().top + scrollY + off;
      scrollTo({ top: y, behavior: immediate || reduceMotion ? 'auto' : 'smooth' });
    }
  };

  /* ------------------------------------------------------------ logo copies (footer, contact panel) */
  const logo = $('.brand .pm-logo');
  if (logo) {
    const markHTML = $$('.pm-f', logo).map(p => p.outerHTML).join('');
    $$('svg.mark-only').forEach(s => { if (!s.innerHTML.trim()) s.innerHTML = markHTML; });
    $$('svg.mega-word').forEach(s => { if (!s.innerHTML.trim()) s.innerHTML = $$('.pm-l', logo).map(p => `<path d="${p.getAttribute('d')}"/>`).join(''); });
  }
  $$('.mega-grid').forEach(g => {
    const row = Array(18).fill('plavio motion').join('  ·  ');
    g.innerHTML = Array(10).fill(0).map((_, i) => `<div style="margin-left:${(i % 2) * -4}rem">${row}</div>`).join('');
  });
  const yr = $('#year'); if (yr) yr.textContent = new Date().getFullYear();

  /* ------------------------------------------------------------ reveal on scroll */
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      io.unobserve(e.target);
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -5% 0px' });
  $$('[data-reveal]').forEach(el => {
    const sibs = [...el.parentElement.children].filter(c => c.hasAttribute('data-reveal'));
    const i = sibs.indexOf(el);
    if (i > 0) el.style.setProperty('--rd', (Math.min(i, 6) * 0.06).toFixed(2) + 's');
  });
  let armed = false;
  const armReveals = () => { if (armed) return; armed = true; $$('[data-reveal]').forEach(el => io.observe(el)); };

  /* ------------------------------------------------------------ INTRO: every homepage load (and reload), non-trapping */
  const intro = $('#intro');
  const introBtn = $('#introSkipBtn');
  if ('scrollRestoration' in history && intro) history.scrollRestoration = 'manual';
  const finishIntro = () => {
    root.classList.remove('intro-on', 'intro-play', 'intro-exit', 'intro-skip');
    root.classList.add('intro-done');
    if (intro) intro.remove();
    if (introBtn) introBtn.remove();
    if (lenis) lenis.start();
    armReveals();
    // Re-check autoplay videos once the intro is gone and again after the hero has slid into place,
    // so an in-view video never stays idle because its first visibility check ran mid-intro.
    recheckVideos(); setTimeout(recheckVideos, 1300);
    const t = location.hash && document.getElementById(location.hash.slice(1));
    if (t) scrollToY(t, true);
  };
  const runIntro = () => {
    if (!intro || !logo || reduceMotion || location.hash) { finishIntro(); return; }
    scrollTo(0, 0);
    if (lenis) lenis.stop();
    const r = logo.getBoundingClientRect();
    const big = Math.min(innerWidth * (innerWidth < 700 ? 0.84 : 0.6), 860);
    const s = big / r.width;
    const tx = (innerWidth - big) / 2 - r.left;
    const ty = (innerHeight - r.height * s) / 2 - r.top;
    logo.style.width = big + 'px';
    logo.style.transform = `translate(${tx}px, ${ty}px)`;
    void logo.offsetWidth;
    root.classList.add('intro-play');

    let done = false;
    const toNav = () => {
      if (done) return; done = true;
      cleanup();
      root.classList.add('intro-exit');
      logo.style.transition = 'transform 0.9s cubic-bezier(.77,0,.18,1)';
      logo.style.transform = `translate(0px, 0px) scale(${1 / s})`;
      setTimeout(armReveals, 280);
      setTimeout(() => { logo.removeAttribute('style'); finishIntro(); }, 950);
    };
    const timer = setTimeout(toNav, 2550);
    const skip = () => { clearTimeout(timer); root.classList.add('intro-skip'); setTimeout(toNav, 40); };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    const cleanup = () => evs.forEach(ev => removeEventListener(ev, skip));
    evs.forEach(ev => addEventListener(ev, skip, { passive: true }));
    if (introBtn) introBtn.addEventListener('click', skip, { once: true });
  };

  /* ------------------------------------------------------------ nav + mobile menu */
  const nav = $('#nav');
  if (nav) {
    // Observers instead of scroll listeners: measuring the page on every scroll step forced a full layout each time.
    const mark = document.createElement('i');
    mark.setAttribute('aria-hidden', 'true');
    mark.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:40px;pointer-events:none';
    document.body.prepend(mark);
    new IntersectionObserver(([e]) => nav.classList.toggle('scrolled', !e.isIntersecting)).observe(mark);
    const themed = $$('[data-theme]').filter(el => el !== nav);
    let themeIO = null;
    const watchTheme = () => {
      if (themeIO) themeIO.disconnect();
      const y = Math.round(nav.offsetHeight / 2);
      themeIO = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) nav.dataset.theme = e.target.dataset.theme; }),
        { rootMargin: `-${y}px 0px -${Math.max(0, innerHeight - y - 1)}px 0px` });
      themed.forEach(el => themeIO.observe(el));
    };
    watchTheme();
    let themeTimer = 0;
    addEventListener('resize', () => { clearTimeout(themeTimer); themeTimer = setTimeout(watchTheme, 150); });
  }

  /* ------------------------------------------------------------ looping decorations rest while they are off screen */
  const restIO = new IntersectionObserver(entries => entries.forEach(e => e.target.classList.toggle('resting', !e.isIntersecting)), { rootMargin: '80px' });
  $$('.flow-card, .marquee, .side-mark').forEach(el => restIO.observe(el));
  const menuBtn = $('#menuBtn'), menu = $('#mobileMenu');
  if (menuBtn && menu) {
    const setMenu = open => {
      menuBtn.setAttribute('aria-expanded', open); menu.hidden = !open;
      if (lenis) open ? lenis.stop() : lenis.start();
      document.body.style.overflow = open ? 'hidden' : '';
    };
    menuBtn.addEventListener('click', () => setMenu(menu.hidden));
    menu.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); menuBtn.focus(); } });
  }

  /* ------------------------------------------------------------ hero orbit (homepage only; stops completely on reduced motion) */
  const orbit = $('#orbit');
  const reel = $('.reel-frame');
  if (orbit && reel) {
    const FRAMES = ['inngest', 'qstash', 'sprinto', 'tinybird', 'infisical', 'jam'];
    const ring = $('.orbit-ring', orbit);
    const itemsWrap = $('.orbit-items', orbit);
    const items = FRAMES.map((name, i) => {
      const el = document.createElement('div');
      el.className = 'o-item';
      el.innerHTML = `<div class="o-dot" style="background-image:url(/assets/posters/thumb-${name}.webp)"></div>`;
      itemsWrap.appendChild(el);
      return { el, base: i * (360 / FRAMES.length) };
    });
    let geo = { cx: 0, cy: 0, rx: 0, ry: 0 };
    const layoutOrbit = () => {
      const card = reel.offsetParent;
      if (!card) return;
      const r = { left: card.offsetLeft + reel.offsetLeft, top: card.offsetTop + reel.offsetTop, width: reel.offsetWidth, height: reel.offsetHeight };
      const stacked = innerWidth <= 1100;
      const fw = r.width * (stacked ? 0.2 : 0.22);
      geo = { cx: r.left + r.width * (stacked ? 0.5 : 0.42), cy: r.top + r.height * 0.9, rx: r.width * (stacked ? 0.4 : 0.6), ry: r.height * 0.3 };
      orbit.style.setProperty('--fw', fw + 'px');
      Object.assign(ring.style, { left: geo.cx - geo.rx - fw * 0.35 + 'px', top: geo.cy - geo.ry - fw * 0.12 + 'px', width: (geo.rx + fw * 0.35) * 2 + 'px', height: (geo.ry + fw * 0.12) * 2 + 'px' });
    };
    const paintOrbit = () => {
      items.forEach(it => {
        const a = (it.base + rot) * Math.PI / 180;
        const depth = (Math.sin(a) + 1) / 2;
        const x = geo.cx + geo.rx * Math.cos(a), y = geo.cy + geo.ry * Math.sin(a);
        const s = 0.62 + 0.5 * depth;
        it.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)}) rotate(${(-Math.cos(a) * 5).toFixed(2)}deg)`;
        it.el.style.opacity = (0.3 + 0.7 * depth).toFixed(3);
        const z = depth > 0.5 ? 4 : 2;
        if (it.z !== z) it.el.style.zIndex = it.z = z;
      });
    };
    let rot = 0, last = performance.now(), orbitVisible = true;
    layoutOrbit(); paintOrbit();
    addEventListener('resize', () => { layoutOrbit(); paintOrbit(); });
    addEventListener('load', () => { layoutOrbit(); paintOrbit(); });
    if (!reduceMotion) {
      new IntersectionObserver(([e]) => { orbitVisible = e.isIntersecting; }).observe(orbit.parentElement);
      const tickOrbit = now => {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (orbitVisible && !document.hidden && !root.classList.contains('gliding')) {
          const vel = lenis ? Math.abs(lenis.velocity || 0) : 0;
          rot += (9 + Math.min(60, vel * 2.5)) * dt;
          paintOrbit();
        }
        requestAnimationFrame(tickOrbit);
      };
      requestAnimationFrame(tickOrbit);
    }
  }

  /* ------------------------------------------------------------ marquee duplicate */
  $$('.marquee-track').forEach(t => { t.innerHTML += t.innerHTML; });

  /* ------------------------------------------------------------ mirror statements */
  const mirrorItems = $$('.mirror-list li');
  if (mirrorItems.length) {
    const mio = new IntersectionObserver(entries => entries.forEach(e => e.target.classList.toggle('on', e.isIntersecting)),
      { rootMargin: '-42% 0px -42% 0px' });
    mirrorItems.forEach(li => mio.observe(li));
  }

  /* ------------------------------------------------------------ process accordion */
  const sumTitle = $('#sumTitle'), sumRows = $('#sumRows');
  const accItems = $$('.how-acc li');
  if (sumTitle && sumRows && accItems.length) {
    const STEPS = [
      ['Research notes', [['Audience', 'Platform leads at Series A–C SaaS'], ['Pain', 'Failed jobs eat sprint time'], ['Category', 'Rivals lead with config, not outcomes'], ['Angle', 'Show reliability you can see']]],
      ['Content plan', [['Hero', '60s product explainer'], ['Launch', 'Feature film + 3 cutdowns'], ['Social', 'Weekly short-form series'], ['Channels', 'Site · LinkedIn · X · YouTube']]],
      ['Script v2', [['Hook', '“One API failure. Whole app down.”'], ['Beat 2', 'Show the failure, then the retry'], ['Style', 'Tactile 3D, product-true UI'], ['CTA', 'Build with confidence']]],
      ['In production', [['Style frames', 'Approved ✓'], ['Animation', 'Shots 6 of 9'], ['Sound', 'Design + mix queued'], ['Formats', '16:9 · 9:16 · 1:1']]],
      ['Next round', [['Repurposed', '1 film → platform-native cuts'], ['Review', 'Hooks, retention, replies'], ['Keep', 'Problem-first openers'], ['Next', 'Two new angles to test']]]
    ];
    const renderSummary = (i, animate) => {
      const [title, rows] = STEPS[i];
      const paint = () => {
        sumTitle.textContent = title;
        sumRows.innerHTML = rows.map(([k, v]) => `<div class="sum-row"><span>${k}</span>${v}</div>`).join('');
        sumRows.classList.remove('swap');
      };
      if (!animate) return paint();
      sumRows.classList.add('swap');
      setTimeout(paint, 260);
    };
    renderSummary(0, false);
    accItems.forEach((li, i) => $('button', li).addEventListener('click', () => {
      if (li.classList.contains('open')) return;
      accItems.forEach(o => { o.classList.toggle('open', o === li); $('button', o).setAttribute('aria-expanded', o === li); });
      renderSummary(i, true);
    }));
  }

  /* ------------------------------------------------------------ lazy inline videos */
  const load = v => { if (!v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src; };
  // Remember which videos should be playing, so they resume after the tab was in the background
  // or after the browser refused a play() call (it retries once the video can play).
  const wantPlay = new Set();
  const playerOpen = () => { const d = document.getElementById('player'); return !!(d && d.open); };
  const tryPlay = v => {
    wantPlay.add(v);
    if (document.hidden || playerOpen()) return;
    const p = v.play();
    if (p) p.catch(() => v.addEventListener('canplay', () => { if (wantPlay.has(v) && !document.hidden && !playerOpen()) v.play().catch(() => {}); }, { once: true }));
  };
  const stopPlay = v => { wantPlay.delete(v); if (!v.paused) v.pause(); };
  // Start a video only once it has stayed in view for a moment and the page is not racing past it.
  const waiting = new Map();
  const unsettle = v => { clearTimeout(waiting.get(v)); waiting.delete(v); };
  const settle = (v, go) => {
    if (waiting.has(v)) return;
    const check = () => {
      if (lenis && Math.abs(lenis.velocity || 0) > 12) { waiting.set(v, setTimeout(check, 120)); return; }
      waiting.delete(v); go();
    };
    waiting.set(v, setTimeout(check, 140));
  };
  const vio = new IntersectionObserver(entries => entries.forEach(e => {
    const v = e.target;
    if (e.isIntersecting && e.intersectionRatio >= 0.3) {
      if (canAutoplay) settle(v, () => { load(v); tryPlay(v); });
    } else { unsettle(v); stopPlay(v); }
  }), { threshold: [0, 0.3, 0.6] });
  $$('video.vid').forEach(v => vio.observe(v));
  function recheckVideos() { $$('video.vid').forEach(v => { vio.unobserve(v); vio.observe(v); }); }

  const dirPair = $('#dirPair');
  if (dirPair) {
    const pair = $$('video', dirPair);
    let pairStarted = false;
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && canAutoplay) settle(dirPair, () => {
        pair.forEach(load);
        if (!pairStarted) { pairStarted = true; pair.forEach(v => { v.currentTime = 0; }); }
        pair.forEach(tryPlay);
      });
      else { unsettle(dirPair); pair.forEach(stopPlay); }
    }, { threshold: 0.35 }).observe(dirPair);
    if (pair.length === 2) pair[0].addEventListener('timeupdate', () => {
      const [a, b] = pair;
      if (!b.paused && Math.abs(b.currentTime - a.currentTime) > 0.35 && a.currentTime < b.duration - 0.5) b.currentTime = a.currentTime;
    });
  }

  /* ------------------------------------------------------------ selected work showcase */
  const stage = $('#stageVideo'), bar = $('#stageProgress');
  const projects = $$('#projects li');
  if (stage && bar && projects.length) {
    let cur = 0, stageVisible = false;
    const selectProject = (i, user) => {
      cur = i;
      projects.forEach((li, k) => { li.classList.toggle('active', k === i); $('button', li).setAttribute('aria-expanded', k === i); });
      const name = projects[i].dataset.video;
      stage.classList.add('fading');
      setTimeout(() => {
        stage.poster = `/assets/posters/${name}.webp`;
        stage.dataset.src = videoUrl('preview', name);
        stage.removeAttribute('src'); bar.style.transform = 'scaleX(0)';
        if (stageVisible && canAutoplay) { stage.src = stage.dataset.src; tryPlay(stage); }
        else if (user && !canAutoplay) stage.load();
        stage.classList.remove('fading');
      }, 280);
    };
    stage.dataset.src = videoUrl('preview', projects[0].dataset.video);
    projects.forEach((li, i) => $('button', li).addEventListener('click', () => { if (i !== cur) selectProject(i, true); }));
    stage.addEventListener('timeupdate', () => { if (stage.duration) bar.style.transform = `scaleX(${(stage.currentTime / stage.duration).toFixed(4)})`; });
    stage.addEventListener('ended', () => selectProject((cur + 1) % projects.length));
    new IntersectionObserver(([e]) => {
      stageVisible = e.isIntersecting;
      if (stageVisible && canAutoplay) settle(stage, () => { load(stage); tryPlay(stage); });
      else { unsettle(stage); stopPlay(stage); }
    }, { threshold: 0.35 }).observe(stage);
    const openCurrent = () => { const li = projects[cur]; openPlayer(li.dataset.video, li.dataset.title); };
    const ss = $('#stageSound'); if (ss) ss.addEventListener('click', openCurrent);
    stage.addEventListener('click', openCurrent);
  }

  /* ------------------------------------------------------------ full-screen player modal */
  const dlg = $('#player'), pv = $('#playerVideo');
  const pausedByPlayer = [];
  function openPlayer(name, title, vertical) {
    if (!dlg || !pv) return;
    $$('video').forEach(v => { if (v !== pv && !v.paused) { v.pause(); pausedByPlayer.push(v); } });
    dlg.classList.toggle('vertical', !!vertical);
    const pt = $('#playerTitle'); if (pt) pt.textContent = title || '';
    pv.poster = `/assets/posters/${name}.webp`;
    if (pv.getAttribute('src') !== videoUrl('full', name)) pv.src = videoUrl('full', name);
    pv.muted = false;
    if (lenis) lenis.stop();
    dlg.showModal();
    pv.play().catch(() => {});
  }
  if (dlg && pv) {
    dlg.addEventListener('close', () => {
      pv.pause(); pv.removeAttribute('src'); pv.load();
      if (lenis) lenis.start();
      pausedByPlayer.splice(0).forEach(v => { if (wantPlay.has(v)) tryPlay(v); });
    });
    const pc = $('#playerClose'); if (pc) pc.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-watch]');
    if (b) openPlayer(b.dataset.watch, b.dataset.title, b.hasAttribute('data-vertical'));
  });
  // Pointing at a Watch button starts the download, so the film is usually ready by the time it is clicked.
  if (dlg && pv && !saveData) document.addEventListener('pointerover', e => {
    const b = e.target.closest && e.target.closest('[data-watch]');
    if (!b || dlg.open) return;
    const u = videoUrl('full', b.dataset.watch);
    if (pv.getAttribute('src') !== u) { pv.preload = 'auto'; pv.src = u; }
  }, { passive: true });

  /* ------------------------------------------------------------ "final quality" form -> Google Drive folder */
  const qd = $('#quality'), qf = $('#qualityForm'), qdone = $('#qualityDone');
  if (qd && qf && qdone) {
    const err = $('.quality-err', qf), send = $('button[type=submit]', qf), sendLabel = send.textContent;
    const seen = () => { try { return localStorage.getItem('pm_quality') === '1'; } catch { return false; } };
    const showDone = () => { qf.hidden = true; qdone.hidden = false; };
    document.addEventListener('click', e => {
      if (!e.target.closest('[data-quality]')) return;
      $$('video').forEach(v => { if ((v === pv || v.controls) && !v.paused) v.pause(); });
      if (seen()) showDone();
      if (lenis) lenis.stop();
      qd.showModal();
    });
    $('#qualityClose').addEventListener('click', () => qd.close());
    qd.addEventListener('pointerdown', e => { if (e.target === qd) qd.close(); });
    qd.addEventListener('close', () => { if (lenis && !(dlg && dlg.open)) lenis.start(); });
    qf.addEventListener('input', e => { e.target.classList.remove('invalid'); err.textContent = ''; });
    qf.addEventListener('submit', async e => {
      e.preventDefault();
      const f = qf.elements, val = k => f[k].value.trim();
      if (val('fax_number')) return;
      const bad = [];
      if (!val('name')) bad.push(f.name);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val('email'))) bad.push(f.email);
      [f.name, f.email].forEach(i => i.classList.toggle('invalid', bad.includes(i)));
      if (bad.length) { err.textContent = 'Please add your name and a valid email.'; bad[0].focus(); return; }
      if (!val('intent')) { err.textContent = 'Please pick what brings you here.'; f.intent[0].focus(); return; }
      if (CONFIG.formEndpoint) {
        const getS = k => { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } };
        send.disabled = true; send.textContent = 'One moment…';
        const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 8000);
        try {
          await fetch(CONFIG.formEndpoint, {
            method: 'POST', signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ form: 'final-quality', name: val('name'), email: val('email'), website: val('website'), intent: val('intent'), film: ($('#playerTitle') || {}).textContent || document.title, page: location.pathname, landingPage: getS('pm_landing'), referrer: getS('pm_referrer') })
          });
        } catch { /* a network problem on our side should not keep the visitor from the films */ }
        clearTimeout(to);
        send.disabled = false; send.textContent = sendLabel;
      }
      try { localStorage.setItem('pm_quality', '1'); } catch { /* storage blocked */ }
      showDone(); qdone.focus();
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) $$('video').forEach(v => v !== pv && v.pause());
    else wantPlay.forEach(tryPlay);
  });

  /* ------------------------------------------------------------ booking + contact links from CONFIG */
  if (CONFIG.bookingUrl) $$('[data-book]').forEach(a => {
    if (a.dataset.book === 'external') { a.href = CONFIG.bookingUrl; a.target = '_blank'; a.rel = 'noopener'; }
  });
  const cl = $('#contactLinks');
  if (cl) {
    if (CONFIG.contactEmail) cl.insertAdjacentHTML('beforeend', `<li><a href="mailto:${CONFIG.contactEmail}">${CONFIG.contactEmail}</a></li>`);
    if (CONFIG.bookingUrl) cl.insertAdjacentHTML('beforeend', `<li><a href="/book-a-call/">Book a call</a></li>`);
  }
  $$('[data-need]').forEach(a => a.addEventListener('click', () => {
    const box = $(`.needs input[data-key="${a.dataset.need}"]`);
    if (box) box.checked = true;
  }));

  /* ------------------------------------------------------------ honest contact form (never fakes success) */
  const form = $('#contactForm');
  if (form) {
    const ok = $('.form-ok', form), submitBtn = $('button[type=submit]', form);
    const defaultLabel = submitBtn.textContent;
    form.addEventListener('submit', async e => {
      e.preventDefault();
      ok.classList.remove('err');
      form.classList.remove('sent');
      const name = form.elements.name, email = form.elements.email, hp = form.elements.website_url;
      if (hp && hp.value.trim()) {
        ok.textContent = 'Unable to submit right now. Please try again later.';
        ok.classList.add('err');
        return;
      }
      const bad = [];
      if (!name.value.trim()) bad.push(name);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) bad.push(email);
      [name, email].forEach(f => f.classList.toggle('invalid', bad.includes(f)));
      if (bad.length) { ok.textContent = 'Please add your name and a valid work email.'; ok.classList.add('err'); bad[0].focus(); return; }

      const getS = k => { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } };
      const data = {
        name: name.value.trim(),
        email: email.value.trim(),
        company: form.elements.company ? form.elements.company.value.trim() : '',
        needs: $$('.needs input:checked', form).map(i => i.value),
        message: form.elements.message ? form.elements.message.value.trim() : '',
        landingPage: getS('pm_landing'),
        referrer: getS('pm_referrer'),
        utm_source: getS('pm_utm_source'),
        utm_medium: getS('pm_utm_medium'),
        utm_campaign: getS('pm_utm_campaign'),
        submissionPage: location.pathname
      };

      if (!CONFIG.formEndpoint) {
        if (CONFIG.contactEmail) {
          const body = `Name: ${data.name}\nEmail: ${data.email}\nCompany: ${data.company}\nNeeds: ${data.needs.join(', ')}\n\n${data.message}`;
          ok.innerHTML = `Direct form submission is not connected yet — <a href="mailto:${CONFIG.contactEmail}?subject=${encodeURIComponent('Project inquiry — ' + (data.company || data.name))}&body=${encodeURIComponent(body)}" style="text-decoration:underline;color:#fff">email ${CONFIG.contactEmail} directly</a>.`;
        } else {
          ok.textContent = 'This inquiry form is not connected to a live endpoint yet. Configure formEndpoint and contactEmail in src/_data/site.json before launch.';
        }
        ok.classList.add('err');
        return;
      }

      submitBtn.disabled = true; submitBtn.textContent = 'Sending…';
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 10000);
      try {
        const res = await fetch(CONFIG.formEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(data),
          signal: ctrl.signal
        });
        clearTimeout(to);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        form.classList.add('sent');
        ok.textContent = `Thanks, ${data.name.split(' ')[0]} — redirecting…`;
        submitBtn.textContent = 'Sent ✓';
        setTimeout(() => { location.href = '/thank-you/?type=inquiry'; }, 400);
      } catch {
        clearTimeout(to);
        ok.textContent = CONFIG.contactEmail
          ? `Submission failed. Please try again or email ${CONFIG.contactEmail} directly.`
          : 'Submission failed. Please check your connection and try again.';
        ok.classList.add('err');
        submitBtn.disabled = false; submitBtn.textContent = defaultLabel;
      }
    });
    $$('input, textarea', form).forEach(f => f.addEventListener('input', () => f.classList.remove('invalid')));
  }

  /* ------------------------------------------------------------ accessible static-HTML FAQ tabs & accordions */
  const faqTabs = $$('.faq-tabs > button[role="tab"]');
  const faqPanels = $$('.faq-panel[role="tabpanel"]');
  if (faqTabs.length && faqPanels.length) {
    const activateTab = (idx, focus) => {
      faqTabs.forEach((b, k) => {
        const active = k === idx;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active);
        b.setAttribute('tabindex', active ? '0' : '-1');
        if (active && focus) b.focus();
      });
      faqPanels.forEach((p, k) => {
        p.hidden = k !== idx;
        if (k === idx) $$('.faq-item.open .faq-a', p).forEach(body => { body.style.maxHeight = body.scrollHeight + 'px'; });
      });
    };
    faqTabs.forEach((b, idx) => {
      b.addEventListener('click', () => activateTab(idx, false));
      b.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); activateTab((idx + 1) % faqTabs.length, true); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); activateTab((idx - 1 + faqTabs.length) % faqTabs.length, true); }
      });
    });
    $$('.faq-item').forEach(it => {
      const btn = $('button', it), body = $('.faq-a', it);
      if (!btn || !body) return;
      if (it.classList.contains('open')) body.style.maxHeight = body.scrollHeight + 'px';
      btn.addEventListener('click', () => {
        const panel = it.closest('.faq-panel');
        const willOpen = !it.classList.contains('open');
        $$('.faq-item', panel).forEach(o => {
          o.classList.remove('open');
          const ob = $('.faq-a', o), obt = $('button', o);
          if (ob) ob.style.maxHeight = 0;
          if (obt) obt.setAttribute('aria-expanded', 'false');
        });
        if (willOpen) {
          it.classList.add('open');
          body.style.maxHeight = body.scrollHeight + 'px';
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
    addEventListener('resize', () => $$('.faq-item.open .faq-a').forEach(b => { b.style.maxHeight = b.scrollHeight + 'px'; }));
    activateTab(0, false);
  }

  /* ------------------------------------------------------------ simple category filters (/work/ & /insights/) */
  $$('[data-filter-group]').forEach(group => {
    const key = group.dataset.filterGroup;
    const btns = $$('button[data-filter]', group);
    const cards = $$(`[data-filter-item="${key}"]`);
    btns.forEach(b => b.addEventListener('click', () => {
      const f = b.dataset.filter;
      btns.forEach(o => { o.classList.toggle('active', o === b); o.setAttribute('aria-pressed', o === b); });
      cards.forEach(c => {
        const cats = (c.dataset.categories || '').split(/\s+/);
        c.hidden = f !== 'all' && !cats.includes(f);
      });
      $$('[data-filter-section]').forEach(s => { s.hidden = !$('[data-filter-item]:not([hidden])', s); });
    }));
  });

  /* ------------------------------------------------------------ thank-you context copy */
  const tyTitle = $('#tyTitle'), tyBody = $('#tyBody');
  if (tyTitle && tyBody) {
    const type = new URLSearchParams(location.search).get('type');
    if (type === 'call') {
      tyTitle.textContent = 'Your call is booked.';
      tyBody.textContent = 'Check your inbox for the calendar invite and meeting link. While you wait, feel free to watch two of our films below.';
    }
  }

  /* ------------------------------------------------------------ footer mega wordmark parallax */
  const mega = $('.mega-word');
  if (mega && !reduceMotion) {
    let megaOn = false;
    const tickMega = () => {
      if (!megaOn) return;
      const r = mega.parentElement.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (innerHeight - r.top) / (r.height + innerHeight * 0.4)));
      mega.style.transform = `translate(-50%, ${((1 - p) * 8 * unit()).toFixed(1)}px)`;
      requestAnimationFrame(tickMega);
    };
    new IntersectionObserver(([en]) => { const was = megaOn; megaOn = en.isIntersecting; if (megaOn && !was) requestAnimationFrame(tickMega); }).observe(mega.parentElement);
  }

  /* ------------------------------------------------------------ smooth in-page anchor links only */
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.metaKey || e.ctrlKey) return;
    const id = a.getAttribute('href').slice(1);
    if (!id || id === 'top') { e.preventDefault(); scrollToY(0); return; }
    const t = document.getElementById(id);
    if (t) { e.preventDefault(); scrollToY(t); history.replaceState(null, '', '#' + id); }
  });

  /* ------------------------------------------------------------ go */
  let started = false;
  const start = () => { if (!started) { started = true; runIntro(); } };
  if (intro && document.fonts && document.fonts.ready) Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 250))]).then(start);
  else start();
})();
