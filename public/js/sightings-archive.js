// Archived sightings (worker/sightings-public.js apiListArchivedSightings):
// gallery sightings recovered after the December 2026 data loss, shown as
// they were published, below the live gallery. Hidden when there are none.
(function () {
  'use strict';
  const WORKER = (typeof CCC !== 'undefined' && CCC.apiOrigin) || '';
  const $ = id => document.getElementById(id);
  const section = $('archiveSection'), grid = $('archiveGrid'), more = $('archiveMore');
  if (!section || !grid) return;
  let cursor = null, loading = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function when(iso, zone) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    try { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: zone || 'America/Chicago' }); }
    catch (e) { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  }
  function card(s) {
    const article = el('article', 'glass rounded-2xl max-sm:rounded-xl overflow-hidden flex flex-col border border-white/10');
    if (s.image_url) {
      const img = el('img', 'w-full aspect-[4/3] object-cover bg-panel');
      img.loading = 'lazy'; img.decoding = 'async';
      img.src = WORKER + s.image_url;
      img.alt = s.city ? `Archived sighting in ${s.city}` : 'Archived sighting';
      img.addEventListener('error', () => img.remove());
      article.appendChild(img);
    }
    const body = el('div', 'p-3.5 flex items-center gap-2 flex-wrap max-sm:p-2.5');
    if (s.city) body.appendChild(el('span', 'vcard-city', s.city));
    body.appendChild(el('span', 'ml-auto text-xs text-slate-400', when(s.spotted_at, s.time_zone)));
    article.appendChild(body);
    return article;
  }
  async function load() {
    if (loading) return;
    loading = true; if (more) more.disabled = true;
    try {
      const url = new URL(WORKER + '/api/sightings/archived', location.href);
      if (cursor) url.searchParams.set('cursor', cursor);
      const res = await fetch(url);
      if (!res.ok) throw new Error('http_' + res.status);
      const body = await res.json();
      const items = Array.isArray(body.sightings) ? body.sightings : [];
      if (items.length) section.classList.remove('hidden');
      for (const s of items) grid.appendChild(card(s));
      cursor = body.next_cursor || null;
      if (more) more.classList.toggle('hidden', !cursor);
    } catch (e) {
      // The live gallery above is unaffected; the archive simply stays hidden.
    } finally {
      loading = false; if (more) more.disabled = false;
    }
  }
  if (more) more.addEventListener('click', load);
  load();
})();
