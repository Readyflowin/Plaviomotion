(() => {
  'use strict';

  /* ============================================================ CONFIG — fill these in before going live */
  const CONFIG = {
    formEndpoint: '',  // URL that accepts a JSON POST of the inquiry (e.g. Formspree, Basin, your own API)
    contactEmail: '',  // e.g. hello@yourdomain.com — mailto fallback for the form + shown in the footer
    bookingUrl: '',    // e.g. a Cal.com / Calendly link — every "Book a call" button opens it when set
  };

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const canAutoplay = !reduceMotion && !saveData;
  const unit = () => parseFloat(getComputedStyle(root).fontSize) / 10; // px per design-px

  /* ------------------------------------------------------------ smooth scroll */
  let lenis = null;
  if (window.Lenis && !reduceMotion) {
    lenis = new Lenis({ duration: 1.2, easing: t => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true });
    const raf = t => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
  const scrollToY = (target, immediate = false) => {
    const off = -(unit() * 8);
    if (lenis) lenis.scrollTo(target, { immediate, force: true, offset: typeof target === 'number' ? 0 : off });
    else {
      const y = typeof target === 'number' ? target : target.getBoundingClientRect().top + scrollY + off;
      scrollTo({ top: y, behavior: immediate || reduceMotion ? 'auto' : 'smooth' });
    }
  };

  /* ------------------------------------------------------------ logo copies (footer, contact panel) */
  const logo = $('.brand .pm-logo');
  const markHTML = $$('.pm-f', logo).map(p => p.outerHTML).join('');
  $$('svg.mark-only').forEach(s => { s.innerHTML = markHTML; });
  $$('svg.mega-word').forEach(s => { s.innerHTML = $$('.pm-l', logo).map(p => `<path d="${p.getAttribute('d')}"/>`).join(''); });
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
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  $$('[data-reveal]').forEach(el => {
    const sibs = [...el.parentElement.children].filter(c => c.hasAttribute('data-reveal'));
    const i = sibs.indexOf(el);
    if (i > 0) el.style.setProperty('--rd', (i * 0.08).toFixed(2) + 's');
  });
  let armed = false;
  const armReveals = () => { if (armed) return; armed = true; $$('[data-reveal]').forEach(el => io.observe(el)); };

  /* ------------------------------------------------------------ INTRO: logo builds itself, then flies into the nav */
  const intro = $('#intro');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const finishIntro = () => {
    root.classList.remove('intro-on', 'intro-play', 'intro-exit', 'intro-skip');
    root.classList.add('intro-done');
    if (intro) intro.remove();
    if (lenis) lenis.start();
    armReveals();
    const t = location.hash && document.getElementById(location.hash.slice(1));
    if (t) scrollToY(t);
  };
  const runIntro = () => {
    if (reduceMotion || !intro) { finishIntro(); return; }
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
      logo.style.transition = 'transform 1.15s cubic-bezier(.77,0,.18,1)';
      logo.style.transform = `translate(0px, 0px) scale(${1 / s})`;
      setTimeout(armReveals, 380);
      setTimeout(() => { logo.removeAttribute('style'); finishIntro(); }, 1200);
    };
    const timer = setTimeout(toNav, 2650);
    const skip = () => { clearTimeout(timer); root.classList.add('intro-skip'); setTimeout(toNav, 60); };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    const cleanup = () => evs.forEach(ev => removeEventListener(ev, skip));
    evs.forEach(ev => addEventListener(ev, skip, { passive: true }));
  };

  /* ------------------------------------------------------------ nav */
  const nav = $('#nav');
  const onScrollNav = () => nav.classList.toggle('scrolled', scrollY > 40);
  addEventListener('scroll', onScrollNav, { passive: true }); onScrollNav();
  const menuBtn = $('#menuBtn'), menu = $('#mobileMenu');
  const setMenu = open => {
    menuBtn.setAttribute('aria-expanded', open); menu.hidden = !open;
    if (lenis) open ? lenis.stop() : lenis.start();
    document.body.style.overflow = open ? 'hidden' : '';
  };
  menuBtn.addEventListener('click', () => setMenu(menu.hidden));
  menu.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });

  /* ------------------------------------------------------------ carousel of work frames circling the hero reel */
  const FRAMES = ['inngest', 'luminos', 'sprinto', 'unstructured', 'drive', 'cytix'];
  const orbit = $('#orbit');
  const ring = $('.orbit-ring', orbit);
  const itemsWrap = $('.orbit-items', orbit);
  const reel = $('.reel-frame');
  const items = FRAMES.map((name, i) => {
    const el = document.createElement('div');
    el.className = 'o-item';
    el.innerHTML = `<div class="o-dot" style="background-image:url(assets/posters/thumb-${name}.webp)"></div>`;
    itemsWrap.appendChild(el);
    return { el, base: i * (360 / FRAMES.length) };
  });
  let geo = { cx: 0, cy: 0, rx: 0, ry: 0 };
  const layoutOrbit = () => {
    // layout box (ignores the reveal/hover transforms on the reel card)
    const card = reel.offsetParent;
    const r = { left: card.offsetLeft + reel.offsetLeft, top: card.offsetTop + reel.offsetTop, width: reel.offsetWidth, height: reel.offsetHeight };
    const stacked = innerWidth <= 1100;
    const fw = r.width * (stacked ? 0.2 : 0.22);
    geo = { cx: r.left + r.width * (stacked ? 0.5 : 0.42), cy: r.top + r.height * 0.9, rx: r.width * (stacked ? 0.4 : 0.6), ry: r.height * 0.3 };
    orbit.style.setProperty('--fw', fw + 'px');
    Object.assign(ring.style, { left: geo.cx - geo.rx - fw * 0.35 + 'px', top: geo.cy - geo.ry - fw * 0.12 + 'px', width: (geo.rx + fw * 0.35) * 2 + 'px', height: (geo.ry + fw * 0.12) * 2 + 'px' });
  };
  layoutOrbit();
  addEventListener('resize', layoutOrbit);
  addEventListener('load', layoutOrbit);

  let rot = 0, last = performance.now(), orbitVisible = true;
  new IntersectionObserver(([e]) => { orbitVisible = e.isIntersecting; }).observe(orbit.parentElement);
  const tickOrbit = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (orbitVisible && !document.hidden) {
      const vel = lenis ? Math.abs(lenis.velocity || 0) : 0;
      rot += (reduceMotion ? 2 : 9 + Math.min(60, vel * 2.5)) * dt;   // deg / s
      items.forEach(it => {
        const a = (it.base + rot) * Math.PI / 180;
        const depth = (Math.sin(a) + 1) / 2;                          // 0 = behind the reel, 1 = in front
        const x = geo.cx + geo.rx * Math.cos(a), y = geo.cy + geo.ry * Math.sin(a);
        const s = 0.62 + 0.5 * depth;
        it.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)}) rotate(${(-Math.cos(a) * 5).toFixed(2)}deg)`;
        it.el.style.opacity = (0.3 + 0.7 * depth).toFixed(3);
        it.el.style.zIndex = depth > 0.5 ? 4 : 2;
        it.el.style.filter = depth < 0.45 ? `blur(${((0.45 - depth) * 4).toFixed(1)}px)` : 'none';
      });
    }
    requestAnimationFrame(tickOrbit);
  };
  requestAnimationFrame(tickOrbit);

  /* ------------------------------------------------------------ nav switches light/dark with the section under it */
  const themed = $$('[data-theme]').filter(el => el !== nav);
  const updateNavTheme = () => {
    const y = nav.offsetHeight / 2;
    const sec = themed.find(el => { const r = el.getBoundingClientRect(); return r.top <= y && r.bottom > y; });
    if (sec && nav.dataset.theme !== sec.dataset.theme) nav.dataset.theme = sec.dataset.theme;
  };
  addEventListener('scroll', updateNavTheme, { passive: true }); updateNavTheme();

  /* ------------------------------------------------------------ marquee (duplicate for a seamless loop) */
  $$('.marquee-track').forEach(t => { t.innerHTML += t.innerHTML; });

  /* ------------------------------------------------------------ mirror statements light up as they cross centre */
  const mirrorItems = $$('.mirror-list li');
  const mio = new IntersectionObserver(entries => entries.forEach(e => e.target.classList.toggle('on', e.isIntersecting)),
    { rootMargin: '-42% 0px -42% 0px' });
  mirrorItems.forEach(li => mio.observe(li));

  /* ------------------------------------------------------------ process accordion → example brief card */
  const STEPS = [
    ['Research notes', [['Audience', 'Platform leads at Series A–C SaaS'], ['Pain', 'Failed jobs eat sprint time'], ['Category', 'Rivals lead with config, not outcomes'], ['Angle', 'Show reliability you can see']]],
    ['Content plan', [['Hero', '60s product explainer'], ['Launch', 'Feature film + 3 cutdowns'], ['Social', 'Weekly short-form series'], ['Channels', 'Site · LinkedIn · X · YouTube']]],
    ['Script v2', [['Hook', '“One API failure. Whole app down.”'], ['Beat 2', 'Show the failure, then the retry'], ['Style', 'Tactile 3D, product-true UI'], ['CTA', 'Build with confidence']]],
    ['In production', [['Style frames', 'Approved ✓'], ['Animation', 'Shots 6 of 9'], ['Sound', 'Design + mix queued'], ['Formats', '16:9 · 9:16 · 1:1']]],
    ['Next round', [['Repurposed', '1 film → platform-native cuts'], ['Review', 'Hooks, retention, replies'], ['Keep', 'Problem-first openers'], ['Next', 'Two new angles to test']]]
  ];
  const sumTitle = $('#sumTitle'), sumRows = $('#sumRows');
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
  const accItems = $$('.how-acc li');
  accItems.forEach((li, i) => $('button', li).addEventListener('click', () => {
    if (li.classList.contains('open')) return;
    accItems.forEach(o => { o.classList.toggle('open', o === li); $('button', o).setAttribute('aria-expanded', o === li); });
    renderSummary(i, true);
  }));

  /* ------------------------------------------------------------ videos: load + play only while on screen */
  const load = v => { if (!v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src; };
  const vio = new IntersectionObserver(entries => entries.forEach(e => {
    const v = e.target;
    if (e.isIntersecting && e.intersectionRatio >= 0.3) {
      if (!canAutoplay) return;
      load(v); v.play().catch(() => {});
    } else if (!v.paused) v.pause();
  }), { threshold: [0, 0.3, 0.6] });
  $$('video.vid').forEach(v => vio.observe(v));

  // creative direction pair: both start together and stay in sync
  const pair = $$('#dirPair video');
  let pairStarted = false;
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && canAutoplay) {
      pair.forEach(load);
      if (!pairStarted) { pairStarted = true; pair.forEach(v => { v.currentTime = 0; }); }
      pair.forEach(v => v.play().catch(() => {}));
    } else pair.forEach(v => v.pause());
  }, { threshold: 0.35 }).observe($('#dirPair'));
  if (pair.length === 2) pair[0].addEventListener('timeupdate', () => {
    const [a, b] = pair;
    if (!b.paused && Math.abs(b.currentTime - a.currentTime) > 0.35 && a.currentTime < b.duration - 0.5) b.currentTime = a.currentTime;
  });

  /* ------------------------------------------------------------ selected work showcase */
  const stage = $('#stageVideo'), bar = $('#stageProgress');
  const projects = $$('#projects li');
  let cur = 0, stageVisible = false;
  const selectProject = (i, user) => {
    cur = i;
    projects.forEach((li, k) => { li.classList.toggle('active', k === i); $('button', li).setAttribute('aria-expanded', k === i); });
    const name = projects[i].dataset.video;
    stage.classList.add('fading');
    setTimeout(() => {
      stage.poster = `assets/posters/${name}.webp`;
      stage.dataset.src = `assets/video/${name}.mp4`;
      stage.removeAttribute('src'); bar.style.width = 0;
      if (stageVisible && canAutoplay) { stage.src = stage.dataset.src; stage.play().catch(() => {}); }
      else if (user && !canAutoplay) stage.load();
      stage.classList.remove('fading');
    }, 280);
  };
  stage.dataset.src = 'assets/video/inngest.mp4';
  projects.forEach((li, i) => $('button', li).addEventListener('click', () => { if (i !== cur) selectProject(i, true); }));
  stage.addEventListener('timeupdate', () => { if (stage.duration) bar.style.width = (stage.currentTime / stage.duration * 100) + '%'; });
  stage.addEventListener('ended', () => selectProject((cur + 1) % projects.length));
  new IntersectionObserver(([e]) => {
    stageVisible = e.isIntersecting;
    if (stageVisible && canAutoplay) { load(stage); stage.play().catch(() => {}); } else stage.pause();
  }, { threshold: 0.35 }).observe(stage);
  const openCurrent = () => { const li = projects[cur]; openPlayer(li.dataset.video, li.dataset.title + ' (independent concept)'); };
  $('#stageSound').addEventListener('click', openCurrent);
  stage.addEventListener('click', openCurrent);

  /* ------------------------------------------------------------ full-screen player with sound */
  const dlg = $('#player'), pv = $('#playerVideo');
  const pausedByPlayer = [];
  function openPlayer(name, title, vertical) {
    $$('video').forEach(v => { if (v !== pv && !v.paused) { v.pause(); pausedByPlayer.push(v); } });
    dlg.classList.toggle('vertical', !!vertical);
    $('#playerTitle').textContent = title || '';
    pv.poster = `assets/posters/${name}.webp`;
    pv.src = `assets/video/${name}.mp4`;
    pv.muted = false;
    if (lenis) lenis.stop();
    dlg.showModal();
    pv.play().catch(() => {});
  }
  dlg.addEventListener('close', () => {
    pv.pause(); pv.removeAttribute('src'); pv.load();
    if (lenis) lenis.start();
    pausedByPlayer.splice(0).forEach(v => v.play().catch(() => {}));
  });
  $('#playerClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-watch]');
    if (b) openPlayer(b.dataset.watch, b.dataset.title, b.hasAttribute('data-vertical'));
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) $$('video').forEach(v => v !== pv && v.pause()); });

  /* ------------------------------------------------------------ booking + contact links from CONFIG */
  if (CONFIG.bookingUrl) $$('[data-book]').forEach(a => { a.href = CONFIG.bookingUrl; a.target = '_blank'; a.rel = 'noopener'; });
  const cl = $('#contactLinks');
  if (CONFIG.contactEmail) cl.insertAdjacentHTML('beforeend', `<li><a href="mailto:${CONFIG.contactEmail}">${CONFIG.contactEmail}</a></li>`);
  if (CONFIG.bookingUrl) cl.insertAdjacentHTML('beforeend', `<li><a href="${CONFIG.bookingUrl}" target="_blank" rel="noopener">Book a call</a></li>`);

  // engagement CTAs pre-select what the visitor is asking about
  $$('[data-need]').forEach(a => a.addEventListener('click', () => {
    const box = $(`.needs input[data-key="${a.dataset.need}"]`);
    if (box) box.checked = true;
  }));

  /* ------------------------------------------------------------ contact form */
  const form = $('#contactForm'), ok = $('.form-ok', form), submitBtn = $('button[type=submit]', form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    ok.classList.remove('err');
    const name = form.elements.name, email = form.elements.email;
    const bad = [];
    if (!name.value.trim()) bad.push(name);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) bad.push(email);
    [name, email].forEach(f => f.classList.toggle('invalid', bad.includes(f)));
    if (bad.length) { ok.textContent = 'Please add your name and a valid work e-mail.'; ok.classList.add('err'); bad[0].focus(); return; }

    const data = {
      name: name.value.trim(), email: email.value.trim(), company: form.elements.company.value.trim(),
      needs: $$('.needs input:checked', form).map(i => i.value), message: form.elements.message.value.trim()
    };
    submitBtn.disabled = true; submitBtn.textContent = 'Sending…';
    try {
      if (CONFIG.formEndpoint) {
        const res = await fetch(CONFIG.formEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data) });
        if (!res.ok) throw new Error(res.status);
      } else if (CONFIG.contactEmail) {
        const body = `Name: ${data.name}\nE-mail: ${data.email}\nCompany: ${data.company}\nNeeds: ${data.needs.join(', ')}\n\n${data.message}`;
        location.href = `mailto:${CONFIG.contactEmail}?subject=${encodeURIComponent('Project inquiry — ' + (data.company || data.name))}&body=${encodeURIComponent(body)}`;
      } else {
        console.warn('Plavio Motion: contact form is not connected. Set CONFIG.formEndpoint or CONFIG.contactEmail in app.js.', data);
      }
      form.classList.add('sent');
      ok.textContent = `Thanks, ${data.name.split(' ')[0]} — we'll get back to you within one business day.`;
      submitBtn.textContent = 'Sent ✓';
    } catch (err) {
      ok.textContent = 'Something went wrong sending that. Please try again in a moment.';
      ok.classList.add('err');
      submitBtn.disabled = false; submitBtn.textContent = 'Send inquiry';
    }
  });
  $$('input', form).forEach(f => f.addEventListener('input', () => f.classList.remove('invalid')));

  /* ------------------------------------------------------------ FAQ */
  const FAQ = [
    [['What does Plavio Motion actually do?', 'We are an end-to-end video content partner for SaaS and AI companies. We research your audience and market, plan the content, write the scripts, set the creative direction and produce the videos — explainers, software demos, launch films, motion graphics and short-form social content.'],
     ['How is that different from hiring a video editor?', 'An editor turns your brief into a video. We write the brief. Research, ideas, scripts and creative direction are part of the work, so your team isn\'t left doing all the thinking while someone else does the editing.'],
     ['Who do you work with?', 'Mainly US-based SaaS companies, AI startups and software businesses that have a product in market and active marketing goals — founders, heads of marketing, product marketers and growth teams. If you\'re outside SaaS but need clear, strategic video, we\'re happy to talk.'],
     ['Is the work on this site client work?', 'Much of it is independent concept work: self-initiated videos for real products, made to show how we approach a communication problem and what we can produce. Those pieces are labelled "concept" and are not commissioned or endorsed by the brands shown.']],
    [['Where does a project start?', 'With your business, not a timeline. We look at your product, your ideal customers, your competitors and what you need the content to achieve — then propose the stories and formats worth making.'],
     ['How much of our time will it take?', 'Far less than doing it yourselves. We need product access and time with the people who know it best at the start, then your feedback at a few key checkpoints — typically the script, the visual direction and the edit.'],
     ['Do you write the scripts?', 'Yes. Hooks, scripts and storytelling are a core part of what we do, informed by the research we do on your audience and your market.'],
     ['How do you show our product on screen?', 'We work from product access, screen recordings, design files and brand assets, and often rebuild your interface in motion so it looks clean, stays accurate and matches your brand.']],
    [['What kinds of videos do you make?', 'Product explainers, software demos, product and feature launch videos, 2D and 3D motion graphics, founder-led content, and educational and short-form social content — plus cutdowns and repurposed versions for every channel.'],
     ['Can you match our brand?', 'Yes. Every piece is built around your brand — typography, colour, tone of voice and UI. If you don\'t have a motion style yet, we can help define one.'],
     ['Which formats do you deliver?', 'Whatever each channel needs: 16:9 for your site, YouTube and sales decks; 9:16 and 1:1 for social; with captions and cutdowns where they help.']],
    [['What\'s the difference between a project and a partnership?', 'A project is a single, defined piece of work — one explainer, launch film or short-form package. A partnership is a recurring monthly engagement where we handle an agreed volume of research, planning, scripting and production as an extension of your marketing team.'],
     ['How much does it cost?', 'It depends on scope, format and volume, so we don\'t publish fixed packages. After a first conversation we send a clear proposal.'],
     ['Can we start with one video?', 'Of course. Starting with a single project is a good way to see how we work before committing to anything ongoing.'],
     ['How do we get started?', 'Send a short note through the form or book a call. Tell us what you\'re building and what isn\'t landing yet — we\'ll take it from there.']]
  ];
  const faqList = $('#faqList');
  const renderFaq = tab => {
    faqList.innerHTML = FAQ[tab].map(([q, a], i) =>
      `<div class="faq-item${i === 0 ? ' open' : ''}"><button aria-expanded="${i === 0}">${q}<i aria-hidden="true">+</i></button><div class="faq-a"><p>${a}</p></div></div>`).join('');
    $$('.faq-item', faqList).forEach(it => {
      const body = $('.faq-a', it), btn = $('button', it);
      if (it.classList.contains('open')) body.style.maxHeight = body.scrollHeight + 'px';
      btn.addEventListener('click', () => {
        const willOpen = !it.classList.contains('open');
        $$('.faq-item', faqList).forEach(o => { o.classList.remove('open'); $('.faq-a', o).style.maxHeight = 0; $('button', o).setAttribute('aria-expanded', false); });
        if (willOpen) { it.classList.add('open'); body.style.maxHeight = body.scrollHeight + 'px'; btn.setAttribute('aria-expanded', true); }
      });
    });
  };
  renderFaq(0);
  $$('.faq-tabs > button').forEach(b => b.addEventListener('click', () => {
    $$('.faq-tabs > button').forEach(o => { o.classList.toggle('active', o === b); o.setAttribute('aria-selected', o === b); });
    renderFaq(+b.dataset.tab);
  }));
  addEventListener('resize', () => $$('.faq-item.open .faq-a').forEach(b => { b.style.maxHeight = b.scrollHeight + 'px'; }));

  /* ------------------------------------------------------------ footer wordmark rises as you reach the end */
  const mega = $('.mega-word');
  if (mega && !reduceMotion) {
    const tickMega = () => {
      const r = mega.parentElement.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) {
        const p = Math.min(1, Math.max(0, (innerHeight - r.top) / (r.height + innerHeight * 0.4)));
        mega.style.setProperty('--my', ((1 - p) * 8 * unit()).toFixed(1) + 'px');
      }
      requestAnimationFrame(tickMega);
    };
    requestAnimationFrame(tickMega);
  }

  /* ------------------------------------------------------------ in-page anchor links (smooth scroll) */
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.metaKey || e.ctrlKey) return;
    const id = a.getAttribute('href').slice(1);
    e.preventDefault();
    if (!id || id === 'top') { scrollToY(0); return; }
    const t = document.getElementById(id);
    if (t) { scrollToY(t); history.replaceState(null, '', '#' + id); }
  });

  /* ------------------------------------------------------------ go */
  let started = false;
  const start = () => { if (!started) { started = true; runIntro(); } };
  if (document.fonts && document.fonts.ready) Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 700))]).then(start);
  else start();
})();
