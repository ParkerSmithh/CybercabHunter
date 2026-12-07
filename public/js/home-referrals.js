/* Homepage Robotaxi Referrals card (index.html #homeReferrals, css/home-referrals.css).
   One GET of the public program (/api/referrals/program: edge-cached 15 min, browser
   60 s, the same response the Referrals page uses), made once when the card comes near
   the screen. No polling. Only the program's own status and switch are shown; rewards,
   terms and dates stay on /referrals, where they are marked confirmed or not. */
(() => {
  'use strict';
  const card = document.getElementById('homeReferrals');
  if (!card) return;
  const API = (window.CCC && CCC.apiOrigin) || '';
  const STATUS = {
    awaiting_launch: 'Awaiting official launch',
    active: 'Program active',
    paused: 'Temporarily paused',
    ended: 'Program ended'
  };

  function render(p) {
    const status = p && STATUS[p.status] ? p.status : 'unknown';
    card.dataset.status = status;
    document.getElementById('homeReferralsStatus').textContent = STATUS[status] || 'Referral program';
    const open = !!(p && p.status === 'active' && p.submissions_open);
    let note = '';
    if (status === 'awaiting_launch') note = 'Submissions aren’t open yet.';
    else if (status === 'active') note = open ? 'Submissions are open. One listing per account.' : 'Submissions aren’t open right now.';
    else if (status === 'paused') note = 'New submissions reopen when the program resumes.';
    else if (status === 'ended') note = 'Tesla’s Robotaxi referral program has ended.';
    document.getElementById('homeReferralsNote').textContent = note;
    document.getElementById('homeReferralsShare').textContent = open ? 'Post your own referral' : 'Your own referral, when submissions open';
  }

  async function load() {
    try {
      const r = await fetch(API + '/api/referrals/program');
      render(r.ok ? (await r.json()).program : null);
    } catch (e) { render(null); }
  }

  // Same height as Cybercab Daily from 1024 px (the two cards no longer share a grid:
  // this one sits after Service Zones). Layout only, no requests; follows Daily as its
  // figures load and the window resizes. Below 1024 px each card takes its own height.
  const daily = document.getElementById('cybercabDaily');
  const wide = window.matchMedia ? matchMedia('(min-width: 1024px)') : null;
  const match = () => { card.style.minHeight = daily && wide && wide.matches ? daily.getBoundingClientRect().height + 'px' : ''; };
  if (daily && wide && 'ResizeObserver' in window) {
    new ResizeObserver(match).observe(daily);
    if (wide.addEventListener) wide.addEventListener('change', match);
  }

  if (!('IntersectionObserver' in window)) { load(); return; }
  const io = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return;
    io.disconnect();
    load();
  }, { rootMargin: '400px 0px' });
  io.observe(card);
})();
