/* DB Modeler arrangement wizards. Pure functions (no DOM), so they can be tested with `node --test tests/js`.
 * Every arrangement takes the tables of the current view and returns new centre positions that never overlap.
 * 2D kinds return {x, y}. The 3D counterparts (ids end in "3d") also return z: X = tag, Y = inheritance (parents above children),
 * Z = the "other way" that used to need more columns or rows, so the same schema takes far less room. Tables on different z never touch.
 *   nodes: [{id, x, y, w, h, tags: [tagId]}]   (x, y: centre, may be null)
 *   edges: [{parent, child, m2m}]               (foreign keys; parent is the referenced table)
 *   opts:  {tagOrder: [tagId], focusTags: [tagId] (tags shown in this view), gap, minDist}
 * Result: Map id -> {x, y[, z]}, centred on 0,0,0. */
(function (root) {
  const GAP = 40, MIN_DIST = 70, ZGAP = 220; // ZGAP: distance between two depth slots in 3D

  const byName = (a, b) => String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)) || (a.id > b.id ? 1 : -1);
  const center = pos => {
    if (!pos.size) return pos;
    let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18;
    pos.forEach(p => { x0 = Math.min(x0, p.x - p.w / 2); x1 = Math.max(x1, p.x + p.w / 2); y0 = Math.min(y0, p.y - p.h / 2); y1 = Math.max(y1, p.y + p.h / 2); });
    const dx = (x0 + x1) / 2, dy = (y0 + y1) / 2, out = new Map(), zs = [...pos.values()].filter(p => p.z !== undefined).map(p => p.z);
    const dz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0; // z is in slots here, and becomes ZGAP units in the result
    pos.forEach((p, id) => out.set(id, p.z === undefined ? {x: Math.round(p.x - dx), y: Math.round(p.y - dy)} : {x: Math.round(p.x - dx), y: Math.round(p.y - dy), z: Math.round((p.z - dz) * ZGAP)}));
    return out;
  };
  const put = (pos, n, x, y, z) => pos.set(n.id, z === undefined ? {x, y, w: n.w, h: n.h} : {x, y, z, w: n.w, h: n.h});

  /** The tag a table is filed under: its first tag (in tag order), preferring the tags shown in this view. null = no tag. */
  function primary(n, o) {
    const order = o.tagOrder || [], f = o.focusTags && o.focusTags.length ? o.focusTags : null;
    const c = (n.tags || []).filter(t => order.includes(t) && (!f || f.includes(t))).sort((x, y) => order.indexOf(x) - order.indexOf(y));
    return c.length ? c[0] : null;
  }
  /** Tables grouped by tag, in tag order (untagged last), each group sorted by name. Returns [[tag, nodes]]. */
  function groupsOf(nodes, o) {
    const order = o.tagOrder || [], m = new Map();
    [...nodes].sort(byName).forEach(n => { const t = primary(n, o); (m.get(t) || m.set(t, []).get(t)).push(n); });
    return [...m.entries()].sort((a, b) => (a[0] == null ? 1e9 : order.indexOf(a[0])) - (b[0] == null ? 1e9 : order.indexOf(b[0])));
  }
  const tagSorted = (nodes, o) => groupsOf(nodes, o).flatMap(g => g[1]);

  /** Pack a list into `cols` columns, each filled top to bottom, columns as wide as their widest table. Returns the size. */
  function columnsOf(list, cols, gap, pos, ox = 0, oy = 0) {
    const per = Math.ceil(list.length / cols), groups = [];
    for (let c = 0; c < cols; c++) groups.push(list.slice(c * per, (c + 1) * per));
    let x = ox, H = 0;
    groups.filter(g => g.length).forEach(g => {
      const w = Math.max(...g.map(n => n.w)); let y = oy;
      g.forEach(n => { put(pos, n, x + n.w / 2, y + n.h / 2); y += n.h + gap; });
      H = Math.max(H, y - gap - oy); x += w + gap;
    });
    return {w: Math.max(0, x - gap - ox), h: H};
  }
  /** Column count that makes the block closest to a 16:10 screen. */
  function bestCols(list, gap, ratio = 1.6) {
    let best = 1, score = 1e18;
    for (let c = 1; c <= Math.max(1, list.length); c++) {
      const s = columnsOf(list, c, gap, new Map()), sc = Math.abs(Math.log((s.w || 1) / (s.h || 1) / ratio));
      if (sc < score - 1e-9) { score = sc; best = c; }
    }
    return best;
  }

  /** Tag columns, filled top to bottom. A table goes into the tag's column where it can sit highest, but always below all of its parents
   *  (so parents are above children everywhere, across tags too). uniform: equal cells (the grid) instead of tight columns. */
  function bands(nodes, edges, o, uniform, fold) {
    const pos = new Map(); if (!nodes.length) return pos;
    const {parents, depth} = hierarchy(nodes, edges), gap = o.gap, groups = groupsOf(nodes, o), byId = new Map(nodes.map(n => [n.id, n]));
    const cw = Math.max(...nodes.map(n => n.w)), ch = Math.max(...nodes.map(n => n.h)), W = n => uniform ? cw : n.w, H = n => uniform ? ch : n.h;
    const T = Math.max(ch, Math.sqrt(nodes.reduce((s, n) => s + (W(n) + gap) * (H(n) + gap), 0) / 1.6) * (fold ? .6 : 1)); // column height that makes the whole a 16:10 screen (3D: shorter, the rest goes in depth)
    const rank = new Map(); groups.forEach(([, g], i) => g.forEach(n => rank.set(n.id, i)));
    const cols = new Map(groups.map(([t, g]) => [t, Array.from({length: Math.max(1, Math.ceil(g.reduce((s, n) => s + H(n) + gap, 0) / T))}, () => ({bottom: 0, items: []}))]));
    const placed = new Map();
    [...nodes].sort((a, b) => depth.get(a.id) - depth.get(b.id) || rank.get(a.id) - rank.get(b.id) || byName(a, b)).forEach(n => {
      const above = Math.max(0, ...parents.get(n.id).map(p => placed.get(p).top + H(byId.get(p)) + gap));
      let best = null, top = 1e18;
      cols.get(primary(n, o)).forEach(c => { const t = Math.max(c.bottom, above); if (t < top - 1e-9) { top = t; best = c; } });
      best.bottom = top + H(n) + gap; best.items.push({n, top}); placed.set(n.id, {top});
    });
    let x = 0;
    groups.forEach(([t]) => {
      const cs = cols.get(t).filter(c => c.items.length);
      if (fold) { // 3D: one X slot per tag; its columns lie behind each other along Z
        const w = Math.max(...cs.flatMap(c => c.items.map(i => W(i.n))));
        cs.forEach((c, zi) => c.items.forEach(({n, top}) => put(pos, n, x + w / 2, top + H(n) / 2, zi)));
        x += w + gap; return;
      }
      cs.forEach(c => {
        const w = Math.max(...c.items.map(i => W(i.n)));
        c.items.forEach(({n, top}) => put(pos, n, x + (uniform ? w / 2 : n.w / 2), top + H(n) / 2));
        x += w + gap;
      });
      x += gap * 2; // a wider gutter between tags
    });
    return center(pos);
  }
  const columns3d = (nodes, edges, o) => bands(nodes, edges, o, false, true), grid3d = (nodes, edges, o) => bands(nodes, edges, o, true, true);
  const columns = (nodes, edges, o) => bands(nodes, edges, o, false);
  const grid = (nodes, edges, o) => bands(nodes, edges, o, true);

  /** Final pass for arrangements that place tables by x first: tables only ever move down, until each is below all its parents and touches nothing. */
  function gravity(pos, nodes, edges, o) {
    const {parents} = hierarchy(nodes, edges), byId = new Map(nodes.map(n => [n.id, n]));
    // process from the top, but never a child before its parents
    const done = new Set(), queue = [...nodes].sort((a, b) => (pos.get(a.id).y - a.h / 2) - (pos.get(b.id).y - b.h / 2) || byName(a, b)), placed = [];
    while (queue.length) {
      const i = queue.findIndex(n => parents.get(n.id).every(p => done.has(p))), n = queue.splice(i < 0 ? 0 : i, 1)[0], p = pos.get(n.id);
      let top = Math.max(p.y - n.h / 2, ...parents.get(n.id).map(q => pos.get(q).y + byId.get(q).h / 2 + o.gap));
      for (let moved = true; moved;) { moved = false; placed.forEach(m => { const q = pos.get(m.id);
        if (Math.abs(q.x - p.x) < (m.w + n.w) / 2 + o.gap && top < q.y + m.h / 2 + o.gap && top + n.h > q.y - m.h / 2 - o.gap) { top = q.y + m.h / 2 + o.gap; moved = true; } }); }
      p.y = top + n.h / 2; placed.push(n); done.add(n.id);
    }
    return pos;
  }

  /** Spread: each tag keeps its own strip (left to right). Inside a strip the present arrangement is kept, but tables are pushed apart until none touch and every table is below its parents. */
  function spread(nodes, edges, o) {
    const pos = new Map(); if (!nodes.length) return pos;
    let cursor = 0;
    groupsOf(nodes, o).forEach(([, g]) => {
      const seen = new Set(), P = g.map((n, i) => { // tables without a position (or stacked on the same spot) get a deterministic place on a spiral
        let x = n.x, y = n.y; const k = x == null || y == null ? '' : Math.round(x) + ',' + Math.round(y);
        if (k === '' || seen.has(k)) { const a = i * 2.4, r = 40 * Math.sqrt(i + 1); x = (x ?? 0) + Math.cos(a) * r; y = (y ?? 0) + Math.sin(a) * r; }
        seen.add(Math.round(x) + ',' + Math.round(y)); return {id: n.id, x, y, w: n.w, h: n.h};
      });
      for (let it = 0; it < 4000; it++) {
        let hit = false;
        for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
          const a = P[i], b = P[j], dx = b.x - a.x, dy = b.y - a.y;
          const ox = (a.w + b.w) / 2 + o.gap - Math.abs(dx), oy = (a.h + b.h) / 2 + o.gap - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue; hit = true;
          if (ox < oy) { const s = (dx >= 0 ? 1 : -1) * (ox / 2 + .5); a.x -= s; b.x += s; } else { const s = (dy >= 0 ? 1 : -1) * (oy / 2 + .5); a.y -= s; b.y += s; }
        }
        if (!hit) break;
      }
      const x0 = Math.min(...P.map(p => p.x - p.w / 2)), x1 = Math.max(...P.map(p => p.x + p.w / 2)), y0 = Math.min(...P.map(p => p.y - p.h / 2)), y1 = Math.max(...P.map(p => p.y + p.h / 2));
      P.forEach(p => pos.set(p.id, {x: p.x - x0 + cursor, y: p.y - (y0 + y1) / 2, w: p.w, h: p.h}));
      cursor += x1 - x0 + o.gap * 3;
    });
    return center(gravity(pos, nodes, edges, o));
  }

  /** Parents of each table, loops cut (an edge that closes a loop is ignored). Returns {parents, kids, depth}. */
  function hierarchy(nodes, edges) {
    const ids = new Set(nodes.map(n => n.id)), kids = new Map(nodes.map(n => [n.id, []])), parents = new Map(nodes.map(n => [n.id, []]));
    const seenE = new Set();
    edges.forEach(e => {
      const k = e.parent + '>' + e.child;
      if (e.m2m || e.parent === e.child || !ids.has(e.parent) || !ids.has(e.child) || seenE.has(k)) return;
      seenE.add(k); kids.get(e.parent).push(e.child);
    });
    const state = new Map(), kept = [];
    const walk = id => { state.set(id, 1); kids.get(id).forEach(c => { if (state.get(c) === 1) return; kept.push([id, c]); if (!state.has(c)) walk(c); }); state.set(id, 2); };
    const hasParent = new Set([...kids.values()].flat());
    [...nodes].sort(byName).filter(n => !hasParent.has(n.id)).forEach(n => !state.has(n.id) && walk(n.id));
    [...nodes].sort(byName).forEach(n => !state.has(n.id) && walk(n.id));
    kids.forEach((_, k) => kids.set(k, [])); kept.forEach(([p, c]) => { kids.get(p).push(c); parents.get(c).push(p); });
    const depth = new Map(nodes.map(n => [n.id, 0]));
    for (let pass = 0; pass <= nodes.length; pass++) { let moved = false; kept.forEach(([p, c]) => { if (depth.get(c) < depth.get(p) + 1) { depth.set(c, depth.get(p) + 1); moved = true; } }); if (!moved) break; }
    return {parents, kids, depth};
  }

  /** Layers: one row per level of the foreign-key hierarchy (parents above children); in a row, tags stay together, then near their parents. */
  function layers(nodes, edges, o) {
    const pos = new Map(), {parents, depth} = hierarchy(nodes, edges), rows = [], rank = new Map();
    groupsOf(nodes, o).forEach(([, g], i) => g.forEach(n => rank.set(n.id, i))); // in a row, tables of one tag stay together
    nodes.forEach(n => (rows[depth.get(n.id)] ||= []).push(n));
    const xs = new Map();
    let y = 0;
    rows.forEach(row => {
      row = row || [];
      const bary = n => { const p = parents.get(n.id).map(i => xs.get(i)).filter(v => v != null); return p.length ? p.reduce((s, v) => s + v, 0) / p.length : null; };
      row.sort((a, b) => rank.get(a.id) - rank.get(b.id) || (bary(a) ?? 1e9) - (bary(b) ?? 1e9) || byName(a, b));
      const h = Math.max(0, ...row.map(n => n.h));
      // wrap very wide rows into sub-rows so the result stays on screen
      const limit = Math.max(1600, Math.sqrt(nodes.length) * 420), lines = [[]]; let cur = 0;
      row.forEach(n => { if (cur && cur + n.w > limit) { lines.push([]); cur = 0; } lines.at(-1).push(n); cur += n.w + o.gap; });
      lines.forEach(line => {
        const lw = line.reduce((s, n) => s + n.w, 0) + o.gap * (line.length - 1); let x = -lw / 2;
        line.forEach(n => { put(pos, n, x + n.w / 2, y + h / 2); xs.set(n.id, x + n.w / 2); x += n.w + o.gap; });
        y += h + o.gap * 2;
      });
    });
    return center(pos);
  }

  /** Family tree: a child sits directly below its (first) parent at exactly the minimum distance, siblings side by side. */
  function family(nodes, edges, o) {
    const pos = new Map(), {parents, depth} = hierarchy(nodes, edges), byId = new Map(nodes.map(n => [n.id, n]));
    // the tree parent is the first parent on the deepest level, so a table never sits above its parent
    const tkids = new Map(nodes.map(n => [n.id, []]));
    nodes.forEach(n => { const ps = parents.get(n.id); if (ps.length) tkids.get([...ps].sort((a, b) => depth.get(b) - depth.get(a) || byName(byId.get(a), byId.get(b)))[0]).push(n.id); });
    const rowH = []; // tallest table per level, so equal levels line up and every parent-child gap is at least minDist
    nodes.forEach(n => { const d = depth.get(n.id); rowH[d] = Math.max(rowH[d] || 0, n.h); });
    const rowY = []; let acc = 0; rowH.forEach((h, d) => { rowY[d] = acc + (h || 0) / 2; acc += (h || 0) + o.minDist; });
    const width = new Map(), order = id => [...tkids.get(id)].sort((a, b) => byName(byId.get(a), byId.get(b)));
    const measure = id => { const n = byId.get(id), ks = order(id); let w = 0; ks.forEach(k => w += measure(k) + o.gap); w = ks.length ? w - o.gap : 0; width.set(id, Math.max(n.w, w)); return width.get(id); };
    const place = (id, left) => {
      const n = byId.get(id), w = width.get(id), ks = order(id);
      let x = left + (w - ks.reduce((s, k) => s + width.get(k) + o.gap, -o.gap)) / 2; if (!ks.length) x = left;
      ks.forEach(k => { place(k, x); x += width.get(k) + o.gap; });
      put(pos, n, left + w / 2, rowY[depth.get(id)]);
    };
    const roots = nodes.filter(n => !parents.get(n.id).length).sort(byName); let x = 0;
    roots.forEach(r => { measure(r.id); place(r.id, x); x += width.get(r.id) + o.gap * 2; });
    return center(pos);
  }

  /** By tag: one compact block per tag (a table in several tags sits in the first one), blocks side by side. */
  function byTag(nodes, edges, o) {
    const pos = new Map(), blocks = groupsOf(nodes, o).map(g => g[1]);
    const wrap = Math.max(2, Math.ceil(Math.sqrt(blocks.length * 1.6))), gap = o.gap * 3, rowsOut = [];
    blocks.forEach((b, i) => (rowsOut[Math.floor(i / wrap)] ||= []).push(b));
    let y = 0;
    rowsOut.forEach(row => {
      let x = 0, H = 0;
      row.forEach(b => { const s = columnsOf(b, bestCols(b, o.gap, 1.2), o.gap, pos, x, y); x += s.w + gap; H = Math.max(H, s.h); });
      y += H + gap;
    });
    return center(gravity(pos, nodes, edges, o));
  }

  /* ---------------- 3D counterparts ---------------- */

  /** Like gravity, but a table that would touch another does not move down: it moves back to the nearest free depth slot instead.
   *  Tables only keep their x; y is the highest the parents allow. Used by the 3D versions of spread and blocks. */
  function gravity3(pos, nodes, edges, o) {
    const {parents} = hierarchy(nodes, edges), byId = new Map(nodes.map(n => [n.id, n]));
    const done = new Set(), placed = [], queue = [...nodes].sort((a, b) => (pos.get(a.id).y - a.h / 2) - (pos.get(b.id).y - b.h / 2) || byName(a, b));
    while (queue.length) {
      const i = queue.findIndex(n => parents.get(n.id).every(p => done.has(p))), n = queue.splice(i < 0 ? 0 : i, 1)[0], p = pos.get(n.id);
      const top = Math.max(p.y - n.h / 2, ...parents.get(n.id).map(q => pos.get(q).y + byId.get(q).h / 2 + o.gap));
      let slot = 0;
      for (;; slot++) {
        const hit = placed.some(m => { const q = pos.get(m.id);
          return Math.abs(q.z - slot) < .5 && Math.abs(q.x - p.x) < (m.w + n.w) / 2 + o.gap && top < q.y + m.h / 2 + o.gap && top + n.h > q.y - m.h / 2 - o.gap; });
        if (!hit) break;
      }
      p.y = top + n.h / 2; p.z = slot; placed.push(n); done.add(n.id);
    }
    return pos;
  }

  /** The X slot (left edge, width) of every tag, side by side. */
  function tagSlots(groups, gap, widthOf = n => n.w) {
    const slots = new Map(); let x = 0;
    groups.forEach(([t, g]) => { const w = Math.max(...g.map(widthOf)); slots.set(t, {x, w}); x += w + gap * 2; });
    return slots;
  }

  /** Layers 3D: X = tag, Y = foreign-key level (parents above), Z = the tables of one tag on one level, one behind the other. */
  function layers3d(nodes, edges, o) {
    const pos = new Map(), {depth} = hierarchy(nodes, edges), groups = groupsOf(nodes, o), slots = tagSlots(groups, o.gap);
    const levels = []; nodes.forEach(n => (levels[depth.get(n.id)] ||= []).push(n));
    let y = 0;
    levels.forEach(row => {
      if (!row) return; const h = Math.max(...row.map(n => n.h)), seen = new Map();
      row.sort(byName).forEach(n => { const t = primary(n, o), z = seen.get(t) || 0; seen.set(t, z + 1); const s = slots.get(t); put(pos, n, s.x + s.w / 2, y + h / 2, z); });
      y += h + o.gap * 2;
    });
    return center(pos);
  }

  /** Family tree 3D: roots side by side (grouped by tag), a child at the minimum distance below its parent, brothers and sisters fanned out along Z. */
  function family3d(nodes, edges, o) {
    const pos = new Map(), {parents, depth} = hierarchy(nodes, edges), byId = new Map(nodes.map(n => [n.id, n]));
    const tkids = new Map(nodes.map(n => [n.id, []]));
    nodes.forEach(n => { const ps = parents.get(n.id); if (ps.length) tkids.get([...ps].sort((a, b) => depth.get(b) - depth.get(a) || byName(byId.get(a), byId.get(b)))[0]).push(n.id); });
    const rowH = []; nodes.forEach(n => { const d = depth.get(n.id); rowH[d] = Math.max(rowH[d] || 0, n.h); });
    const rowY = []; let acc = 0; rowH.forEach((h, d) => { rowY[d] = acc + (h || 0) / 2; acc += (h || 0) + o.minDist; });
    const order = id => [...tkids.get(id)].sort((a, b) => byName(byId.get(a), byId.get(b))), span = new Map(), wide = new Map();
    const measure = id => { const ks = order(id); let z = 0, w = byId.get(id).w; ks.forEach(k => { measure(k); z += span.get(k); w = Math.max(w, wide.get(k)); }); span.set(id, Math.max(1, z)); wide.set(id, w); };
    const place = (id, z0, xc) => { const ks = order(id); let z = z0; ks.forEach(k => { place(k, z, xc); z += span.get(k); }); put(pos, byId.get(id), xc, rowY[depth.get(id)], z0 + (span.get(id) - 1) / 2); };
    const rank = new Map(); groupsOf(nodes, o).forEach(([, g], i) => g.forEach(n => rank.set(n.id, i)));
    const roots = nodes.filter(n => !parents.get(n.id).length).sort((a, b) => rank.get(a.id) - rank.get(b.id) || byName(a, b)); let x = 0;
    roots.forEach(r => { measure(r.id); place(r.id, 0, x + wide.get(r.id) / 2); x += wide.get(r.id) + o.gap * 2; });
    return center(pos);
  }

  /** Spread 3D: tags in strips along X as in Spread, tables keep their x and (as far as the parents allow) y; where two would touch, one goes back in depth. */
  function spread3d(nodes, edges, o) {
    const pos = new Map(); if (!nodes.length) return pos;
    let cursor = 0;
    groupsOf(nodes, o).forEach(([, g]) => {
      const seen = new Set(), P = g.map((n, i) => {
        let x = n.x, y = n.y; const k = x == null || y == null ? '' : Math.round(x) + ',' + Math.round(y);
        if (k === '' || seen.has(k)) { const a = i * 2.4, r = 40 * Math.sqrt(i + 1); x = (x ?? 0) + Math.cos(a) * r; y = (y ?? 0) + Math.sin(a) * r; }
        seen.add(Math.round(x) + ',' + Math.round(y)); return {n, x, y};
      });
      const x0 = Math.min(...P.map(p => p.x - p.n.w / 2)), x1 = Math.max(...P.map(p => p.x + p.n.w / 2)), y0 = Math.min(...P.map(p => p.y - p.n.h / 2)), y1 = Math.max(...P.map(p => p.y + p.n.h / 2));
      P.forEach(p => pos.set(p.n.id, {x: p.x - x0 + cursor, y: p.y - (y0 + y1) / 2, z: 0, w: p.n.w, h: p.n.h}));
      cursor += x1 - x0 + o.gap * 3;
    });
    return center(gravity3(pos, nodes, edges, o));
  }

  /** Blocks by tag 3D: every tag is a cube of tables (width, depth and height about equal), parents in the upper layers, cubes side by side. */
  function byTag3d(nodes, edges, o) {
    const pos = new Map(), {depth} = hierarchy(nodes, edges); let x = 0;
    groupsOf(nodes, o).forEach(([, g]) => {
      const list = [...g].sort((a, b) => depth.get(a.id) - depth.get(b.id) || byName(a, b)), side = Math.max(1, Math.ceil(Math.cbrt(list.length)));
      const cw = Math.max(...list.map(n => n.w)), ch = Math.max(...list.map(n => n.h));
      list.forEach((n, i) => { const r = i % (side * side); put(pos, n, x + (r % side) * (cw + o.gap) + cw / 2, Math.floor(i / (side * side)) * (ch + o.gap) + ch / 2, Math.floor(r / side)); });
      x += side * (cw + o.gap) + o.gap * 2;
    });
    return center(gravity3(pos, nodes, edges, o));
  }

  /** Overlap check shared by the tests and the app. Returns the pairs of ids that touch (less than `gap` apart). */
  function overlaps(nodes, pos, gap = 0) {
    const out = [], P = nodes.map(n => ({id: n.id, w: n.w, h: n.h, ...pos.get(n.id)}));
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a.z !== undefined && b.z !== undefined && Math.abs(a.z - b.z) >= ZGAP / 2) continue; // on different depth slots they cannot touch
      if ((a.w + b.w) / 2 + gap > Math.abs(a.x - b.x) + 1e-6 && (a.h + b.h) / 2 + gap > Math.abs(a.y - b.y) + 1e-6) out.push([a.id, b.id]);
    }
    return out;
  }

  const KINDS = {
    columns: {label: 'Columns', hint: 'Tables in columns, top to bottom. Each column holds one tag only, parents above children.', run: columns},
    spread: {label: 'Spread', hint: 'Each tag gets its own strip; tables inside keep their place but are pushed apart until none touch.', run: spread},
    grid: {label: 'Compact grid', hint: 'Equal cells; each tag fills its own columns, parents above children.', run: grid},
    layers: {label: 'Layers (parents above)', hint: 'One row per foreign-key level: parents on top, children below, tags kept together in a row.', run: layers},
    family: {label: 'Family tree (min. distance)', hint: 'Each child directly below its parent at the minimum distance.', run: family},
    bytag: {label: 'Blocks by tag', hint: 'One compact block per tag, side by side.', run: byTag},
    columns3d: {dim: 3, label: 'Columns', hint: 'X = tag, Y = parents above children; a tag that needs more columns puts them behind each other in depth.', run: columns3d},
    spread3d: {dim: 3, label: 'Spread', hint: 'Tags in strips; tables keep their place, and where two would touch one moves back in depth.', run: spread3d},
    grid3d: {dim: 3, label: 'Compact grid', hint: 'Equal cells, one X slot per tag, extra columns go back in depth.', run: grid3d},
    layers3d: {dim: 3, label: 'Layers', hint: 'X = tag, Y = foreign-key level, Z = the tables of one tag on one level, one behind the other.', run: layers3d},
    family3d: {dim: 3, label: 'Family tree', hint: 'Children at the minimum distance below their parent; brothers and sisters fan out in depth instead of sideways.', run: family3d},
    bytag3d: {dim: 3, label: 'Blocks by tag', hint: 'Every tag is a cube of tables, cubes side by side.', run: byTag3d},
  };

  /** Arrange `nodes` with the wizard `kind`. Returns a Map id -> {x, y}. */
  function arrange(kind, nodes, edges = [], opts = {}) {
    const k = KINDS[kind]; if (!k) throw new Error('Unknown arrangement: ' + kind);
    const o = {tagOrder: [], focusTags: [], gap: GAP, minDist: MIN_DIST, ...opts};
    return k.run(nodes.map(n => ({...n, w: n.w || 90, h: n.h || 40})), edges, o);
  }

  const api = {arrange, overlaps, KINDS, GAP, MIN_DIST, ZGAP};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Arrange = api;
})(typeof window !== 'undefined' ? window : globalThis);
