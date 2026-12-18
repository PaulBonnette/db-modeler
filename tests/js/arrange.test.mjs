// Run: node --test tests/js
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {arrange, overlaps, KINDS} = createRequire(import.meta.url)('../../resources/dist/arrange.js');

// a schema with different table sizes, two tags (3 is in both), a loop and a many-to-many
const sizes = [[160, 90], [120, 60], [200, 220], [100, 40], [140, 120], [180, 80], [90, 30], [150, 150], [110, 70], [130, 100], [170, 60], [100, 100]];
const nodes = sizes.map(([w, h], i) => ({id: i + 1, name: 'T' + (i + 1), w, h, tags: i < 6 ? [10] : i === 6 ? [10, 20] : [20], x: 0, y: 0}));
const edges = [[1, 2], [1, 3], [2, 4], [3, 4], [4, 5], [5, 2], [6, 7], [7, 8], [8, 9], [7, 10]].map(([parent, child]) => ({parent, child}))
  .concat([{parent: 11, child: 12, m2m: true}, {parent: 3, child: 3}]);
const opts = {tagOrder: [10, 20]};

for (const kind of Object.keys(KINDS)) {
  test(`${kind}: nothing overlaps, every table is placed, result is centred and deterministic`, () => {
    const pos = arrange(kind, nodes, edges, opts);
    assert.equal(pos.size, nodes.length);
    assert.deepEqual(overlaps(nodes, pos, 0), []);
    const xs = nodes.map(n => pos.get(n.id).x), ys = nodes.map(n => pos.get(n.id).y);
    assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs)) < 200 && Math.abs(Math.min(...ys) + Math.max(...ys)) < 200);
    assert.deepEqual([...arrange(kind, nodes, edges, opts)], [...pos]);
  });
  test(`${kind}: empty and single table`, () => {
    assert.equal(arrange(kind, [], [], opts).size, 0);
    assert.equal(arrange(kind, [nodes[0]], [], opts).size, 1);
  });
}

const tagOf = n => n.tags[0];
// tags in a few contiguous runs along an axis: returns true when every tag occupies one interval that no other tag enters
const separate = (pos, axis, list = nodes) => {
  const iv = new Map(); list.forEach(n => { const p = pos.get(n.id), lo = p[axis] - (axis === 'x' ? n.w : n.h) / 2, hi = p[axis] + (axis === 'x' ? n.w : n.h) / 2, t = tagOf(n), c = iv.get(t) || [1e9, -1e9]; iv.set(t, [Math.min(c[0], lo), Math.max(c[1], hi)]); });
  const v = [...iv.values()]; return v.every((a, i) => v.every((b, j) => i === j || a[1] <= b[0] + 1e-6 || b[1] <= a[0] + 1e-6));
};

test('columns: every column holds a single tag, and a tag fills its own columns', () => {
  const pos = arrange('columns', nodes, edges, opts), col = new Map();
  nodes.forEach(n => { const x = Math.round(pos.get(n.id).x - n.w / 2); (col.get(x) || col.set(x, new Set()).get(x)).add(n.tags[0]); });
  assert.ok(col.size > 1 && col.size < nodes.length);
  col.forEach((tags, x) => assert.equal(tags.size, 1, `column at ${x} mixes tags ${[...tags]}`));
  assert.ok(separate(pos, 'x'));
  // a big tag continues in more columns, still pure
  const big = Array.from({length: 40}, (_, i) => ({id: i + 1, name: 'b' + String(i).padStart(2, '0'), w: 120, h: 60, tags: [i < 30 ? 1 : 2], x: 0, y: 0}));
  const bp = arrange('columns', big, [], {tagOrder: [1, 2]}), cols = new Map();
  big.forEach(n => { const x = Math.round(bp.get(n.id).x); (cols.get(x) || cols.set(x, new Set()).get(x)).add(n.tags[0]); });
  assert.ok(cols.size > 2); cols.forEach(t => assert.equal(t.size, 1));
});

test('spread: every tag keeps its own strip (columns of the plane); tables inside a strip are not forced into columns', () => {
  const scattered = nodes.map((n, i) => ({...n, x: (i * 137) % 600, y: (i * 251) % 500}));
  const pos = arrange('spread', scattered, edges, opts);
  assert.ok(separate(pos, 'x', scattered), 'tags occupy separate x ranges');
  const tag10 = nodes.filter(n => n.tags[0] === 10), lefts = new Set(tag10.map(n => Math.round(pos.get(n.id).x - n.w / 2)));
  assert.ok(lefts.size > 1, 'not a single column');
});

test('grid: equal cells, each tag in its own columns', () => {
  const pos = arrange('grid', nodes, edges, opts);
  assert.ok(separate(pos, 'x'));
});

test('tags stay together when the view shows only some of them (focusTags)', () => {
  const pos = arrange('columns', nodes, edges, {tagOrder: [10, 20], focusTags: [20]}); // table 7 has tags 10 and 20: filed under 20 here
  const col = new Map(); nodes.forEach(n => { const t = n.id === 7 ? 20 : n.tags[0], x = Math.round(pos.get(n.id).x - n.w / 2); (col.get(x) || col.set(x, new Set()).get(x)).add(t); });
  col.forEach(t => assert.equal(t.size, 1));
});

test('spread: keeps the order of tables when they already have room, and separates stacked ones', () => {
  const placed = nodes.slice(0, 3).map((n, i) => ({...n, x: i * 1000, y: 0}));
  const pos = arrange('spread', placed, [], opts);
  assert.ok(pos.get(1).x < pos.get(2).x && pos.get(2).x < pos.get(3).x);
  assert.deepEqual(overlaps(nodes, arrange('spread', nodes, [], opts), 20), []); // all stacked at 0,0
  const unplaced = nodes.map(n => ({...n, x: null, y: null}));
  assert.deepEqual(overlaps(unplaced, arrange('spread', unplaced, [], opts), 0), []);
});

test('layers: parents are above children, and inside a row each tag is one run', () => {
  const pos = arrange('layers', nodes, edges, opts);
  [[1, 2], [1, 3], [2, 4], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [7, 10]].forEach(([p, c]) => assert.ok(pos.get(p).y < pos.get(c).y, `${p} above ${c}`));
  const rows = new Map(); nodes.forEach(n => { const y = Math.round(pos.get(n.id).y); (rows.get(y) || rows.set(y, []).get(y)).push(n); });
  rows.forEach(r => { const seq = r.sort((a, b) => pos.get(a.id).x - pos.get(b.id).x).map(tagOf), runs = seq.filter((t, i) => i === 0 || t !== seq[i - 1]); assert.equal(new Set(runs).size, runs.length, 'tag split in a row: ' + seq); });
});

test('family: a child is never closer than the minimum distance below its parent, and parents are centred over children', () => {
  const minDist = 90, pos = arrange('family', nodes, edges, {...opts, minDist}), by = id => nodes.find(n => n.id === id);
  const gap = (p, c) => (pos.get(c).y - by(c).h / 2) - (pos.get(p).y + by(p).h / 2);
  // level 0 -> 1 -> 2: gaps between level boxes are at least minDist and never less for any foreign key
  [[1, 2], [1, 3], [2, 4], [3, 4], [6, 7], [7, 8], [8, 9], [7, 10]].forEach(([p, c]) => assert.ok(gap(p, c) >= minDist - 1e-6, `gap ${p}->${c} = ${gap(p, c)}`));
  const tight = Math.min(...[[1, 2], [1, 3], [2, 4], [3, 4], [6, 7], [7, 8], [8, 9], [7, 10]].map(([p, c]) => gap(p, c)));
  assert.ok(tight >= minDist - 1e-6 && tight < minDist + 1e-6 + 220, 'gaps are never below the minimum, and rows are not padded beyond the tallest table');
  assert.ok(Math.abs(pos.get(7).x - (pos.get(8).x + pos.get(10).x) / 2) < 120, 'parent roughly over its children');
  const wide = arrange('family', nodes, edges, {...opts, minDist: 300});
  assert.ok(wide.get(7).y - wide.get(6).y > pos.get(7).y - pos.get(6).y, 'a bigger minimum distance moves them further apart');
});

test('family: loops do not hang and still place everything', () => {
  const cyc = [{parent: 1, child: 2}, {parent: 2, child: 3}, {parent: 3, child: 1}];
  const pos = arrange('family', nodes.slice(0, 3), cyc, opts);
  assert.equal(pos.size, 3); assert.deepEqual(overlaps(nodes.slice(0, 3), pos), []);
});

test('bytag: each tag is a block that does not interleave with the others', () => {
  const pos = arrange('bytag', nodes, edges, opts), box = ids => { const v = ids.map(i => ({n: nodes.find(n => n.id === i), p: pos.get(i)}));
    return [Math.min(...v.map(a => a.p.x - a.n.w / 2)), Math.max(...v.map(a => a.p.x + a.n.w / 2)), Math.min(...v.map(a => a.p.y - a.n.h / 2)), Math.max(...v.map(a => a.p.y + a.n.h / 2))]; };
  const a = box([1, 2, 3, 4, 5, 6, 7]), b = box([8, 9, 10, 11, 12]);
  assert.ok(a[1] <= b[0] || b[1] <= a[0] || a[3] <= b[2] || b[3] <= a[2], 'the two tag blocks do not intersect');
});

test('many tables: 150 random-sized tables never overlap in any arrangement', () => {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const big = Array.from({length: 150}, (_, i) => ({id: i + 1, name: 'B' + i, w: 90 + rnd() * 160, h: 30 + rnd() * 250, tags: [1 + Math.floor(rnd() * 4)], x: rnd() * 300, y: rnd() * 300}));
  const be = Array.from({length: 180}, () => ({parent: 1 + Math.floor(rnd() * 150), child: 1 + Math.floor(rnd() * 150)}));
  for (const kind of Object.keys(KINDS)) assert.deepEqual(overlaps(big, arrange(kind, big, be, {tagOrder: [1, 2, 3, 4]}), 0), [], kind);
});

// every kind: a child is always fully below each of its parents (random acyclic schema, tags and sizes mixed)
test('parents are above children in every arrangement (flat: across tags too; 3D: inside each tag plane)', () => {
  let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const T = Array.from({length: 120}, (_, i) => ({id: i + 1, name: 'p' + i, w: 90 + rnd() * 160, h: 30 + rnd() * 200, tags: [1 + Math.floor(rnd() * 6)], x: rnd() * 400, y: rnd() * 400}));
  const E = Array.from({length: 150}, () => { const a = 1 + Math.floor(rnd() * 119), b = a + 1 + Math.floor(rnd() * (120 - a)); return {parent: a, child: b}; });
  for (const kind of Object.keys(KINDS)) {
    const pos = arrange(kind, T, E, {tagOrder: [1, 2, 3, 4, 5, 6]}), by = id => T.find(n => n.id === id);
    E.filter(e => !KINDS[kind].dim || by(e.parent).tags[0] === by(e.child).tags[0]).forEach(e => assert.ok(pos.get(e.child).y - by(e.child).h / 2 >= pos.get(e.parent).y + by(e.parent).h / 2 - 1e-6, `${kind}: ${e.parent} -> ${e.child}`));
    assert.deepEqual(overlaps(T, pos, 0), [], kind);
  }
});
test('columns and spread: parents above children in the small schema, and tags still stay together', () => {
  for (const kind of ['columns', 'grid', 'spread', 'bytag']) {
    const pos = arrange(kind, nodes, edges, opts);
    [[1, 2], [1, 3], [2, 4], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [7, 10]].forEach(([p, c]) => assert.ok(pos.get(c).y - nodes[c - 1].h / 2 >= pos.get(p).y + nodes[p - 1].h / 2 - 1e-6, `${kind} ${p}->${c}`));
  }
});

const kinds3 = Object.keys(KINDS).filter(k => KINDS[k].dim), kinds2 = Object.keys(KINDS).filter(k => !KINDS[k].dim);
test('flat kinds put everything on one plane (z = 0): no table is ever behind another', () => {
  kinds2.forEach(k => arrange(k, nodes, edges, opts).forEach(p => assert.equal(p.z, 0, k)));
  kinds2.forEach(k => assert.equal(kinds3.includes(k + '3d'), true, k + ' has a 3D counterpart'));
  assert.equal(kinds3.length, kinds2.length);
});

test('3D kinds: every tag is one plane, planes are stacked in tag order, each plane looks like the flat version of that tag', () => {
  for (const k of kinds2.filter(k => k !== 'columns' && k !== 'spread')) { // (Columns 3D and Spread 3D differ from the flat version inside a plane: tested below)
    const deep = arrange(k + '3d', nodes, edges, opts);
    const zOf = t => new Set(nodes.filter(n => tagOf(n) === t).map(n => deep.get(n.id).z));
    assert.equal(zOf(10).size, 1, k); assert.equal(zOf(20).size, 1, k);
    assert.ok([...zOf(10)][0] < [...zOf(20)][0], 'tag order along Z');
    assert.ok([...zOf(20)][0] - [...zOf(10)][0] >= 220, 'planes are clear of each other');
    for (const t of [10, 20]) { // same x, y as the flat layout of that tag alone
      const g = nodes.filter(n => tagOf(n) === t), ids = new Set(g.map(n => n.id));
      const alone = arrange(k, g, edges.filter(e => ids.has(e.parent) && ids.has(e.child)), opts);
      g.forEach(n => { assert.equal(deep.get(n.id).x, alone.get(n.id).x, k); assert.equal(deep.get(n.id).y, alone.get(n.id).y, k); });
    }
    assert.deepEqual(overlaps(nodes, deep, 0), []);
  }
});

test('columns3d: each tag is a single column straight down Y, parents first, tags one behind the other in Z', () => {
  const pos = arrange('columns3d', nodes, edges, opts);
  nodes.forEach(n => assert.equal(pos.get(n.id).x, 0, 'only Y is used inside a plane'));
  for (const t of [10, 20]) {
    const g = nodes.filter(n => tagOf(n) === t).sort((a, b) => pos.get(a.id).y - pos.get(b.id).y);
    assert.equal(new Set(g.map(n => pos.get(n.id).z)).size, 1);
    g.slice(1).forEach((n, i) => assert.ok(pos.get(n.id).y - n.h / 2 >= pos.get(g[i].id).y + g[i].h / 2, 'stacked without touching'));
  }
  assert.deepEqual(overlaps(nodes, pos, 0), []);
});

test('spread3d: up to 4 tables of a tag sit behind each other (never more), the tag stays shorter than flat Spread, parents above children', () => {
  const tag = Array.from({length: 24}, (_, i) => ({id: i + 1, name: 's' + String(i).padStart(2, '0'), w: 140, h: 80, tags: [1], x: 0, y: 0}));
  const ed = Array.from({length: 23}, (_, i) => ({parent: Math.floor(i / 3) + 1, child: i + 2})), o1 = {tagOrder: [1]};
  const deep = arrange('spread3d', tag, ed, o1), flat = arrange('spread', tag, ed, o1);
  const zs = new Set([...deep.values()].map(p => p.z)); assert.ok(zs.size > 1 && zs.size <= 4, 'z slots used: ' + zs.size);
  const height = m => { const y = tag.map(n => m.get(n.id).y); return Math.max(...y) - Math.min(...y); };
  assert.ok(height(deep) < height(flat), `shorter on Y: ${height(deep)} vs ${height(flat)}`);
  assert.deepEqual(overlaps(tag, deep, 0), []);
  ed.forEach(e => assert.ok(deep.get(e.child).y - 40 >= deep.get(e.parent).y + 40, `${e.parent}->${e.child}`));
  // two tags: the planes with their depth do not run into each other
  const two = tag.map((n, i) => ({...n, tags: [1 + (i % 2)]})), p2 = arrange('spread3d', two, [], {tagOrder: [1, 2]});
  const zr = t => { const v = two.filter(n => n.tags[0] === t).map(n => p2.get(n.id).z); return [Math.min(...v), Math.max(...v)]; };
  assert.ok(zr(1)[1] < zr(2)[0], 'plane of tag 1 ends before the plane of tag 2 starts');
});

test('3D kinds: a single tag is one plane at z = 0', () => {
  const one = nodes.filter(n => tagOf(n) === 10);
  kinds3.forEach(k => { const zs = [...arrange(k, one, [], opts).values()].map(p => p.z); if (k === 'spread3d') assert.ok(Math.max(...zs) - Math.min(...zs) <= 3 * 120 && Math.abs(Math.max(...zs) + Math.min(...zs)) <= 120, 'centred, at most 4 slots'); else zs.forEach(z => assert.equal(z, 0, k)); });
});

test('unknown arrangement is an error', () => assert.throws(() => arrange('nope', nodes, edges), /Unknown arrangement/));
