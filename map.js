// The map: MapLibre with our own LINZ-derived elevation tiles, plus LINZ Topo50 and aerial tiles draped on top.
// Tiles go through small in-page loaders ("protocols") so saved areas work with no signal.
window.MAP = (() => {
  const $ = s => document.querySelector(s), NZ = [[166.2, -47.4], [178.7, -34.3]];
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  const LINZ = 'https://basemaps.linz.govt.nz/v1/tiles/', LAYERS = { topo: 'topo-raster', aerial: 'aerial' }, KEY = 'tripr-linz-key';
  const MAXZ = { topo: 16, aerial: 17 }, SAVEZ = { topo: 15, aerial: 16 };
  let map, ready = false, onPin = () => {}, onTap = null, onTurn = () => {}, onDetail = () => {}, onKey = () => {}, onDrag = null, flying = null, style = 'topo', steep = false, exag = 1.5;

  /* ---- tile loading ---- */
  let have = {};
  const key = () => { try { return localStorage.getItem(KEY) || window.CONFIG.linzKey || '' } catch { return window.CONFIG.linzKey || '' } };
  const store = n => self.caches ? caches.open(n).catch(() => null) : Promise.resolve(null);
  const canvas = (w = 256, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c };
  const bytes = c => new Promise(r => c.toBlob(b => b.arrayBuffer().then(r)));
  let blankSea, blankClear;
  const seaTile = () => blankSea ||= (() => { const c = canvas(), g = c.getContext('2d'); g.fillStyle = 'rgb(128,0,0)'; g.fillRect(0, 0, 256, 256); return bytes(c) })();
  const clearTile = () => blankClear ||= bytes(canvas());
  async function demBytes(z, x, y, signal) {
    if (!have[z]?.has(x + '/' + y)) return (await seaTile()).slice(0);
    const u = `dem/${z}/${x}/${y}.webp`, c = await store('tripr-dem'), hit = c && await c.match(u);
    if (hit) return hit.arrayBuffer();
    const r = await fetch(u, { signal }); if (!r.ok) throw Error('Terrain tile ' + r.status);
    if (c) c.put(u, r.clone()).catch(() => {});
    return r.arrayBuffer();
  }
  const saved = (l, z, x, y) => `/offline/${l}/${z}/${x}/${y}`;
  let keyBad = '';
  async function linzTile(l, z, x, y, signal) { // Response, or null when LINZ has nothing there
    const c = await store('tripr-maps'), hit = c && await c.match(saved(l, z, x, y)); if (hit) return hit;
    const k = key(); if (!k) return null;
    const r = await fetch(`${LINZ}${LAYERS[l]}/WebMercatorQuad/${z}/${x}/${y}.webp?api=${encodeURIComponent(k)}`, { signal });
    if (r.status === 400 || r.status === 401 || r.status === 403) { if (keyBad !== k) { keyBad = k; onKey('bad') } return null }
    if (r.status === 429) { onKey('busy'); throw Error('LINZ is rate limiting') }
    return r.ok ? r : null;
  }
  async function linzBytes(l, z, x, y, signal) { // falls back to enlarging a parent tile, so gaps and offline zooming still show a map
    let err;
    for (let up = 0; up < 5 && z - up >= 5; up++) {
      let r = null; try { r = await linzTile(l, z - up, x >> up, y >> up, signal) } catch (e) { if (signal?.aborted) throw e; err = e }
      if (!r) continue;
      if (!up) return r.arrayBuffer();
      const im = await createImageBitmap(await r.blob()), s = im.width / 2 ** up, c = canvas(512), m = 2 ** up - 1;
      c.getContext('2d').drawImage(im, (x & m) * s, (y & m) * s, s, s, 0, 0, 512, 512); return bytes(c);
    }
    return (await clearTile()).slice(0);
  }
  const grids = new Map(); // decoded heights, newest last
  function grid(z, x, y) {
    const k = z + '/' + x + '/' + y; let p = grids.get(k); if (p) { grids.delete(k); grids.set(k, p); return p }
    p = demBytes(z, x, y).then(b => createImageBitmap(new Blob([b]))).then(im => {
      const c = canvas(), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536), l = new Uint8Array(65536);
      for (let i = 0; i < 65536; i++) { h[i] = d[4 * i] * 256 + d[4 * i + 1] - 32768; l[i] = d[4 * i + 2] > 64 } return p.v = { h, l } });
    p.catch(() => grids.delete(k)); grids.set(k, p); while (grids.size > 80) grids.delete(grids.keys().next().value); return p;
  }
  const RAMP = [[0, 142, 186, 112], [350, 183, 205, 124], [1000, 222, 199, 138], [1700, 176, 156, 138], [2200, 248, 250, 255], [4000, 255, 255, 255]];
  const BANDS = [[25, 252, 224, 89], [30, 245, 143, 46], [35, 212, 46, 43], [45, 115, 41, 128]];
  async function paintTile(kind, z, x, y) {
    if (!have[z]?.has(x + '/' + y)) return (await clearTile()).slice(0);
    const { h, l } = await grid(z, x, y), c = canvas(), g = c.getContext('2d'), im = g.createImageData(256, 256), d = im.data;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + .5) / 2 ** z))), m = 40075017 * Math.cos(lat) / 2 ** z / 256;
    for (let r = 0, i = 0; r < 256; r++) for (let q = 0; q < 256; q++, i++) {
      const v = h[i], o = i * 4; if (v <= 0) continue;
      if (kind === 'relief') {
        if (l[i]) { d[o] = 79; d[o + 1] = 169; d[o + 2] = 204; d[o + 3] = 255; continue }
        let k = 1; while (k < 5 && v > RAMP[k][0]) k++; const a = RAMP[k - 1], b = RAMP[k], t = Math.min(1, (v - a[0]) / (b[0] - a[0])); for (let n = 1; n < 4; n++) d[o + n - 1] = a[n] + (b[n] - a[n]) * t; d[o + 3] = 255;
      } else if (!l[i]) {
        const q0 = q ? i - 1 : i, q1 = q < 255 ? i + 1 : i, r0 = r ? i - 256 : i, r1 = r < 255 ? i + 256 : i;
        const s = Math.atan(Math.hypot((h[q1] - h[q0]) / ((q1 - q0) * m), (h[r1] - h[r0]) / ((r1 - r0) / 256 * m))) * 180 / Math.PI;
        for (const b of BANDS) if (s >= b[0]) { d[o] = b[1]; d[o + 1] = b[2]; d[o + 2] = b[3]; d[o + 3] = 150 }
      }
    }
    g.putImageData(im, 0, 0); return bytes(c);
  }
  const at = u => u.split('://')[1].split('/').map((v, i, a) => a.length === 4 && !i ? v : +v);
  function protocols() {
    maplibregl.addProtocol('dem', async (p, a) => ({ data: await demBytes(...at(p.url), a.signal) }));
    maplibregl.addProtocol('relief', async p => ({ data: await paintTile('relief', ...at(p.url)) }));
    maplibregl.addProtocol('slope', async p => ({ data: await paintTile('slope', ...at(p.url)) }));
    maplibregl.addProtocol('linz', async (p, a) => ({ data: await linzBytes(...at(p.url), a.signal) }));
  }

  /* ---- heights ---- */
  const ZH = 11, tileOf = (la, lo, z) => { const n = 2 ** z, s = la * Math.PI / 180; return [(lo + 180) / 360 * n, (1 - Math.asinh(Math.tan(s)) / Math.PI) / 2 * n] };
  function height(la, lo) { // metres, if that tile has been loaded; prep() loads them for a route
    const [X, Y] = tileOf(la, lo, ZH), x = X | 0, y = Y | 0, v = grids.get(`${ZH}/${x}/${y}`)?.v; if (!v) return 0;
    const px = Math.max(0, Math.min(254.99, (X - x) * 256 - .5)), py = Math.max(0, Math.min(254.99, (Y - y) * 256 - .5)), i = px | 0, j = py | 0, f = px - i, g = py - j, k = j * 256 + i, h = v.h;
    return (h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + 256] * (1 - f) + h[k + 257] * f) * g }
  const cover = (pts, z, pad = 0) => { // tiles touched by a route, widened by pad km
    const out = new Set(), n = 2 ** z; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[i + 1] || a, [ax, ay] = tileOf(a[0], a[1], z), [bx, by] = tileOf(b[0], b[1], z), w = pad / (40075 * Math.cos(a[0] * Math.PI / 180) / n), s = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2) + 1;
      for (let k = 0; k <= s; k++) { const x = ax + (bx - ax) * k / s, y = ay + (by - ay) * k / s; for (let u = Math.floor(x - w); u <= Math.floor(x + w); u++) for (let v = Math.floor(y - w); v <= Math.floor(y + w); v++) out.add(u + '/' + v) } } return [...out] };
  async function prep(pts) { if (!pts.length) return; await Promise.all(cover(pts, ZH).slice(0, 60).map(k => grid(ZH, ...k.split('/').map(Number)).catch(() => {}))); onDetail() }

  /* Heights along a route from the app's own terrain: a point every 25 m, evened out over 75 m so the grid's roughness doesn't count as climb.
     Against recorded tracks the climb this gives is usually within about 10%. Rejects if a tile can't be loaded. */
  async function elevate(P) {
    const step = Math.max(.025, P.slice(1).reduce((s, b, i) => s + KM(P[i], b), 0) / 40000), pts = [P[0]]; 
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], n = Math.max(1, Math.ceil(KM(a, b) / step)); for (let j = 1; j <= n; j++) pts.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]) }
    const by = new Map(), h = new Float64Array(pts.length); pts.forEach((p, i) => { const k = tileOf(p[0], p[1], ZH).map(Math.floor).join('/'); by.has(k) ? by.get(k).push(i) : by.set(k, [i]) });
    for (const [k, l] of by) { await grid(ZH, ...k.split('/').map(Number)); for (const i of l) h[i] = Math.max(0, height(...pts[i])) }
    return pts.map((p, i) => [p[0], p[1], (h[Math.max(0, i - 1)] + 2 * h[i] + h[Math.min(h.length - 1, i + 1)]) / 4]) }

  /* Markers normally test whether a hill hides them on every movement, which reads back from the graphics card each time
     and makes the whole map stutter. Here that test runs only once the map has come to rest. */
  const marks = new Set(); function marker(o) { const m = new maplibregl.Marker(o), real = m._updateOpacity; if (!real) return m; m._updateOpacity = () => {}; m.recheck = () => real.call(m, true); marks.add(m); const rm = m.remove; m.remove = function () { marks.delete(m); return rm.call(m) }; const add = m.addTo; m.addTo = function (x) { marks.add(m); return add.call(m, x) }; return m }
  /* ---- trips on the map ---- */
  const COL = { hike: '#ff7a4d', bike: '#ffd23f', raft: '#5fcbff', multi: '#ffffff' };
  let items = [], verts = [], places = []; const pins = new Map();
  const line = it => ({ type: 'Feature', properties: { key: it.key, color: COL[it.type] || '#fff', w: it.sel ? 6 : it.idea ? 2.5 : 4.5, sel: it.sel ? 1 : 0 }, geometry: { type: 'LineString', coordinates: it.pts.map(p => [p[1], p[0]]) } });
  function setItems(list) {
    items = list; if (!ready) return; const seen = new Set();
    for (const it of list) { if (!it.pts.length) continue; seen.add(it.key); let p = pins.get(it.key);
      if (!p) { const e = document.createElement('button'); e.append(document.createElement('i'), document.createElement('span')); let d = null;
        e.addEventListener('pointerdown', v => d = [v.clientX, v.clientY]); e.addEventListener('click', v => { v.stopPropagation(); if (!d || Math.hypot(v.clientX - d[0], v.clientY - d[1]) < 8 || !v.detail) onPin(it.key) });
        p = { e, m: marker({ element: e, anchor: 'left', offset: [-15, 0], opacityWhenCovered: .35 }).setLngLat([it.pts[0][1], it.pts[0][0]]).addTo(map) }; pins.set(it.key, p) }
      p.it = it; p.e.lastChild.textContent = it.name; p.e.setAttribute('aria-label', it.name); p.e.style.setProperty('--c', COL[it.type] || '#fff'); for (const [c, on] of [['pin', 1], ['idea', it.idea], ['sel', it.sel]]) p.e.classList.toggle(c, !!on); p.m.setLngLat([it.pts[0][1], it.pts[0][0]]) }
    for (const [k, p] of pins) if (!seen.has(k)) { p.m.remove(); pins.delete(k) }
    map.getSource('routes')?.setData({ type: 'FeatureCollection', features: list.filter(i => i.pts.length > 1).map(line) }); declutter();
  }
  /* turning with a mouse: right-drag (or Ctrl-drag) sideways turns, up and down tilts, and the spot under the pointer stays put */
  function orbit(dx, dy, hold) { // hold: { at: LngLat, px: {x, y} } or null for the screen centre
    map.jumpTo({ bearing: map.getBearing() + dx, pitch: Math.max(0, Math.min(80, map.getPitch() + dy)) }); if (!hold) return;
    let best = 1e9, k = 1; // panning also changes the ground height under the centre, so close in on the spot in damped steps
    for (let i = 0; i < 7; i++) { const q = map.project(hold.at), x = q.x - hold.px.x, y = q.y - hold.px.y, d = Math.hypot(x, y); if (!(d > .7) || d > 1500) return; if (d > best * .8) k *= .55; best = Math.min(best, d); map.panBy([x * k, y * k], { duration: 0 }) } }
  function turning() {
    const box = map.getCanvasContainer(); let g = null; box.addEventListener('contextmenu', e => e.preventDefault());
    box.addEventListener('mousedown', e => { if (!(e.button === 2 || e.button === 0 && e.ctrlKey)) return; e.preventDefault(); halt(); map.stop(); const r = box.getBoundingClientRect(), px = { x: e.clientX - r.left, y: e.clientY - r.top }, at = map.unproject([px.x, px.y]), q = map.project(at);
      g = { x: e.clientX, y: e.clientY, hold: Math.hypot(q.x - px.x, q.y - px.y) < 200 ? { at, px: q } : null, dot: null, dx: 0, dy: 0, raf: 0 } });
    addEventListener('mousemove', e => { if (!g) return; if (!e.buttons) return end(); const dx = e.clientX - g.x, dy = e.clientY - g.y; if (!dx && !dy) return; g.x = e.clientX; g.y = e.clientY;
      if (!g.dot && g.hold) { g.dot = document.createElement('i'); g.dot.className = 'pivot'; g.dot.style.left = g.hold.px.x + 'px'; g.dot.style.top = g.hold.px.y + 'px'; stage().append(g.dot) } g.dx += dx; g.dy += dy; if (!g.raf) g.raf = requestAnimationFrame(() => { if (!g) return; g.raf = 0; const x = g.dx, y = g.dy; g.dx = g.dy = 0; orbit(x * .35, -y * .3, g.hold) }) });
    const end = () => { if (g && (g.dx || g.dy)) orbit(g.dx * .35, -g.dy * .3, g.hold); g?.dot?.remove(); g = null }, stage = () => $('#stage'); addEventListener('mouseup', end); addEventListener('blur', end);
  }
  /* freehand drawing: one finger or the mouse button draws, a second finger hands the gesture back to the map */
  let free = false, stroke = null, onStroke = null, sq = 0;
  function setFree(on) { free = on; stroke = null; if (!ready) return; for (const h of ['dragPan', 'boxZoom', 'doubleClickZoom']) on ? map[h].disable() : map[h].enable(); $('#map').classList.toggle('free', on) }
  function strokes() {
    const down = e => { if (!free || !onStroke) return; const n = e.originalEvent.touches?.length || 1; if (n > 1) { if (stroke?.pts.length) onStroke(null, true); stroke = null; return } if (e.originalEvent.button || e.originalEvent.ctrlKey) return; stroke = { at: e.point, first: [e.lngLat.lat, e.lngLat.lng], pts: [] } };
    const move = e => { if (!stroke || (e.originalEvent.touches?.length || 1) > 1) return; const d = Math.hypot(e.point.x - stroke.at.x, e.point.y - stroke.at.y); if (d < (stroke.pts.length ? 9 : 6)) return; if (!stroke.pts.length) stroke.pts.push(stroke.first); stroke.at = e.point; stroke.pts.push([e.lngLat.lat, e.lngLat.lng]); if (!sq) sq = requestAnimationFrame(() => { sq = 0; if (stroke) onStroke?.(stroke.pts, false) }) };
    const up = () => { const s = stroke; stroke = null; if (s && s.pts.length > 1) onStroke?.(s.pts, true) };
    map.on('mousedown', down); map.on('touchstart', down); map.on('mousemove', move); map.on('touchmove', move); map.on('touchcancel', up); map.on('touchend', up); addEventListener('mouseup', up);
  }
  function setVerts(pts) { // draggable points while drawing
    while (verts.length > (pts?.length || 0)) verts.pop().remove();
    (pts || []).forEach((p, i) => { if (verts[i]) return verts[i].setLngLat([p[1], p[0]]); const e = document.createElement('i'); e.className = 'vx'; const m = marker({ element: e, draggable: true }).setLngLat([p[1], p[0]]).addTo(map);
      m.on('dragend', () => { const q = m.getLngLat(); onDrag && onDrag(verts.indexOf(m), [q.lat, q.lng]) }); verts.push(m) }) }
  let dq = 0; function declutter() { if (dq) return; dq = requestAnimationFrame(() => { dq = 0; if (!ready) return; const z = map.getZoom(), boxes = [], hit = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]), w = map.getContainer().clientWidth;
    const ps = [...pins.values()].map(p => ({ p, s: map.project(p.m.getLngLat()) })).sort((a, b) => (b.p.it.sel ? 4 : b.p.it.idea ? 0 : 2) - (a.p.it.sel ? 4 : a.p.it.idea ? 0 : 2));
    for (const { p, s } of ps) { const r = p.it.idea ? 7 : 14; boxes.push([s.x - r, s.y - r, s.x + r, s.y + r]) }
    ps.forEach(({ p, s }, i) => { const b = [s.x + 15, s.y - 14, s.x + p.it.name.length * 7.6 + 34, s.y + 14], own = p.it.sel || ((!p.it.idea || z > 7) && b[2] < w && !hit(b)); p.e.classList.toggle('nolab', !own); p.e.style.zIndex = p.it.sel ? 5 : p.it.idea ? 1 : 3; if (own) boxes.push(b) });
    for (const q of places) { let ok = z >= [0, 0, 6.2, 8][q.r] && style !== 'topo' || z < 7 && q.r === 1; if (ok) { const s = map.project(q.at), v = q.n.length * 3.6 + 3, b = [s.x - v, s.y - 9, s.x + v, s.y + 9]; ok = !hit(b); if (ok) boxes.push(b) } q.e.style.visibility = ok ? '' : 'hidden' } }) }

  /* ---- camera ---- */
  const go = o => { halt(); map.stop(); map.easeTo({ duration: calm.matches ? 0 : 900, ...o }) };
  function home(ms) { halt(); map.fitBounds(NZ, { padding: 24, pitch: 0, bearing: 0, duration: calm.matches ? 0 : ms ?? 1200 }) }
  function show(pts) { if (!pts.length) return; halt(); prep(pts); const b = new maplibregl.LngLatBounds(); pts.forEach(p => b.extend([p[1], p[0]])); const c = map.cameraForBounds(b, { padding: { top: 120, bottom: 50, left: 40, right: 130 }, maxZoom: 13 }) || {};
    const o = { center: c.center, zoom: Math.min(13, (c.zoom ?? 12)), pitch: 45, bearing: 0 }; calm.matches ? map.jumpTo(o) : map.flyTo({ ...o, duration: 1800 }) }
  const KM = (a, b) => 111.2 * Math.hypot(b[0] - a[0], (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180));
  /* Fly-through. The whole flight path is worked out first and smoothed, so the camera glides over the hills
     and doesn't follow every bump. Heights here are km above sea level, including the hill-height setting. */
  const blur = (a, w) => { w = Math.max(1, Math.round(w)); let v = a; for (let p = 0; p < 3; p++) { const n = v.length, o = new Float64Array(n); let s = 0; for (let i = -w; i <= w; i++) s += v[Math.max(0, Math.min(n - 1, i))]; for (let i = 0; i < n; i++) { o[i] = s / (2 * w + 1); s += v[Math.min(n - 1, i + w + 1)] - v[Math.max(0, i - w)] } v = o } return v };
  const crest = (a, w) => { w = Math.max(1, Math.round(w)); const n = a.length, o = new Float64Array(n), q = []; for (let i = 0, r = 0; i < n; i++) { while (r < n && r <= i + w) { while (q.length && a[q[q.length - 1]] <= a[r]) q.pop(); q.push(r++) } while (q[0] < i - w) q.shift(); o[i] = a[q[0]] } return o };
  function flightPlan(P) {
    const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + KM(P[i - 1], P[i])); const L = cum[cum.length - 1], N = Math.max(240, Math.min(3000, Math.ceil(L / .04))), ds = L / N, D = Math.max(3.5, Math.min(14, 3 + L * .1)), win = Math.max(.25, Math.min(2.5, L * .02));
    const pt = d => { d = Math.max(0, Math.min(L, d)); let a = 1, b = P.length - 1; while (a < b) { const m = a + b >> 1; cum[m] < d ? a = m + 1 : b = m } const f = (d - cum[a - 1]) / ((cum[a] - cum[a - 1]) || 1); return [P[a - 1][0] + (P[a][0] - P[a - 1][0]) * f, P[a - 1][1] + (P[a][1] - P[a - 1][1]) * f] };
    const at = Array.from({ length: N + 1 }, (_, i) => pt(i * ds)), la = blur(at.map(p => p[0]), win / ds / 2), lo = blur(at.map(p => p[1]), win / ds / 2), cos = Math.cos(P[0][0] * Math.PI / 180), n1 = Math.max(1, Math.round(win / ds));
    const turn = new Float64Array(N + 1); for (let i = 0; i <= N; i++) { const a = Math.max(0, i - n1), b = Math.min(N, i + n1), y = la[b] - la[a], x = (lo[b] - lo[a]) * cos; let v = Math.hypot(x, y) * 111 > .02 ? Math.atan2(x, y) : i ? turn[i - 1] : 0; if (i) v -= Math.round((v - turn[i - 1]) / (2 * Math.PI)) * 2 * Math.PI; turn[i] = v }
    const dir = blur(turn, Math.max(win * 1.6, D * .22) / ds), back = D * .86, up = D * .5, gnd = (a, o) => height(a, o) * exag / 1000, tz = blur(at.map((_, i) => gnd(la[i], lo[i])), Math.max(1, D * .3) / ds), cla = new Float64Array(N + 1), clo = new Float64Array(N + 1), need = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) { cla[i] = la[i] - back * Math.cos(dir[i]) / 111.2; clo[i] = lo[i] - back * Math.sin(dir[i]) / (111.2 * cos); let z = Math.max(tz[i] + up, gnd(cla[i], clo[i]) + .12 + D * .03);
      for (const f of [.2, .4, .6, .75]) z = Math.max(z, (gnd(cla[i] + (la[i] - cla[i]) * f, clo[i] + (lo[i] - clo[i]) * f) + .05 - tz[i] * f) / (1 - f)); need[i] = Math.min(z, Math.max(tz[i] + D * 1.1, gnd(cla[i], clo[i]) + .2)) }
    const w = D * .45 / ds, cz = blur(crest(need, w), w / 2.2), mix = (a, x) => { const i = Math.min(N - 1, x | 0), f = x - i; return a[i] + (a[i + 1] - a[i]) * f };
    return { L, D, pt, ms: Math.min(100000, Math.max(14000, L * 950)), pose: t => { const x = t * N; return [mix(clo, x), mix(cla, x), mix(cz, x), mix(lo, x), mix(la, x), mix(tz, x)] } } }
  const camera = c => map.jumpTo(map.calculateCameraOptionsFromTo(new maplibregl.LngLat(c[0], c[1]), c[2] * 1000, new maplibregl.LngLat(c[3], c[4]), c[5] * 1000));
  async function fly(P, done, tick = () => {}) {
    halt(); map.stop(); let L0 = 0; for (let i = 1; i < P.length; i++) L0 += KM(P[i - 1], P[i]); if (L0 < .2) return done && done();
    const f = flying = { done, t: 0, play: !calm.matches, speed: 0 };
    await Promise.all(cover(P, ZH, 9).slice(0, 78).map(k => grid(ZH, ...k.split('/').map(Number)).catch(() => {}))); if (flying !== f) return;
    const plan = flightPlan(P), tr = map.transform, c = map.getCenter(), g = tr.getCameraLngLat(), from = [g.lng, g.lat, tr.getCameraAltitude() / 1000, c.lng, c.lat, (tr.elevation || 0) / 1000];
    const e = document.createElement('i'); e.className = 'here'; f.mark = marker({ element: e }).setLngLat([P[0][1], P[0][0]]).addTo(map); map.setCenterClampedToGround(false);
    const t0 = performance.now(), LEAD = calm.matches ? 1 : 2600; let last = t0; f.dirty = true;
    const step = n => { if (flying !== f) return; const dt = Math.min(60, n - last), lead = Math.min(1, (n - t0) / LEAD), k = lead * lead * lead * (lead * (6 * lead - 15) + 10); last = n;
      const go = f.play && lead > .55 && f.t < 1 ? 1 : 0; f.speed += (go - f.speed) * (1 - Math.exp(-dt / 450)); if (f.speed > .002 && f.t < 1) f.t = Math.min(1, f.t + dt / plan.ms * f.speed);
      if (lead < 1 || f.speed > .002 || f.dirty) { f.dirty = false; const p = plan.pose(f.t); camera(lead < 1 ? p.map((v, i) => i === 2 ? Math.exp(Math.log(Math.max(.05, from[2])) * (1 - k) + Math.log(Math.max(.05, v)) * k) : from[i] + (v - from[i]) * k) : p); const q = plan.pt(f.t * plan.L); f.mark.setLngLat([q[1], q[0]]); tick(f.t, plan.L, q) }
      if (f.t >= 1 && f.play) { f.hold = f.hold || n; if (n - f.hold > 1200) return halt() } else f.hold = 0; requestAnimationFrame(step) }; requestAnimationFrame(step) }
  /* Hand the view back without a jump: keep the camera where it is and move the map's centre along the line of sight onto the ground. */
  function land() { const tr = map.transform, g = tr.getCameraLngLat(), z = tr.getCameraAltitude(), c = map.getCenter(), b = tr.elevation || 0, gap = f => { const la = g.lat + (c.lat - g.lat) * f, lo = g.lng + (c.lng - g.lng) * f; return z + (b - z) * f - height(la, lo) * exag };
    let f = .02; while (f < 4 && gap(f) > 0) f += .02; if (f >= 4) return; let lo = f - .02, hi = f; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; gap(m) > 0 ? lo = m : hi = m }
    camera([g.lng, g.lat, z / 1000, g.lng + (c.lng - g.lng) * hi, g.lat + (c.lat - g.lat) * hi, (z + (b - z) * hi) / 1000]) }
  function halt() { const f = flying; flying = null; if (!f) return; if (f.mark) { f.mark.remove(); land(); map.setCenterClampedToGround(true) } if (f.done) f.done() }
  function flySeek(t) { if (flying) { flying.t = Math.max(0, Math.min(1, t)); flying.dirty = true; flying.hold = 0 } }
  function flyPause() { if (!flying) return false; if (flying.t >= 1) { flySeek(0); flying.play = true } else flying.play = !flying.play; return flying.play }

  /* ---- look ---- */
  const dark = () => matchMedia('(prefers-color-scheme:dark)').matches;
  function setStyle(s, slope = steep) { style = s; steep = slope; if (!ready) return; const v = (l, on) => map.setLayoutProperty(l, 'visibility', on ? 'visible' : 'none');
    v('topo', s === 'topo'); v('aerial', s === 'aerial'); v('relief', true); v('shade', s === 'terrain'); v('rivers', s === 'terrain'); v('steep', slope); map.setPaintProperty('sea', 'background-color', s === 'topo' ? '#c8e6f5' : dark() ? '#0b2833' : '#9fd0de'); map.getContainer().dataset.base = s; declutter() }
  function setEx(v) { exag = v; if (ready) map.setTerrain({ source: 'dem', exaggeration: v }) }
  function setKey(k) { try { k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY) } catch {} keyBad = ''; if (ready) for (const l of ['topo', 'aerial']) map.getSource(l).setTiles([`linz://${l}/{z}/{x}/{y}`]) }

  /* ---- saving an area for offline ---- */
  function planSave(pts, l) { const out = []; for (let z = 7; z <= SAVEZ[l === 'aerial' ? 'aerial' : 'topo']; z++) for (const k of cover(pts, z, z > 13 ? 1.5 : 3)) out.push([l, z, ...k.split('/').map(Number)]);
    for (let z = 5; z <= 11; z++) for (const k of cover(pts, z, 5)) if (have[z]?.has(k)) out.push(['dem', z, ...k.split('/').map(Number)]); return out }
  async function saveArea(list, tick, stopped) { const c = await store('tripr-maps'); if (!c) throw Error('storage'); navigator.storage?.persist?.().catch(() => {}); let n = 0, bad = 0, i = 0;
    const one = async () => { while (i < list.length && !stopped()) { const [l, z, x, y] = list[i++];
      try { if (l === 'dem') await demBytes(z, x, y); else if (!await c.match(saved(l, z, x, y))) { const r = await linzTile(l, z, x, y); if (r) await c.put(saved(l, z, x, y), r); else if (keyBad) throw Error('key'); await new Promise(r => setTimeout(r, 380)) } } catch (e) { bad++; if (e.name === 'QuotaExceededError') throw e; if (bad > 40) throw Error('network') }
      tick(++n, list.length) } }; await Promise.all(Array.from({ length: 6 }, one)); return bad }

  async function start() {
    if (!window.maplibregl) throw Error('library'); have = Object.fromEntries(Object.entries(await (await fetch('dem/index.json')).json()).map(([z, l]) => [z, new Set(l)])); protocols();
    const ras = (n, max, extra = {}) => ({ type: 'raster', tiles: [n], tileSize: 256, maxzoom: max, bounds: [166, -47.6, 179, -34], ...extra }), LZ = '© <a href="https://www.linz.govt.nz/linz-copyright" target="_blank" rel="noopener">LINZ CC BY 4.0</a>';
    map = new maplibregl.Map({ container: 'map', maxPitch: 80, minZoom: 3.5, maxZoom: 18, attributionControl: false, maxBounds: [[155, -52], [190, -29]], bounds: NZ, fitBoundsOptions: { padding: 24 }, dragRotate: false, touchPitch: true, fadeDuration: 150, style: { version: 8, sources: {
      dem: { type: 'raster-dem', tiles: ['dem://{z}/{x}/{y}'], tileSize: 256, minzoom: 4, maxzoom: 11, encoding: 'terrarium' }, shade: { type: 'raster-dem', tiles: ['dem://{z}/{x}/{y}'], tileSize: 256, minzoom: 4, maxzoom: 11, encoding: 'terrarium' },
      relief: ras('relief://{z}/{x}/{y}', 11, { minzoom: 4, attribution: LZ + ' · Lakes © OpenStreetMap' }), steep: ras('slope://{z}/{x}/{y}', 11, { minzoom: 8 }), topo: ras('linz://topo/{z}/{x}/{y}', MAXZ.topo, { minzoom: 5, attribution: LZ }), aerial: ras('linz://aerial/{z}/{x}/{y}', MAXZ.aerial, { minzoom: 5, attribution: LZ + ' <a href="https://www.linz.govt.nz/data/linz-data/linz-basemaps/data-attribution" target="_blank" rel="noopener">imagery contributors</a>' }),
      rivers: { type: 'geojson', data: 'rivers.json' }, routes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } }, layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#c8e6f5' } }, { id: 'relief', type: 'raster', source: 'relief' }, { id: 'aerial', type: 'raster', source: 'aerial', layout: { visibility: 'none' } }, { id: 'topo', type: 'raster', source: 'topo' },
      { id: 'shade', type: 'hillshade', source: 'shade', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': .8, 'hillshade-shadow-color': '#2c3550' } }, { id: 'steep', type: 'raster', source: 'steep', layout: { visibility: 'none' } },
      { id: 'rivers', type: 'line', source: 'rivers', layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': '#3f9cc4', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['==', ['get', 'c'], 1], 1, .3], 12, ['case', ['==', ['get', 'c'], 1], 4, 2]] } },
      { id: 'case', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'sel'] }, paint: { 'line-color': '#0a3626', 'line-width': ['+', ['get', 'w'], 3] } },
      { id: 'route', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': ['get', 'sel'] }, paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'w'] } }] } });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left'); const scale = document.createElement('div'); scale.className = 'maplibregl-ctrl maplibregl-ctrl-scale'; $('#map .maplibregl-ctrl-bottom-left').append(scale);
    const geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true }); map.addControl(geo, 'bottom-right'); api.locate = () => geo.trigger(); geo.on('error', e => onKey(e.code === 1 ? 'gps-denied' : 'gps'));
    await new Promise((ok, no) => { map.once('style.load', ok); setTimeout(() => no(Error('timeout')), 20000) }); ready = true; map.on('error', () => {});
    map.setTerrain({ source: 'dem', exaggeration: exag }); map.setSky({ 'sky-color': '#7fb6d6', 'horizon-color': '#dfeef4', 'fog-color': '#dfeef4', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .85 });
    for (const [n, la, lo, r, pk] of PLACES) { const e = document.createElement('span'); e.className = 'pl' + (pk ? ' pk' : ''); e.textContent = n; marker({ element: e, opacityWhenCovered: 0 }).setLngLat([lo, la]).addTo(map); places.push({ n, r, e, at: [lo, la] }) }
    // our own scale bar, from zoom and latitude alone: the built-in one reads the terrain back from the graphics card on every movement
    let shown = ''; const drawScale = () => { const m = 90 * 40075016.7 * Math.cos(map.getCenter().lat * Math.PI / 180) / (512 * 2 ** map.getZoom()), p = 10 ** Math.floor(Math.log10(m)), n = m / p >= 5 ? 5 * p : m / p >= 2 ? 2 * p : p, w = Math.round(90 * n / m), t = n >= 1000 ? n / 1000 + ' km' : n + ' m'; if (t + w === shown) return; shown = t + w; scale.textContent = t; scale.style.width = w + 'px' }; drawScale();
    map.on('move', () => { drawScale(); declutter(); onTurn(-map.getBearing() * Math.PI / 180) }); map.on('moveend', declutter); { let w = 0; map.on('move', () => clearTimeout(w)); map.on('idle', () => { clearTimeout(w); w = setTimeout(() => { if (!map.isMoving()) marks.forEach(m => m.recheck()) }, 120) }) } map.on('resize', declutter); for (const e of ['mousedown', 'touchstart', 'wheel']) map.on(e, halt);
    strokes(); turning();
    map.on('click', e => { const q = [e.lngLat.lat, e.lngLat.lng]; if (onTap) return onTap(q); const r = map.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: ['case'] })[0]; if (r) onPin(r.properties.key) });
    map.on('mousemove', e => map.getCanvas().style.cursor = onTap ? 'crosshair' : ''); new ResizeObserver(() => map.resize()).observe($('#map'));
    setStyle(style, steep); setItems(items); onTurn(0);
  }
  const api = { elevate, orbit, flySeek, flyPause, setFree, set onStroke(f) { onStroke = f }, start, setItems, setVerts, show, fly, halt, home, setStyle, setEx, setKey, planSave, saveArea, prep, height, hasKey: () => !!key(), zoom: k => go({ zoom: map.getZoom() + k, duration: calm.matches ? 0 : 300 }), tilt: () => go({ pitch: map.getPitch() > 10 ? 0 : 60 }), north: () => go({ bearing: 0 }),
    get view() { return { p: map.getPitch(), b: map.getBearing(), z: map.getZoom() } }, get map() { return map }, set onPin(f) { onPin = f }, set onTap(f) { onTap = f }, set onTurn(f) { onTurn = f }, set onDetail(f) { onDetail = f }, set onKey(f) { onKey = f }, set onDrag(f) { onDrag = f } };
  return api;
})();
