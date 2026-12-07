/* Moderation: the Referrals tab (moderation.html #modPanelReferrals; worker/referrals.js).
   - Listings: Reported (with reasons), Active, Ended, Frequent reposts, and a
     search by code, link or @handle. Actions: Remove (optionally blocking the
     account from posting), Mark unavailable, Mark expired, Restore, Dismiss
     reports, History, Block / Unblock posting.
   - Program settings: status, submissions switch, official facts with sources.
     Shared with the app; saving never changes listings.
   Every call is moderator-gated server-side. Text goes in through textContent. */
(function () {
  const WORKER = (typeof CCC !== 'undefined' && CCC.apiOrigin) || 'https://cybercabhunter.contactjoeclos.workers.dev';
  const $ = id => document.getElementById(id);
  if (!$('modPanelReferrals')) return;
  let sessionId = null;
  try { sessionId = localStorage.getItem('teslaSessionId'); } catch (e) { sessionId = null; }
  const REASON = { invalid_code: 'Invalid code', expired: 'Expired', incorrect_reward: 'Incorrect reward info', suspicious_link: 'Suspicious link', spam: 'Spam', duplicate: 'Duplicate', other: 'Other' };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  let view = 'reported', query = '', loaded = false;

  async function api(path, options = {}) {
    const resp = await fetch(WORKER + path, { ...options, headers: { Authorization: 'Bearer ' + sessionId, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
    let json = null;
    try { json = await resp.json(); } catch (e) { /* non-JSON */ }
    return { status: resp.status, ok: resp.ok, json };
  }
  const status = t => { $('modRefStatus').textContent = t; };
  const btn = (label, onClick, danger) => { const b = el('button', `px-3 min-h-[34px] rounded-lg border text-xs font-semibold ${danger ? 'border-red-400/40 text-red-300' : 'border-white/15 text-slate-200'}`, label); b.type = 'button'; b.addEventListener('click', onClick); return b; };

  async function act(listing, action, extra = {}) {
    let reason = '';
    if (['remove', 'unavailable', 'expire'].includes(action)) {
      reason = window.prompt(`${action === 'remove' ? 'Remove' : action === 'expire' ? 'Mark expired' : 'Mark unavailable'}: note for the private log`, (listing.reports || []).map(r => REASON[r.reason] || r.reason).join(', '));
      if (reason === null) return;
    }
    const res = await api('/api/moderation/referrals/action', { method: 'POST', body: JSON.stringify({ listing_id: listing.id, action, reason, ...extra }) });
    if (!res.ok) { status(`That failed (${(res.json && res.json.error) || res.status}).`); return; }
    load();
  }
  async function block(userId, blocked) {
    const reason = blocked ? window.prompt('Block this account from posting referrals. Note for the private log:', '') : '';
    if (blocked && reason === null) return;
    const res = await api('/api/moderation/referrals/block', { method: 'POST', body: JSON.stringify({ user_id: userId, blocked, reason }) });
    status(res.ok ? (blocked ? 'Posting blocked.' : 'Posting allowed again.') : 'That failed.');
    load();
  }
  async function history(userId, li) {
    const res = await api('/api/moderation/referrals?view=history&user=' + encodeURIComponent(userId));
    const box = li.querySelector('.ref-history') || li.appendChild(el('ol', 'ref-history mt-3 text-xs text-slate-400 flex flex-col gap-1'));
    box.textContent = '';
    if (!res.ok) { box.append(el('li', '', 'History unavailable.')); return; }
    res.json.events.forEach(e => box.append(el('li', '', `${e.created_at} · ${e.action}${e.actor_user_id && e.actor_user_id !== userId ? ' (moderator)' : ''}${e.detail && e.detail.reason ? ' · ' + e.detail.reason : ''}${e.detail && e.detail.to ? ` · ${e.detail.from.code || e.detail.from.link || ''} → ${e.detail.to.code || e.detail.to.link || ''}` : ''}`)));
    if (!res.json.events.length) box.append(el('li', '', 'No history.'));
  }

  function item(l) {
    const li = el('li', 'rounded-xl border border-white/10 p-4');
    const head = el('div', 'flex flex-wrap items-baseline justify-between gap-2');
    head.append(el('p', 'text-sm font-semibold text-slate-100', `${l.display_name || 'Unnamed'}${l.handle ? ` (@${l.handle})` : ''}${l.private ? ' · private account' : ''}${l.posting_blocked ? ' · POSTING BLOCKED' : ''}`),
      el('span', `text-xs font-semibold ${l.status === 'active' ? 'text-emerald-300' : 'text-slate-400'}`, l.status + (l.ended_reason ? ` (${l.ended_reason})` : '')));
    li.append(head);
    if (l.code) li.append(el('p', 'mt-2 font-mono text-base text-white', l.code));
    if (l.link) li.append(el('p', 'mt-1 text-xs text-slate-300 break-all', l.link));
    li.append(el('p', 'mt-1 text-xs text-slate-500', `Listed ${l.created_at}${l.updated_at ? ' · edited ' + l.updated_at : ''}${l.city ? ' · ' + l.city : ''}${l.expires_on ? ' · expires ' + l.expires_on : ''}`));
    if (l.reports && l.reports.length) {
      const ul = el('ul', 'mt-2 text-xs text-red-200 flex flex-col gap-1');
      l.reports.forEach(r => ul.append(el('li', '', `${REASON[r.reason] || r.reason}${r.details ? ': ' + r.details : ''} · ${r.created_at}`)));
      li.append(ul);
    }
    const row = el('div', 'mt-3 flex flex-wrap gap-2');
    if (l.status === 'active') row.append(btn('Remove', () => act(l, 'remove'), true), btn('Remove + block account', () => act(l, 'remove', { block: true }), true), btn('Mark unavailable', () => act(l, 'unavailable')), btn('Mark expired', () => act(l, 'expire')));
    else row.append(btn('Restore', () => act(l, 'restore')));
    if (l.open_reports) row.append(btn('Dismiss reports', () => act(l, 'dismiss')));
    row.append(btn('History', () => history(l.user_id, li)), btn(l.posting_blocked ? 'Allow posting' : 'Block posting', () => block(l.user_id, !l.posting_blocked), !l.posting_blocked));
    li.append(row);
    return li;
  }

  async function load() {
    if (!sessionId) return;
    status('Loading…');
    const qs = query ? 'q=' + encodeURIComponent(query) : 'view=' + view;
    const res = await api('/api/moderation/referrals?' + qs);
    const list = $('modRefList');
    list.textContent = '';
    if (!res.ok) { status(res.status === 403 ? 'Moderators only.' : 'Could not load referrals.'); return; }
    if (view === 'reposts' && !query) {
      const rows = res.json.accounts || [];
      rows.forEach(a => { const li = el('li', 'rounded-xl border border-white/10 p-4'); li.append(el('p', 'text-sm text-slate-100', `@${a.handle || a.user_id}: ${a.created} posted, ${a.deleted} deleted in 30 days (last ${a.last_at})`)); const r = el('div', 'mt-2 flex gap-2'); r.append(btn('History', () => history(a.user_id, li)), btn('Block posting', () => block(a.user_id, true), true)); li.append(r); list.append(li); });
      status(rows.length ? '' : 'No account reposted often in the last 30 days.');
      return;
    }
    const rows = res.json.listings || [];
    rows.forEach(l => list.append(item(l)));
    if (view === 'reported' && !query && $('modCountReferrals')) $('modCountReferrals').textContent = rows.length ? String(rows.length) : '';
    status(rows.length ? '' : (query ? 'No matches.' : view === 'reported' ? 'No open reports.' : 'Nothing here.'));
  }

  // ---- Settings ----
  const FIELDS = [
    ['status', 'Program status', 'select', ['awaiting_launch', 'active', 'paused', 'ended']],
    ['submissions_enabled', 'Public submissions enabled', 'checkbox'],
    ['new_rider_reward', 'New-rider reward (official)', 'text'], ['referrer_reward', 'Referrer reward (official)', 'text'],
    ['eligibility', 'Eligibility', 'textarea'], ['cities', 'Supported cities (keys, comma-separated; empty = not city-specific)', 'list'],
    ['allowed_domains', 'Allowed referral domains (comma-separated; *.example.com for subdomains)', 'list'], ['code_pattern', 'Code pattern (regular expression, optional)', 'text'],
    ['code_hint', 'Code format hint', 'text'], ['redemption_limit', 'Redemption limits', 'textarea'], ['reset_info', 'Allowance reset rules', 'textarea'],
    ['link_permanence', 'Are links permanent?', 'textarea'], ['expiration_rule', 'Expiration rules', 'textarea'], ['first_ride_rule', 'First-ride requirement', 'textarea'],
    ['public_sharing', 'Public sharing allowed?', 'textarea'], ['how_to_apply', 'How to apply a referral', 'textarea'], ['info', 'Program information', 'textarea'],
    ['announcement', 'Announcement banner', 'textarea'], ['sources', 'Official sources (one per line: label | https://url)', 'sources'], ['last_verified', 'Last verified', 'date']
  ];
  const input = 'w-full min-h-[40px] px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-white';
  async function loadSettings() {
    const res = await api('/api/moderation/referrals/settings');
    const form = $('modRefSettings');
    form.textContent = '';
    if (!res.ok) { $('modRefSettingsStatus').textContent = 'Settings unavailable.'; return; }
    const s = res.json.settings;
    FIELDS.forEach(([key, label, type, options]) => {
      const wrap = el('label', `flex flex-col gap-1 ${type === 'textarea' || type === 'sources' ? 'sm:col-span-2' : ''}`);
      wrap.append(el('span', 'text-xs text-slate-400', label));
      let f;
      if (type === 'select') { f = el('select', input); options.forEach(o => { const op = el('option', '', o); op.value = o; f.append(op); }); f.value = s[key]; }
      else if (type === 'checkbox') { f = el('input'); f.type = 'checkbox'; f.checked = !!s[key]; wrap.className = 'flex items-center gap-3'; }
      else if (type === 'textarea' || type === 'sources') { f = el('textarea', input); f.rows = 2; f.value = type === 'sources' ? (s.sources || []).map(x => `${x.label} | ${x.url}`).join('\n') : (s[key] || ''); }
      else { f = el('input', input); f.type = type === 'date' ? 'date' : 'text'; f.value = type === 'list' ? (s[key] || []).join(', ') : (s[key] || ''); }
      f.name = key; f.dataset.type = type;
      wrap.append(f);
      form.append(wrap);
    });
    const save = el('button', 'sm:col-span-2 justify-self-start px-5 min-h-[44px] rounded-lg bg-gradient-to-r from-goldsoft to-gold text-[#1a1204] font-bold', 'Save settings');
    save.type = 'submit';
    form.append(save);
    $('modRefSettingsStatus').textContent = res.json.updated_at ? `Last saved ${res.json.updated_at} UTC.` : '';
  }
  async function saveSettings(e) {
    e.preventDefault();
    const body = {};
    [...$('modRefSettings').elements].forEach(f => {
      if (!f.name) return;
      const t = f.dataset.type;
      if (t === 'checkbox') body[f.name] = f.checked;
      else if (t === 'list') body[f.name] = f.value.split(',').map(x => x.trim()).filter(Boolean);
      else if (t === 'sources') body[f.name] = f.value.split('\n').map(x => x.split('|').map(y => y.trim())).filter(x => x[0] && x[1]).map(([label, url]) => ({ label, url }));
      else body[f.name] = f.value.trim() || null;
    });
    if (body.submissions_enabled && body.status === 'active' && !window.confirm('Open public referral submissions now? Only do this after Tesla has launched the program and the owner has approved.')) return;
    const res = await api('/api/moderation/referrals/settings', { method: 'PUT', body: JSON.stringify(body) });
    $('modRefSettingsStatus').textContent = res.ok ? 'Saved. Listings were not changed.' : `Not saved: ${(res.json && res.json.error) || res.status}.`;
    if (res.ok) loadSettings();
  }

  $('modRefViews').querySelectorAll('[data-ref-view]').forEach(b => b.addEventListener('click', () => {
    view = b.dataset.refView; query = ''; $('modRefQuery').value = '';
    $('modRefViews').querySelectorAll('[data-ref-view]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    load();
  }));
  $('modRefSearch').addEventListener('submit', e => { e.preventDefault(); query = $('modRefQuery').value.trim(); load(); });
  // #referrals=<code or link> (the Referrals page's "View in moderation"): search for it.
  { const m = /^#referrals=(.+)$/.exec(location.hash); if (m) { try { query = decodeURIComponent(m[1]).trim().slice(0, 300); } catch (e) { query = ''; } $('modRefQuery').value = query; } }
  $('modRefSettings').addEventListener('submit', saveSettings);
  document.addEventListener('cch:moderation-referrals', () => { if (!loaded) { loaded = true; loadSettings(); } load(); });
  // moderation.js loads first and may already have opened this tab (remembered, or a
  // #referrals link) before the listener above existed: catch up.
  if ($('modTabReferrals') && $('modTabReferrals').getAttribute('aria-selected') === 'true') document.dispatchEvent(new CustomEvent('cch:moderation-referrals'));
  // The tab's report count, with the page.
  if (sessionId) api('/api/moderation/referrals?view=reported').then(r => { if (r.ok && $('modCountReferrals')) $('modCountReferrals').textContent = (r.json.listings || []).length || ''; });
})();
