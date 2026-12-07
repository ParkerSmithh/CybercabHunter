/* Robotaxi referral directory (referrals.html; worker/referrals.js is the
   authority on every rule: one active listing per account, what a valid code or
   link is, when submissions are open). This page only shows what it says.
   Three requests on load: the program (edge-cached), one directory page
   (edge-cached) and, signed in, my listing (private). Nothing is tracked. */
(() => {
  'use strict';
  const API = (window.CCC && CCC.apiOrigin) || '';
  const SESSION_KEY = 'teslaSessionId';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const session = () => { try { return localStorage.getItem(SESSION_KEY); } catch (e) { return null; } };
  const toast = (m, t) => (typeof CCC !== 'undefined' && CCC.toast ? CCC.toast(m, t) : alert(m));   // CCC is main.js's top-level const, not a window property
  const UNKNOWN = 'Not confirmed by Tesla';
  const STATUS_TEXT = {
    awaiting_launch: 'Awaiting official launch', active: 'Active', paused: 'Temporarily paused', ended: 'Ended', loading: 'Checking program status…', error: 'Program status unavailable'
  };
  const ERRORS = {
    already_active: 'You already have an active referral. Edit or delete your existing referral to post a different one.',
    submissions_closed: 'Referral submissions are not open right now.',
    posting_blocked: 'Referral posting is disabled for this account.',
    invalid_code: 'That code doesn\'t look like a referral code. Use letters, numbers, dashes or underscores.',
    invalid_link: 'Use the full https:// referral link from Tesla.',
    links_not_accepted_yet: 'Referral links aren\'t accepted until Tesla\'s official link format is confirmed. Post your code instead.',
    link_domain_not_allowed: 'Only official Tesla referral links are accepted.',
    code_link_mismatch: 'The code and the link must be the same referral. Remove one, or use the link that contains your code.',
    code_or_link_required: 'Enter a referral code or an official referral link.',
    duplicate_code: 'That code is already listed by another account.',
    duplicate_link: 'That link is already listed by another account.',
    referral_blocked: 'That referral was removed by moderation and can\'t be listed again.',
    invalid_city: 'Choose one of the listed cities.',
    invalid_expiry: 'Enter a valid date.', expiry_in_past: 'That date has already passed.',
    rate_limited: 'Too many changes in a short time. Try again later.',
    no_active_referral: 'You don\'t have an active referral.',
    already_reported: 'You\'ve already reported this referral.', cannot_report_own: 'You can\'t report your own referral.',
    sign_in_required: 'Sign in to continue.',
    forbidden: 'Only moderators can remove referrals.',
    not_active: 'This referral is no longer active. Refresh to see the latest directory.',
    not_found: 'This referral no longer exists. Refresh to see the latest directory.',
    invalid_listing: 'This referral couldn\'t be identified. Refresh and try again.'
  };
  const errorText = (j, fallback) => (j && (j.message || ERRORS[j.error])) || fallback || 'Something went wrong. Please try again.';

  async function api(path, { method = 'GET', body, auth = false, fresh = false } = {}) {
    const headers = {};
    const token = session();
    if ((auth || method !== 'GET') && token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: fresh || method !== 'GET' ? 'no-store' : 'default' });
    let json = null;
    try { json = await r.json(); } catch (e) { json = null; }
    return { ok: r.ok, status: r.status, json };
  }

  let freshUntil = 0;   // after my own write: skip this browser's 60 s copy for a moment
  const fresh = () => Date.now() < freshUntil;
  const state = { program: null, stats: null, mine: null, sort: 'recommended', seed: Math.floor(Math.random() * 16), city: '', cursor: null, loading: false, reporting: null, moderator: false, removing: null };
  const rows = new Map();   // listing id → the row a card was drawn from (for the moderator menu)

  // ---- Program ----
  function renderProgram() {
    const p = state.program;
    const status = $('refStatus');
    status.dataset.status = p ? p.status : 'error';
    $('refStatusLabel').textContent = p ? STATUS_TEXT[p.status].toUpperCase() : STATUS_TEXT.error;
    if (!p) return;
    const ann = $('refAnnouncement');
    ann.textContent = p.announcement || '';
    ann.classList.toggle('hidden', !p.announcement);
    $('refStatActive').textContent = (state.stats && state.stats.active) || 0;
    $('refStatContributors').textContent = (state.stats && state.stats.contributors) || 0;
    $('refStatNew').textContent = p.new_rider_reward || 'TBD';
    $('refStatReferrer').textContent = p.referrer_reward || 'TBD';
    $('refProgramText').textContent = p.info || {
      awaiting_launch: 'Based on the latest verified information, Tesla has not officially confirmed a Robotaxi referral program. When it does, this page will list the official terms and open for referral listings.',
      active: 'Tesla\'s Robotaxi referral program is active. Terms below come from Tesla\'s official sources.',
      paused: 'Tesla\'s Robotaxi referral program is temporarily paused. Existing listings stay listed; new ones open again when it resumes.',
      ended: 'Tesla\'s Robotaxi referral program has ended. Listings may no longer work.'
    }[p.status];
    const fact = (k, v) => `<dt>${esc(k)}</dt><dd>${v ? esc(v) : `<span class="ref-unknown">${UNKNOWN}</span>`}</dd>`;
    $('refFacts').innerHTML = fact('Eligibility', p.eligibility) + fact('Supported cities', p.cities && p.cities.length ? p.cities.map(cityName).join(', ') : null)
      + fact('Referral limits', p.redemption_limit) + fact('Allowance resets', p.reset_info) + fact('Expiration', p.expiration_rule);
    const src = (p.sources || []).map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a>`).join(' · ');
    $('refVerified').innerHTML = (p.last_verified ? `Last verified ${esc(p.last_verified)}. ` : 'Not yet verified against an official Tesla source. ') + (src ? `Sources: ${src}` : '');
    if (p.how_to_apply) $('refHowApply').textContent = p.how_to_apply;
    heroActions(p);
    renderTrack(p);
    // City filter: only when Tesla's program is city-specific.
    const cities = p.cities || [];
    $('refCityWrap').classList.toggle('hidden', !cities.length);
    $('refCity').innerHTML = '<option value="">All referrals</option>' + cities.map(c => `<option value="${esc(c)}">${esc(cityName(c))}</option>`).join('');
    $('refFormCityWrap').classList.toggle('hidden', !cities.length);
    $('refFormCity').innerHTML = '<option value="">Not city-specific</option>' + cities.map(c => `<option value="${esc(c)}">${esc(cityName(c))}</option>`).join('');
    $('refFormExpiryWrap').classList.toggle('hidden', !p.expiration_rule);
    $('refCodeHint').textContent = p.code_hint || 'Letters, numbers, dashes or underscores.';
    $('refLinkHint').textContent = p.allowed_domains && p.allowed_domains.length ? 'Official links only: ' + p.allowed_domains.map(d => d.replace(/^\*\./, '')).join(', ') : 'Links open once Tesla\'s official link format is confirmed.';
    $('refFormLink').disabled = !(p.allowed_domains && p.allowed_domains.length);
    renderFaq();
  }
  // The hero's two buttons follow the program: before launch, its status and how it
  // works; once open, the directory and posting. Links only: nothing here bypasses the
  // server's submission rules.
  function heroActions(p) {
    const a = $('refHeroPrimary'), b = $('refHeroSecondary');
    const set = (el, text, href) => { el.textContent = text; el.setAttribute('href', href); };
    if (p.status === 'active' && p.submissions_open) { set(a, 'Browse referrals', '#refDirectory'); set(b, 'Post your referral', '#refMine'); }
    else if (p.status === 'awaiting_launch') { set(a, 'See program status', '#refProgram'); set(b, 'How it works', '#refHow'); }
    else { set(a, 'Browse referrals', '#refDirectory'); set(b, 'Program status', '#refProgram'); }
  }
  // Where the program stands: the directory (ready), Tesla's terms (confirmed once a
  // moderator sets the program active from official sources), community submissions.
  function renderTrack(p) {
    const open = p.status === 'active' && p.submissions_open;
    const confirmed = p.status !== 'awaiting_launch';
    const step = (state, title, text) => `<li data-state="${state}"><span class="ref-track-dot" aria-hidden="true"></span><div><strong>${esc(title)}</strong><span>${esc(text)}</span></div><span class="sr-only"> (${state === 'done' ? 'done' : 'not yet'})</span></li>`;
    $('refTrack').innerHTML = step('done', 'Referral directory', 'Ready on CybercabHunter')
      + step(confirmed ? 'done' : 'pending', 'Tesla\'s official details', confirmed ? 'Shown below with their sources' : 'Awaiting confirmation from Tesla')
      + step(open ? 'done' : 'pending', 'Community submissions', open ? 'Open: one listing per account' : (p.status === 'awaiting_launch' ? 'Open when the program is activated' : 'Not open right now'));
  }
  function cityName(c) {
    const a = window.CCH_CITIES && CCH_CITIES.SERVICE_AREAS && CCH_CITIES.SERVICE_AREAS.find(x => x.key === c);
    return a ? a.name : c.replace(/(^|-)([a-z])/g, (m, s, l) => (s ? ' ' : '') + l.toUpperCase());
  }

  function renderFaq() {
    const p = state.program || {};
    const known = v => v || `${UNKNOWN} yet.`;
    const items = [
      ['Who is eligible for a Tesla Robotaxi referral?', known(p.eligibility)],
      ['What does a new rider get?', known(p.new_rider_reward)],
      ['What does the referrer get?', known(p.referrer_reward)],
      ['Which cities are supported?', p.cities && p.cities.length ? p.cities.map(cityName).join(', ') + '.' : `${UNKNOWN} yet.`],
      ['Does Tesla limit how many times a referral can be used?', known(p.redemption_limit)],
      ['Are Tesla referral links permanent?', known(p.link_permanence)],
      ['Does the referral allowance reset periodically?', known(p.reset_info)],
      ['Do referrals or ride credits expire?', known(p.expiration_rule)],
      ['Is a first ride required?', known(p.first_ride_rule)],
      ['How do I apply a referral?', known(p.how_to_apply)],
      ['Does Tesla allow sharing referrals publicly?', known(p.public_sharing)],
      ['How do I post my referral on CybercabHunter?', 'Sign in, then use Post Your Referral on this page. Submissions open once Tesla launches its program.'],
      ['How do I edit, delete or replace my referral?', 'In My Referral, choose Edit to change your code or link, or Delete to remove the listing. After deleting, you can post a new referral right away. Each account can keep one active listing at a time; this is CybercabHunter\'s rule, not Tesla\'s. Listings never expire on a schedule.']
    ];
    $('refFaq').innerHTML = items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');
    const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
    $('referralFaqLd').textContent = JSON.stringify(ld);
  }

  // ---- My referral ----
  // Moderator early access: shown only when the server's /api/referrals/mine says
  // early_access (a moderator, before launch). The server enforces it on every post
  // and edit; this only explains why the form is available.
  const SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>';
  const EARLY_NOTE = `<span class="ref-early-badge">${SHIELD}Moderator Early Access</span><p>Public submissions are currently closed. As a moderator, you can submit and manage your own referral before submissions open to the community.</p>`;
  const early = () => !!(state.mine && state.mine.early_access === true);
  function renderMine() {
    const body = $('refMineBody'), chip = $('refMineStatus'), title = $('refMineTitle');
    const p = state.program, m = state.mine;
    const open = p && p.submissions_open;
    chip.classList.add('hidden');
    if (!session() || (m && m.signed_in === false)) {
      title.textContent = 'POST YOUR REFERRAL';
      body.innerHTML = `<p class="ref-muted">${open ? 'Sign in to share your Robotaxi referral with the community.' : 'Referral posting opens when Tesla launches its Robotaxi referral program. Sign in now so you\'re ready.'}</p>
        <div class="ref-actions"><a class="ref-btn ref-btn-gold" id="refSignIn" href="${esc(window.CCC && CCC.signInHref ? CCC.signInHref('/referrals') : 'signin.html?returnTo=%2Freferrals')}">Sign in to post</a></div>`;
      return;
    }
    if (!m) { body.innerHTML = '<p class="ref-muted">Loading…</p>'; return; }
    if (m.listing) {
      const L = m.listing;
      title.textContent = 'MY REFERRAL';
      chip.textContent = L.status === 'active' ? 'Active' : L.status;
      chip.className = 'ref-chip ' + (L.status === 'active' ? 'is-active' : 'is-ended');
      body.innerHTML = `${early() ? `<div class="ref-early">${EARLY_NOTE}</div>` : ''}
        ${L.code ? `<div class="ref-code" aria-label="Referral code">${esc(L.code)}</div>` : ''}
        ${L.link ? `<a class="ref-link" href="${esc(L.link)}" target="_blank" rel="noopener noreferrer nofollow">${esc(L.link)}</a>` : ''}
        <div class="ref-meta"><span>Listed ${esc(L.listed_on)}</span>${L.updated_on && L.updated_on !== L.listed_on ? `<span>Updated ${esc(L.updated_on)}</span>` : ''}${L.city ? `<span>${esc(cityName(L.city))}</span>` : ''}${L.expires_on ? `<span>Expires ${esc(L.expires_on)}</span>` : ''}</div>
        <div class="ref-actions">
          ${m.can_edit ? '<button type="button" class="ref-btn ref-btn-gold ref-btn-sm" id="refEdit">Edit referral</button>' : ''}
          ${L.code ? '<button type="button" class="ref-btn ref-btn-ghost ref-btn-sm" data-copy="code">Copy code</button>' : ''}
          ${L.link ? '<button type="button" class="ref-btn ref-btn-ghost ref-btn-sm" data-copy="link">Copy link</button>' : ''}
          <button type="button" class="ref-btn ref-btn-ghost ref-btn-sm" id="refShare">Share referral</button>
          <button type="button" class="ref-btn ref-btn-ghost ref-btn-sm" id="refDelete">Delete referral</button>
        </div>
        <p class="ref-note">You can have one active referral listing at a time. Your referral will remain listed until you remove or replace it, unless it expires or is removed by moderation.</p>`;
      body.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy === 'code' ? L.code : L.link, b.dataset.copy === 'code' ? 'Code copied' : 'Link copied')));
      if ($('refEdit')) $('refEdit').addEventListener('click', () => openForm(L));
      $('refDelete').addEventListener('click', () => $('refDeleteDialog').showModal());
      $('refShare').addEventListener('click', () => share(L));
      return;
    }
    title.textContent = 'POST YOUR REFERRAL';
    if (m.blocked) { body.innerHTML = '<p class="ref-muted">Referral posting is disabled for this account. Contact support if you think this is a mistake.</p>'; return; }
    body.innerHTML = `${early() ? `<div class="ref-early">${EARLY_NOTE}</div>` : ''}<p class="ref-muted">${open || early() ? 'Share your Tesla Robotaxi referral with riders. Your listing stays up until you remove or replace it.' : 'Referral posting opens when Tesla launches its Robotaxi referral program.'}</p>
      <div class="ref-actions"><button type="button" class="ref-btn ref-btn-gold" id="refPost" ${m.can_submit ? '' : 'disabled aria-disabled="true"'}>Post your referral</button></div>`;
    $('refPost').addEventListener('click', () => openForm(null));
  }

  // ---- Directory ----
  function avatar(person) {
    if (person.avatar_url && !person.anonymous) {
      const src = window.CCC && CCC.avatarSrc ? CCC.avatarSrc(person.avatar_url, 128) : null;
      if (src) return `<img class="ref-avatar" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
    }
    const initials = person.anonymous ? '?' : (window.CCC && CCC.avatarInitials ? CCC.avatarInitials(person.name) : (person.name || '?')[0]);
    return `<span class="ref-avatar" aria-hidden="true">${esc(initials)}</span>`;
  }
  function card(r, { shared = false } = {}) {
    const p = r.contributor || {};
    const name = p.anonymous ? 'Anonymous' : esc(p.name);
    const nameHtml = !p.anonymous && p.handle ? `<a href="/rider/${encodeURIComponent(p.handle)}">${name}</a>` : name;
    return `<article class="ref-card ref-card-enter${shared ? ' is-shared' : ''}" data-id="${esc(r.id)}">
      <div class="ref-who">${avatar(p)}<div class="min-w-0"><div class="ref-name">${nameHtml}</div><div class="ref-meta" style="margin-top:2px"><span>Listed ${esc(r.listed_on)}</span>${r.city ? `<span>${esc(cityName(r.city))}</span>` : ''}${r.status !== 'active' ? `<span>${esc(r.status)}</span>` : ''}</div></div></div>
      <button type="button" class="ref-report" data-report="${esc(r.id)}" aria-label="Report this referral">Report</button>
      ${r.code ? `<div class="ref-code">${esc(r.code)}</div>` : ''}
      <div class="ref-actions">
        ${r.code ? '<button type="button" class="ref-btn ref-btn-gold ref-btn-sm" data-copy="code">Copy code</button>' : ''}
        ${r.link ? `<a class="ref-btn ref-btn-${r.code ? 'ghost' : 'gold'} ref-btn-sm" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer nofollow">Use referral</a><button type="button" class="ref-btn ref-btn-ghost ref-btn-sm" data-copy="link">Copy link</button>` : ''}
      </div>
    </article>`;
  }
  function wireCards(root, list) {
    root.querySelectorAll('.ref-card').forEach(el => {
      const r = list.find(x => x.id === el.dataset.id);
      if (!r) return;
      rows.set(r.id, r);
      el.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy === 'code' ? r.code : r.link, b.dataset.copy === 'code' ? 'Code copied' : 'Link copied')));
      const rep = el.querySelector('[data-report]');
      if (rep) rep.addEventListener('click', () => openReport(r.id));
      if (state.moderator) addModMenu(el, r);
    });
  }

  // ---- Moderators: a ⋯ menu on each card (Remove referral, View in moderation) ----
  // Shown only when /api/referrals/mine (already loaded for My Referral) says the
  // viewer is a moderator; the server checks again on every action.
  const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
  const MODLINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>';
  let menuSeq = 0;
  function addModMenu(el, r) {
    if (el.querySelector('.ref-mod')) return;
    const id = 'refModMenu' + (++menuSeq);
    const q = r.code || r.link || '';
    const wrap = document.createElement('div');
    wrap.className = 'ref-mod';
    wrap.innerHTML = `<button type="button" class="ref-mod-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}" aria-label="Moderator actions">${DOTS}</button>
      <div class="ref-mod-menu" id="${id}" role="menu" aria-label="Moderator actions" hidden>
        <button type="button" role="menuitem" class="ref-mod-item is-danger" data-mod="remove">${TRASH}<span>Remove referral</span></button>
        <a role="menuitem" class="ref-mod-item" href="moderation.html#referrals=${encodeURIComponent(q)}">${MODLINK}<span>View in moderation</span></a>
      </div>`;
    el.classList.add('has-mod');
    el.appendChild(wrap);
    const btn = wrap.querySelector('.ref-mod-btn');
    const menu = wrap.querySelector('.ref-mod-menu');
    const items = () => [...menu.querySelectorAll('[role="menuitem"]')];
    btn.addEventListener('click', () => (menu.hidden ? openMenu(btn, menu) : closeMenu(btn, menu)));
    btn.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(btn, menu, e.key === 'ArrowUp' ? -1 : 0); } });
    menu.addEventListener('keydown', e => {
      const list = items(), i = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); list[e.key === 'Home' ? 0 : list.length - 1].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeMenu(btn, menu); btn.focus(); }
      else if (e.key === 'Tab') closeMenu(btn, menu);
    });
    menu.querySelector('[data-mod="remove"]').addEventListener('click', () => { closeMenu(btn, menu); openModRemove(r, btn); });
  }
  let openMenuPair = null;
  function openMenu(btn, menu, focusAt = 0) {
    if (openMenuPair) closeMenu(...openMenuPair);
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    btn.closest('.ref-card').classList.add('is-menu-open');
    openMenuPair = [btn, menu];
    const list = menu.querySelectorAll('[role="menuitem"]');
    (focusAt < 0 ? list[list.length - 1] : list[0]).focus();
  }
  function closeMenu(btn, menu) {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    const c = btn.closest('.ref-card');
    if (c) c.classList.remove('is-menu-open');
    if (openMenuPair && openMenuPair[1] === menu) openMenuPair = null;
  }
  document.addEventListener('click', e => { if (openMenuPair && !openMenuPair[1].parentElement.contains(e.target)) closeMenu(...openMenuPair); });

  function setModerator(on) {
    if (on === state.moderator) return;
    state.moderator = on;
    document.querySelectorAll('.ref-card').forEach(el => {
      const r = rows.get(el.dataset.id);
      if (on && r) addModMenu(el, r);
      if (!on) { const m = el.querySelector('.ref-mod'); if (m) m.remove(); el.classList.remove('has-mod'); }
    });
  }

  function openModRemove(r, returnFocus) {
    state.removing = { r, returnFocus };
    const p = r.contributor || {};
    $('refModWhat').textContent = r.code || r.link || '';
    $('refModWho').textContent = p.anonymous ? 'Anonymous' : (p.name || 'Unknown');
    $('refModForm').reset();
    $('refModError').classList.add('hidden');
    $('refModConfirm').disabled = false;
    $('refModDialog').showModal();
    $('refModReason').focus();
  }
  async function submitModRemove(e) {
    e.preventDefault();
    const job = state.removing;
    if (!job) return;
    const err = $('refModError');
    const reason = $('refModReason').value;
    if (!reason) { err.textContent = 'Choose a reason.'; err.classList.remove('hidden'); $('refModReason').focus(); return; }
    err.classList.add('hidden');
    const note = $('refModNote').value.trim();
    const confirmBtn = $('refModConfirm');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Removing…';
    let r;
    try { r = await api('/api/moderation/referrals/action', { method: 'POST', body: { listing_id: job.r.id, action: 'remove', reason: note ? `${reason}: ${note}` : reason } }); } catch (x) { r = { ok: false }; }
    confirmBtn.textContent = 'Remove referral';
    if (!r.ok) {
      confirmBtn.disabled = false;
      err.textContent = r.status === 401 ? ERRORS.sign_in_required : errorText(r.json, 'The referral wasn\'t removed. Check your connection and try again.');
      err.classList.remove('hidden');
      return;
    }
    // The server confirmed: drop the card (and a shared copy of it), fix the count.
    $('refModDialog').close();
    state.removing = null;
    freshUntil = Date.now() + 120000;
    document.querySelectorAll(`.ref-card[data-id="${CSS.escape(job.r.id)}"]`).forEach(c => c.remove());
    rows.delete(job.r.id);
    if (state.stats) { state.stats.active = Math.max(0, (Number(state.stats.active) || 0) - 1); $('refStatActive').textContent = state.stats.active; }
    if (!$('refCards').querySelector('.ref-card') && !state.cursor) emptyState();
    toast('Referral removed. It can be restored from Moderation.', 'success');
    const next = $('refCards').querySelector('.ref-card .ref-mod-btn');
    if (next) next.focus();
    if (state.mine && state.mine.listing && state.mine.listing.id === job.r.id) loadMine();
  }
  // An empty directory: the Cybercab (CybercabFlipped.png, as WebP) on an open road, and what happens next.
  const EMPTY_ART = '<div class="ref-empty-art" aria-hidden="true"><span class="ref-empty-road"></span><img src="images/referrals/cybercab-flipped-300.webp" srcset="images/referrals/cybercab-flipped-300.webp 300w, images/referrals/cybercab-flipped-525.webp 525w" sizes="(max-width:374px) 80vw, 300px" width="525" height="248" alt="" loading="lazy" decoding="async"></div>';
  function emptyState() {
    const p = state.program;
    const e = $('refEmpty');
    if (!p || p.status === 'awaiting_launch') e.innerHTML = EMPTY_ART + '<h3>Referrals open when Tesla launches its program</h3><p>Tesla hasn\'t announced a Robotaxi referral program yet. When it does, community members will list their referral codes and links here, in a fair rotation, with the official terms above.</p>';
    else if (p.status === 'paused') e.innerHTML = EMPTY_ART + '<h3>The program is paused</h3><p>New referrals open again when Tesla resumes the program.</p>';
    else if (p.status === 'ended') e.innerHTML = EMPTY_ART + '<h3>The program has ended</h3><p>Tesla\'s Robotaxi referral program is no longer running.</p>';
    else e.innerHTML = EMPTY_ART + `<h3>No referrals listed yet</h3><p>${state.city ? 'None for this city yet.' : 'Be the first to share your Robotaxi referral.'}</p>`;
    e.classList.remove('hidden');
    prelaunchNote();
  }
  // Before launch, listings can only come from moderator early access: say plainly that
  // they are community listings, not a sign Tesla's program has launched.
  function prelaunchNote() {
    const p = state.program;
    $('refPrelaunch').classList.toggle('hidden', !(p && p.status === 'awaiting_launch' && $('refCards').querySelector('.ref-card')));
  }
  async function loadPage(reset) {
    if (state.loading) return;
    state.loading = true;
    const cards = $('refCards');
    if (reset) { state.cursor = null; cards.innerHTML = '<div class="ref-skel"></div><div class="ref-skel"></div><div class="ref-skel"></div>'; $('refEmpty').classList.add('hidden'); }
    const q = new URLSearchParams({ sort: state.sort });
    if (state.sort === 'random') q.set('seed', state.seed);
    if (state.city) q.set('city', state.city);
    if (state.cursor) q.set('cursor', state.cursor);
    let r;
    try { r = await api('/api/referrals?' + q, { fresh: fresh() }); } catch (e) { r = { ok: false }; }
    state.loading = false;
    if (reset) cards.innerHTML = '';
    if (!r.ok) { if (reset) { $('refEmpty').innerHTML = '<h3>Couldn\'t load referrals</h3><p>Check your connection and try again.</p>'; $('refEmpty').classList.remove('hidden'); } $('refMore').classList.add('hidden'); return; }
    const page = r.json.referrals || [];
    if (reset && !page.length) emptyState();
    const tmp = document.createElement('div');
    tmp.innerHTML = page.map(x => card(x)).join('');
    wireCards(tmp, page);
    while (tmp.firstChild) cards.appendChild(tmp.firstChild);
    state.cursor = r.json.next_cursor;
    $('refMore').classList.toggle('hidden', !state.cursor);
    prelaunchNote();
  }

  // A shared listing link (/referrals?r=<id>): shown first, or "no longer available".
  async function showShared() {
    const id = new URLSearchParams(location.search).get('r');
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) return;
    let r;
    try { r = await api('/api/referrals/' + id); } catch (e) { r = { ok: false }; }
    const host = document.createElement('div');
    host.className = 'ref-shared';
    if (r.ok && r.json.available) {
      host.innerHTML = card(r.json.referral, { shared: true });
      wireCards(host, [r.json.referral]);
    } else host.innerHTML = '<div class="ref-empty"><h3>This referral is no longer available</h3><p>It was removed, replaced or has expired. Browse the community referrals below.</p></div>';
    $('refCards').before(host);
  }

  // ---- Actions ----
  async function copy(text, done) {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); toast(done, 'success'); }
    catch (e) {
      const t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      const ok = document.execCommand && document.execCommand('copy');
      t.remove();
      toast(ok ? done : 'Copy failed. Select and copy it manually.', ok ? 'success' : 'error');
    }
  }
  async function share(L) {
    const url = `${location.origin}/referrals?r=${encodeURIComponent(L.id)}`;
    const text = L.code ? `My Tesla Robotaxi referral code: ${L.code}` : 'My Tesla Robotaxi referral';
    if (navigator.share) { try { await navigator.share({ title: 'Robotaxi referral', text, url: L.link || url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    copy(L.link || url, 'Link copied');
  }

  let editing = null;
  function openForm(listing) {
    editing = listing;
    $('refFormTitle').textContent = listing ? 'EDIT YOUR REFERRAL' : 'POST YOUR REFERRAL';
    $('refFormSubmit').textContent = listing ? 'Save changes' : 'Post referral';
    $('refFormCode').value = listing && listing.code ? listing.code : '';
    $('refFormLink').value = listing && listing.link ? listing.link : '';
    $('refFormCity').value = listing && listing.city ? listing.city : '';
    $('refFormExpiry').value = listing && listing.expires_on ? listing.expires_on : '';
    $('refFormError').classList.add('hidden');
    $('refFormEarly').innerHTML = early() ? EARLY_NOTE : '';
    $('refFormEarly').classList.toggle('hidden', !early());
    $('refFormDialog').showModal();
    $('refFormCode').focus();
  }
  async function submitForm(e) {
    e.preventDefault();
    const body = { code: $('refFormCode').value.trim() || null, link: $('refFormLink').value.trim() || null, city: $('refFormCity').value || null, expires_on: $('refFormExpiry').value || null };
    const err = $('refFormError');
    if (!body.code && !body.link) { err.textContent = ERRORS.code_or_link_required; err.classList.remove('hidden'); return; }
    const btn = $('refFormSubmit');
    btn.disabled = true;
    let r;
    try { r = await api(editing ? '/api/referrals/mine' : '/api/referrals', { method: editing ? 'PATCH' : 'POST', body }); } catch (x) { r = { ok: false }; }
    btn.disabled = false;
    if (!r.ok) { err.textContent = errorText(r.json); err.classList.remove('hidden'); if (r.json && r.json.error === 'already_active') loadMine(); return; }
    $('refFormDialog').close();
    freshUntil = Date.now() + 120000;
    toast(editing ? 'Your referral was updated.' : (r.json.message || 'Your referral is now active.'), 'success');
    await Promise.all([loadMine(), loadProgram(), loadPage(true)]);
  }
  async function confirmDelete() {
    let r;
    try { r = await api('/api/referrals/mine', { method: 'DELETE' }); } catch (x) { r = { ok: false }; }
    $('refDeleteDialog').close();
    freshUntil = Date.now() + 120000;
    if (!r.ok) { toast(errorText(r.json), 'error'); return; }
    toast(r.json.message || 'Your referral has been removed.', 'success');
    await Promise.all([loadMine(), loadProgram(), loadPage(true)]);
  }
  function openReport(id) {
    if (!session()) { location.href = window.CCC && CCC.signInHref ? CCC.signInHref('/referrals') : 'signin.html'; return; }
    state.reporting = id;
    $('refReportForm').reset();
    $('refReportError').classList.add('hidden');
    $('refReportDialog').showModal();
  }
  async function submitReport(e) {
    e.preventDefault();
    const reason = ($('refReportForm').querySelector('input[name="reason"]:checked') || {}).value;
    const err = $('refReportError');
    if (!reason) { err.textContent = 'Choose a reason.'; err.classList.remove('hidden'); return; }
    let r;
    try { r = await api(`/api/referrals/${state.reporting}/report`, { method: 'POST', body: { reason, details: $('refReportDetails').value.trim() || undefined } }); } catch (x) { r = { ok: false }; }
    if (!r.ok) { err.textContent = errorText(r.json); err.classList.remove('hidden'); return; }
    $('refReportDialog').close();
    toast('Thanks. A moderator will review it.', 'success');
  }

  async function loadProgram() {
    let r;
    try { r = await api('/api/referrals/program', { fresh: fresh() }); } catch (e) { r = { ok: false }; }
    if (r.ok) { state.program = r.json.program; state.stats = r.json.stats; }
    renderProgram();
  }
  async function loadMine() {
    if (!session()) { state.mine = { signed_in: false }; renderMine(); return; }
    let r;
    try { r = await api('/api/referrals/mine', { auth: true }); } catch (e) { r = { ok: false }; }
    state.mine = r.ok ? r.json : (r.status === 401 ? { signed_in: false } : { signed_in: true, listing: null, can_submit: false });
    setModerator(!!(r.ok && r.json && r.json.moderator === true));
    renderMine();
  }

  function init() {
    document.querySelectorAll('.ref-dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    document.querySelectorAll('.ref-dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
    $('refForm').addEventListener('submit', submitForm);
    $('refDeleteConfirm').addEventListener('click', confirmDelete);
    $('refReportForm').addEventListener('submit', submitReport);
    $('refModForm').addEventListener('submit', submitModRemove);
    // Cancel, Escape or a click outside: nothing is sent and the card stays as it was.
    $('refModDialog').addEventListener('close', () => {
      const job = state.removing;
      state.removing = null;
      if (job && job.returnFocus && job.returnFocus.isConnected) job.returnFocus.focus();
    });
    $('refMore').addEventListener('click', () => loadPage(false));
    document.querySelectorAll('.ref-seg [data-sort]').forEach(b => b.addEventListener('click', () => {
      state.sort = b.dataset.sort;
      if (state.sort === 'random') state.seed = Math.floor(Math.random() * 16);
      document.querySelectorAll('.ref-seg [data-sort]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      loadPage(true);
    }));
    $('refCity').addEventListener('change', e => { state.city = e.target.value; loadPage(true); });
    renderFaq();
    loadProgram().then(() => { renderMine(); return Promise.all([loadPage(true), showShared()]); });
    loadMine();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
