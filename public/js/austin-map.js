/* Shared Austin map pieces, so the Zones page map (infrastructure.html) and the
   homepage minimap (index.html) can't drift apart:
     - styleUrl(): the basemap, CARTO Dark Matter (every map, both themes);
       styleBasemap(map) is a no-op kept for its callers
     - addServiceZone(map, coords, look): the gold service zone (both maps;
       the replay passes a quieter look)
     - SERVICE_ZONE: the Austin service-zone boundary, for the replay (the
       Zones page and homepage keep their own copy; a test keeps all three equal)
     - DALLAS_SERVICE_ZONE: the Dallas service-zone boundary (Zones page and
       homepage minimap; the only copy)
     - addFeatures(map): the Zones map's camera markers only (not the
       minimap). Robotaxi facilities (charging hubs, staging grounds) are
       js/zones-facilities.js, from the shared /data/facilities.json.
     - Cybercabs spotted by the traffic-camera watch (GET /api/camera-sightings,
       worker/camera-sightings.js): one marker per camera with a detection in
       the last 24 hours, refreshed every 60s and reconciled by camera_id.
     - setFollowingSpots(list): the Following filter (js/zones-following.js)
       draws its own markers with the same look and grouping, in place of the
       camera markers; null goes back to the cameras, with no refresh while hidden.
   Needs MapLibre (maplibregl) and the page's map instance. */
window.CCCAustinMap = (function () {
  // Every map on the site uses CARTO's Dark Matter basemap (owner's choice,
  // Oct 2026), in both site themes: the original Dark Matter style, no key.
  // Its tiles carry their own credit (© CARTO, © OpenStreetMap contributors),
  // which MapLibre's attribution control shows.
  const DARK_MATTER = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
  function styleUrl() { return DARK_MATTER; }
  // Kept for the pages that call it on load: Dark Matter is used as designed,
  // so there is nothing to recolour.
  function styleBasemap() {}

  // The Austin service zone (lng, lat), the same boundary as the Zones page.
  // Expanded Dec 2026, north to the edges of Leander, Georgetown and Hutto:
  // reconstructed from a map image (no official coordinates), calibrated on the
  // previous boundary and on OpenStreetMap highways. The southern part is the
  // previous boundary, unchanged. 687.9 mi² as traced; the reported area, 689,
  // is what the site shows (docs/verification/austin-zone-expansion/2026-12).
  const SERVICE_ZONE = [
    [-97.885771, 30.338962], [-97.909771, 30.307901], [-97.897044, 30.288371], [-97.902014, 30.256838],
    [-97.935832, 30.178153], [-97.936279, 30.175427], [-97.806915, 30.105630], [-97.681138, 30.127452],
    [-97.666714, 30.107566], [-97.628565, 30.050949], [-97.562004, 30.070279], [-97.542289, 30.131728],
    [-97.541842, 30.135236], [-97.601792, 30.177340], [-97.603322, 30.178746], [-97.479603, 30.368874],
    [-97.538685, 30.432688], [-97.522993, 30.489583], [-97.531797, 30.500823], [-97.538492, 30.517535],
    [-97.575666, 30.524939], [-97.584087, 30.570093], [-97.604384, 30.611252], [-97.687858, 30.600982],
    [-97.870307, 30.581165], [-97.872383, 30.477247], [-97.862448, 30.441071], [-97.855754, 30.394352],
    [-97.836399, 30.357210], [-97.885771, 30.338962]
  ];

  // The Dallas service zone (lng, lat), expanded Nov 2026 north past I-635 to
  // the edges of Carrollton, Farmers Branch, Addison and Richardson, with Love
  // Field inside. An estimate reconstructed from two of Tesla's maps (no official
  // coordinates). Corrected Dec 2026: the whole outline calibrated on highways;
  // about 149.7 mi² measured, shown as 150
  // (docs/verification/dallas-zone-expansion/accuracy-2026-12).
  const DALLAS_SERVICE_ZONE = [
    [-96.924340, 32.816049], [-96.899732, 32.822112], [-96.876124, 32.845843], [-96.872298, 32.853623],
    [-96.902763, 32.955494], [-96.851272, 32.954636], [-96.844604, 32.955984], [-96.718697, 32.956329],
    [-96.709090, 32.882526], [-96.728583, 32.813894], [-96.737422, 32.779712], [-96.751782, 32.764251],
    [-96.786576, 32.742476], [-96.815170, 32.735153], [-96.922504, 32.746592], [-96.924340, 32.816049]
  ];

  // The service zone in gold: a light wash (the streets show through), a soft
  // wide glow, then a crisp bright outline. Call on load. `look` overrides the
  // strengths (the replay keeps the zone quiet under its gold markers).
  // look.id names a second zone on the same map (Dallas): its source and layers
  // get that suffix; without it the ids are Austin's, as before.
  // A refined zone: a faint gold wash (streets and labels read through it), a
  // barely-there halo and a thin crisp outline that thickens a touch as you
  // zoom in. A look can still pass its own width (a number).
  function addServiceZone(map, coords, look = {}) {
    const L = Object.assign({ fill: 0.05, glow: 0.18, line: '#FAE030', width: ['interpolate', ['linear'], ['zoom'], 8, 1.4, 11, 1.7, 14, 2.2], lineOpacity: 0.95 }, look);
    const sfx = L.id ? '-' + L.id : '';
    map.addSource('service-zone' + sfx, {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } }
    });
    map.addLayer({ id: 'zone-fill' + sfx, type: 'fill', source: 'service-zone' + sfx, paint: { 'fill-color': '#FAE030', 'fill-opacity': L.fill } });
    map.addLayer({ id: 'zone-line-glow' + sfx, type: 'line', source: 'service-zone' + sfx, layout: { 'line-join': 'round' }, paint: { 'line-color': '#FAE030', 'line-width': 4, 'line-blur': 3, 'line-opacity': L.glow } });
    map.addLayer({ id: 'zone-line' + sfx, type: 'line', source: 'service-zone' + sfx, layout: { 'line-join': 'round' }, paint: { 'line-color': L.line, 'line-width': L.width, 'line-opacity': L.lineOpacity } });
  }

  // opts.city: optional () => 'austin' | 'dallas' (the Zones page's selected
  // city); the camera markers follow it. Austin requests are unchanged.
  // Returns { refreshCameras } so the page can reload them on a city switch.
  function addFeatures(map, opts = {}) {
    const cityOf = typeof opts.city === 'function' ? opts.city : () => 'austin';
    // ---- Cybercabs spotted by the traffic-camera watch ----
    // One marker per camera with a detection in the last 24 hours (the API
    // returns each camera's latest), at the camera's own location. Refreshed
    // every 60s and reconciled by camera_id, so a refresh never duplicates a
    // marker. A failed or empty response simply leaves no camera markers.
    const CAMERA_REFRESH_MS = 60000;
    const CAMERA_TIME = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago', timeZoneName: 'short' };
    const cameraMarkers = new Map();   // camera_id -> { marker, key }
    const followingMarkers = new Map();   // js/zones-following.js: spot id -> { marker, name }
    let followingOn = false;
    const escapeHtml = v => String(v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

    function cameraPopupHtml(d) {
      const when = new Date(d.observed_at).toLocaleString('en-US', CAMERA_TIME);
      const image = typeof d.image_url === 'string' && /^\/api\/camera-sightings\/[A-Za-z0-9-]+\/image$/.test(d.image_url)
        ? `<img src="${d.image_url}" alt="Traffic camera capture of a Cybercab at ${escapeHtml(d.camera_name)}" class="block rounded-lg mb-2" style="width:220px;max-width:100%;aspect-ratio:16/9;object-fit:cover;background:#0c1119;">`
        : `<div class="flex items-center justify-center rounded-lg mb-2 text-xs text-slate-400 border border-dashed border-[rgba(250,224,48,0.35)]" style="width:220px;max-width:100%;aspect-ratio:16/9;">Capture image pending</div>`;
      return `
         <div class="text-[11px] uppercase tracking-wide text-gold font-semibold mb-1">Cybercab spotted</div>
         ${image}
         <div class="font-display font-bold text-sm mb-0.5">${escapeHtml(d.camera_name)}</div>
         <div class="text-xs text-slate-300">${escapeHtml(when)}</div>`;
    }

    function cameraMarkerElement(name, label) {
      // As in the iOS app: a 26px dark disc with a thin gold ring and a soft
      // shadow (no glow), inside a 44px tap target so it is easy to hit on a phone.
      const el = document.createElement('div');
      el.className = 'camera-cybercab';
      el.setAttribute('aria-label', label || `Cybercab seen by the traffic camera at ${name}`);
      el.style.cssText = 'width:44px;height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer;';
      el.innerHTML = `<span style="width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(15,16,17,0.94);box-shadow:0 0 0 1px rgba(250,224,48,0.85),0 1.5px 3px rgba(0,0,0,0.55);"><img src="images/CybercabOverhead.png" alt="" width="20" height="20" style="width:20px;height:20px;object-fit:contain;pointer-events:none;"></span>`;
      return el;
    }

    // ---- Grouping, as in the iOS app: Cybercabs that would overlap on screen
    // merge into one marker with a count; a click zooms in until they separate.
    // Positions and counts are the real ones; nothing is moved or invented.
    const GROUP_PX = 40;
    const clusterMarkers = [];
    function clusterElement(n) {
      const el = document.createElement('div');
      el.className = 'camera-cybercab-cluster';
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', followingOn ? `${n} Cybercabs spotted nearby by people you follow. Click to zoom in.` : `${n} Cybercabs seen by nearby traffic cameras. Click to zoom in.`);
      el.style.cssText = 'position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer;';
      el.innerHTML = `<span style="width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(15,16,17,0.94);box-shadow:0 0 0 1.25px #FAE030,0 1.5px 3px rgba(0,0,0,0.55);"><img src="images/CybercabOverhead.png" alt="" width="22" height="22" style="width:22px;height:22px;object-fit:contain;pointer-events:none;"></span>`
        + `<span style="position:absolute;top:2px;right:0;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#FAE030;color:#1a1204;font:700 10.5px/16px Inter,system-ui,sans-serif;text-align:center;">${n}</span>`;
      return el;
    }
    function listPopupHtml(members) {
      return `<div class="text-[11px] uppercase tracking-wide text-gold font-semibold mb-1">${members.length} Cybercabs here</div>`
        + members.map(m => `<div class="text-xs text-slate-200 py-0.5">${escapeHtml(m.name)}</div>`).join('');
    }
    function regroup() {
      clusterMarkers.splice(0).forEach(c => c.remove());
      const entries = followingOn ? [...followingMarkers.values()] : [...cameraMarkers.values()];
      if (typeof map.project !== 'function') return;   // no screen projection: leave every marker as is
      const pts = entries.map(e => ({ e, p: map.project(e.marker.getLngLat()) }));
      const used = new Set();
      for (const a of pts) {
        if (used.has(a)) continue;
        const group = pts.filter(b => !used.has(b) && Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) <= GROUP_PX);
        group.forEach(g => used.add(g));
        if (group.length === 1) { a.e.marker.getElement().style.display = 'flex'; continue; }
        group.forEach(g => { g.e.marker.getElement().style.display = 'none'; const pop = g.e.marker.getPopup(); if (pop && pop.isOpen && pop.isOpen()) pop.remove(); });
        const lls = group.map(g => g.e.marker.getLngLat());
        const lng = lls.reduce((s, l) => s + l.lng, 0) / lls.length, lat = lls.reduce((s, l) => s + l.lat, 0) / lls.length;
        const el = clusterElement(group.length);
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([lng, lat]).addTo(map);
        el.addEventListener('click', ev => {
          ev.stopPropagation();
          // Already zoomed right in (cameras metres apart): list them instead.
          if (map.getZoom() >= 16) {
            new maplibregl.Popup({ offset: 20, maxWidth: '248px' }).setLngLat([lng, lat]).setHTML(listPopupHtml(group.map(g => g.e))).addTo(map);
            return;
          }
          const b = new maplibregl.LngLatBounds();
          lls.forEach(l => b.extend(l));
          map.fitBounds(b, { padding: 90, maxZoom: 16.5, duration: 700 });
        });
        clusterMarkers.push(marker);
      }
    }
    let regroupFrame = 0;
    const regroupSoon = () => { if (!regroupFrame) regroupFrame = requestAnimationFrame(() => { regroupFrame = 0; regroup(); }); };
    if (typeof map.on === 'function') { map.on('zoom', regroupSoon); map.on('moveend', regroupSoon); }

    function reconcileCameraMarkers(detections) {
      const seen = new Set();
      for (const d of detections) {
        if (!d || typeof d.camera_id !== 'string' || !Number.isFinite(d.lat) || !Number.isFinite(d.lng) || seen.has(d.camera_id)) continue;
        seen.add(d.camera_id);
        const key = `${d.observed_at}|${d.lat}|${d.lng}|${d.image_url}|${d.camera_name}`;
        const existing = cameraMarkers.get(d.camera_id);
        if (existing) {
          if (existing.key !== key) {
            existing.marker.setLngLat([d.lng, d.lat]);
            existing.marker.getPopup().setHTML(cameraPopupHtml(d));
            existing.key = key;
            existing.name = d.camera_name;
          }
          continue;
        }
        const marker = new maplibregl.Marker({ element: cameraMarkerElement(d.camera_name), anchor: 'center' })
          .setLngLat([d.lng, d.lat])
          .setPopup(new maplibregl.Popup({ offset: 18, maxWidth: '248px' }).setHTML(cameraPopupHtml(d)))
          .addTo(map);
        cameraMarkers.set(d.camera_id, { marker, key, name: d.camera_name });
      }
      for (const [id, entry] of cameraMarkers) {
        if (!seen.has(id)) { entry.marker.remove(); cameraMarkers.delete(id); }
      }
      regroup();
    }

    // The Following filter's markers: drawn by this file so they group the same
    // way. A list replaces the camera markers; null brings the cameras back.
    function setFollowingSpots(spots) {
      followingMarkers.forEach(e => e.marker.remove());
      followingMarkers.clear();
      if (spots === null) {
        followingOn = false;
        refreshCameraMarkers();
        regroup();
        return;
      }
      if (!followingOn) {
        followingOn = true;
        cameraSeq++;   // a camera answer still on its way must not land on this view
        cameraMarkers.forEach(e => e.marker.remove());
        cameraMarkers.clear();
      }
      for (const s of spots) {
        const popup = new maplibregl.Popup({ offset: 18, maxWidth: '268px' }).setHTML(s.html);
        const marker = new maplibregl.Marker({ element: cameraMarkerElement(s.name, s.label), anchor: 'center' })
          .setLngLat([s.lng, s.lat]).setPopup(popup).addTo(map);
        followingMarkers.set(s.id, { marker, name: s.name });
      }
      regroup();
    }

    let cameraSeq = 0;   // only the newest request's answer is shown (a city switch mid-request)
    async function refreshCameraMarkers() {
      if (followingOn) return;   // Following shows its own markers and asks for nothing here
      const mine = ++cameraSeq;
      const city = cityOf();
      let detections = [];
      try {
        const r = await fetch(city === 'austin' ? '/api/camera-sightings' : `/api/camera-sightings?city=${encodeURIComponent(city)}`);
        const body = r.ok ? await r.json() : [];
        detections = Array.isArray(body) ? body : [];
      } catch (e) { detections = []; }
      if (mine !== cameraSeq) return;
      reconcileCameraMarkers(detections);
    }

    refreshCameraMarkers();
    setInterval(() => { if (!document.hidden) refreshCameraMarkers(); }, CAMERA_REFRESH_MS);
    return { refreshCameras: refreshCameraMarkers, setFollowingSpots };
  }
  return { DARK_MATTER, styleUrl, styleBasemap, addServiceZone, addFeatures, SERVICE_ZONE, DALLAS_SERVICE_ZONE };
})();
