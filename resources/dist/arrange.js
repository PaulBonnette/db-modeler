/* DB Modeler arrangement wizards. Pure functions (no DOM), so they can be tested with `node --test tests/js`.
 * Every arrangement takes the tables of the current view and returns new centre positions that never overlap.
 * Flat kinds put every table on one plane (z = 0): nothing is ever behind anything else. Their 3D counterparts (ids end in "3d") give every tag its own
 * plane along Z, each laid out like the flat version, so a tag reads as one flat drawing.
 *   nodes: [{id, x, y, w, h, tags: [tagId]}]   (x, y: centre, may be null)
 *   edges: [{parent, child, m2m}]               (foreign keys; parent is the referenced table)
 *   opts:  {tagOrder: [tagId], focusTags: [tagId] (tags shown in this view), gap, minDist}
 * Result: Map id -> {x, y, z}, centred on 0,0 (and on z = 0). */
(function (root) {
  const GAP = 40, MIN_DIST = 70, ZGAP = 220, PLANE_GAP = 400, MAX_DEPTH = 4, SLOT_GAP = 120; // ZGAP: tables closer than this in Z can touch; PLANE_GAP: distance between two tag planes in 3D; a tag may put up to MAX_DEPTH tables behind each other (3D Spread), SLOT_GAP apart

  const byName = (a, b) => String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)) || (a.id > b.id ? 1 : -1);
  const center = pos => {
    if (!pos.size) return pos;
    let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18;
    pos.forEach(p => { x0 = Math.min(x0, p.x - p.w / 2); x1 = Math.max(x1, p.x + p.w / 2); y0 = Math.min(y0, p.y - p.h / 2); y1 = Math.max(y1, p.y + p.h / 2); });
    const dx = (x0 + x1) / 2, dy = (y0 + y1) / 2, out = new Map();
    pos.forEach((p, id) => out.set(id, {x: Math.round(p.x - dx), y: Math.round(p.y - dy)}));
    return out;
  };
  const put = (pos, n, x, y) => pos.set(n.id, {x, y, w: n.w, h: n.h});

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
  function bands(nodes, edges, o, uniform) {
    const pos = new Map(); if (!nodes.length) return pos;
    const {parents, depth} = hierarchy(nodes, edges), gap = o.gap, groups = groupsOf(nodes, o), byId = new Map(nodes.map(n => [n.id, n]));
    const cw = Math.max(...nodes.map(n => n.w)), ch = Math.max(...nodes.map(n => n.h)), W = n => uniform ? cw : n.w, H = n => uniform ? ch : n.h;
    const T = Math.max(ch, Math.sqrt(nodes.reduce((s, n) => s + (W(n) + gap) * (H(n) + gap), 0) / 1.6)); // column height that makes the whole a 16:10 screen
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
      cs.forEach(c => {
        const w = Math.max(...c.items.map(i => W(i.n)));
        c.items.forEach(({n, top}) => put(pos, n, x + (uniform ? w / 2 : n.w / 2), top + H(n) / 2));
        x += w + gap;
      });
      x += gap * 2; // a wider gutter between tags
    });
    return center(pos);
  }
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

  /** One column straight down Y, parents first (used by Columns 3D: the tag's plane is a single column). */
  function oneColumn(nodes, edges, o) {
    const pos = new Map(), {depth} = hierarchy(nodes, edges); let y = 0;
    [...nodes].sort((a, b) => depth.get(a.id) - depth.get(b.id) || byName(a, b)).forEach(n => { put(pos, n, 0, y + n.h / 2); y += n.h + o.gap; });
    return center(pos);
  }

  /** Spread in depth: like Spread, but a table that would touch another does not go lower: it goes one slot back (up to MAX_DEPTH slots, SLOT_GAP apart),
   *  so a tag stays short on Y. Every table is below its parents. Returns x, y and z (the slot, in z units from the front slot). */
  function spreadDeep(nodes, edges, o) {
    const pos = new Map(); if (!nodes.length) return pos;
    const seen = new Set(), P = [...nodes].sort(byName).map((n, i) => {
      let x = n.x, y = n.y; const k = x == null || y == null ? '' : Math.round(x) + ',' + Math.round(y);
      if (k === '' || seen.has(k)) { const a = i * 2.4, r = 40 * Math.sqrt(i + 1); x = (x ?? 0) + Math.cos(a) * r; y = (y ?? 0) + Math.sin(a) * r; }
      seen.add(Math.round(x) + ',' + Math.round(y)); return {n, x, y};
    });
    const seed = new Map(P.map(p => [p.n.id, p])), {parents} = hierarchy(nodes, edges), byId = new Map(nodes.map(n => [n.id, n]));
    const done = new Set(), placed = [], queue = P.map(p => p.n).sort((a, b) => (seed.get(a.id).y - a.h / 2) - (seed.get(b.id).y - b.h / 2) || byName(a, b));
    while (queue.length) {
      const i = queue.findIndex(n => parents.get(n.id).every(p => done.has(p))), n = queue.splice(i < 0 ? 0 : i, 1)[0], x = seed.get(n.id).x;
      let top = Math.max(seed.get(n.id).y - n.h / 2, ...parents.get(n.id).map(q => pos.get(q).y + byId.get(q).h / 2 + o.gap)), slot = -1;
      while (slot < 0) {
        let next = 1e18;
        for (let s = 0; s < MAX_DEPTH && slot < 0; s++) {
          const blockers = placed.filter(m => { const q = pos.get(m.id); return q.slot === s && Math.abs(q.x - x) < (m.w + n.w) / 2 + o.gap && top < q.y + m.h / 2 + o.gap && top + n.h > q.y - m.h / 2 - o.gap; });
          if (!blockers.length) slot = s; else next = Math.min(next, Math.max(...blockers.map(m => pos.get(m.id).y + m.h / 2 + o.gap)));
        }
        if (slot < 0) top = next; // all slots busy here: go lower
      }
      pos.set(n.id, {x, y: top + n.h / 2, slot, w: n.w, h: n.h}); placed.push(n); done.add(n.id);
    }
    const flat = center(pos); flat.forEach((p, id) => p.z = pos.get(id).slot * SLOT_GAP);
    return flat;
  }

  /** A 3D layout: every tag is its own plane, stacked along Z (in tag order), and inside a plane the tag's tables are laid out like the flat version
   *  does (only the tag's own tables and foreign keys count). A flat layout that also returns z (tables behind each other inside the plane) takes that much room. */
  function planes(flat) {
    return (nodes, edges, o) => {
      const pos = new Map(), groups = groupsOf(nodes, o); let start = 0; const all = [];
      groups.forEach(([, g]) => {
        const ids = new Set(g.map(n => n.id)), lay = flat(g, edges.filter(e => ids.has(e.parent) && ids.has(e.child)), o), zs = [...lay.values()].map(p => p.z || 0), span = Math.max(0, ...zs);
        lay.forEach((p, id) => all.push([id, {...p, z: start + (p.z || 0)}])); start += span + PLANE_GAP;
      });
      const mid = (start - PLANE_GAP) / 2; all.forEach(([id, p]) => pos.set(id, {...p, z: Math.round(p.z - mid)}));
      return pos;
    };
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
    columns3d: {dim: 3, label: 'Columns', hint: 'Each tag is one column, straight down Y (parents first), one behind the other in depth.', run: planes(oneColumn)},
    spread3d: {dim: 3, label: 'Spread', hint: 'Each tag in its own plane; tables keep their place, and up to 4 can sit behind each other instead of making the tag tall. Parents above children.', run: planes(spreadDeep)},
    grid3d: {dim: 3, label: 'Compact grid', hint: 'Each tag in its own plane, laid out as a compact grid.', run: planes(grid)},
    layers3d: {dim: 3, label: 'Layers', hint: 'Each tag in its own plane; inside a plane one row per foreign-key level, parents above.', run: planes(layers)},
    family3d: {dim: 3, label: 'Family tree', hint: 'Each tag in its own plane, drawn as a family tree at the minimum distance.', run: planes(family)},
    bytag3d: {dim: 3, label: 'Blocks by tag', hint: 'Each tag in its own plane, as one compact block.', run: planes(byTag)},
  };

  /** Arrange `nodes` with the wizard `kind`. Returns a Map id -> {x, y}. */
  function arrange(kind, nodes, edges = [], opts = {}) {
    const k = KINDS[kind]; if (!k) throw new Error('Unknown arrangement: ' + kind);
    const o = {tagOrder: [], focusTags: [], gap: GAP, minDist: MIN_DIST, ...opts};
    const out = k.run(nodes.map(n => ({...n, w: n.w || 90, h: n.h || 40})), edges, o);
    if (!k.dim) out.forEach((p, id) => out.set(id, {...p, z: 0})); // flat: everything on one plane
    return out;
  }

  const api = {arrange, overlaps, KINDS, GAP, MIN_DIST, ZGAP};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Arrange = api;
})(typeof window !== 'undefined' ? window : globalThis);
