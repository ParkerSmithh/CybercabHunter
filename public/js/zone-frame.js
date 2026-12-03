/* CCCZoneFrame: the padding that shows a whole service zone, clear of the
   controls drawn over the map. Viewport padding only: the polygon is untouched.

   pick(ring, size, base, rects, gap): ring [[lng,lat],...], size {w,h} of the
   map in px, base {top,right,bottom,left} the minimum padding, rects the
   controls as {left,top,right,bottom} in the map's px. Returns the padding with
   the largest zoom at which no control covers any of the zone (the base padding
   when there is none, e.g. a map too small for both). */
window.CCCZoneFrame = (() => {
  'use strict';
  const merc = ([lng, lat]) => [lng / 360 + 0.5, 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI)];

  // The ring in px for one padding: fitted and centred, as fitBounds does.
  function project(pts, size, pad) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = size.w - pad.left - pad.right, h = size.h - pad.top - pad.bottom;
    if (w <= 0 || h <= 0) return null;
    const scale = Math.min(w / (x1 - x0), h / (y1 - y0));
    const cx = pad.left + w / 2, cy = pad.top + h / 2, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    return { scale, ring: pts.map(p => [cx + (p[0] - mx) * scale, cy + (p[1] - my) * scale]) };
  }

  // Does the filled ring touch the rectangle?
  function covers(ring, r) {
    const inRect = p => p[0] > r.left && p[0] < r.right && p[1] > r.top && p[1] < r.bottom;
    const corners = [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]];
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const meet = (a, b, c, d) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
    let inside = false;
    const p = corners[0];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i];
      if (inRect(b)) return true;
      for (let k = 0; k < 4; k++) if (meet(a, b, corners[k], corners[(k + 1) % 4])) return true;
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }

  const STEP = 4;   // px between the positions tried
  function pick(ring, size, base, rects, gap = 8) {
    const pts = ring.map(merc);
    const whole = project(pts, size, base);
    if (!whole) return base;
    const grown = rects.map(r => ({ left: r.left - gap, top: r.top - gap, right: r.right + gap, bottom: r.bottom + gap }));
    const clear = at => !grown.some(r => covers(at, r));
    if (clear(whole.ring)) return base;
    const xs = whole.ring.map(p => p[0]), ys = whole.ring.map(p => p[1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w0 = Math.max(...xs) - x0, h0 = Math.max(...ys) - y0;
    // Largest first; at each size, the clear position nearest the middle.
    for (let k = 1; k > 0.15; k *= 0.97) {
      const w = w0 * k, h = h0 * k;
      const maxX = size.w - base.right - w, maxY = size.h - base.bottom - h;
      const midX = (base.left + maxX) / 2, midY = (base.top + maxY) / 2;
      let best = null;
      for (let x = base.left; x <= maxX + 0.5; x += STEP) for (let y = base.top; y <= maxY + 0.5; y += STEP) {
        const off = (x - midX) ** 2 + (y - midY) ** 2;
        if (best && off >= best.off) continue;
        if (clear(whole.ring.map(p => [x + (p[0] - x0) * k, y + (p[1] - y0) * k]))) best = { x, y, off };
      }
      if (best) return { top: best.y, left: best.x, right: size.w - best.x - w, bottom: size.h - best.y - h };
    }
    return base;
  }

  // The visible elements over the map, in its px.
  function rectsOver(container, elements) {
    const m = container.getBoundingClientRect();
    return elements.map(el => el.getBoundingClientRect())
      .filter(r => r.width && r.height && r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom)
      .map(r => ({ left: r.left - m.left, top: r.top - m.top, right: r.right - m.left, bottom: r.bottom - m.top }));
  }

  return { pick, project: (ring, size, pad) => project(ring.map(merc), size, pad), covers, rectsOver };
})();
