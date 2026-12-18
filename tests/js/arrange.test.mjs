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

test('columns: tables are aligned in columns and tags stay together', () => {
  const pos = arrange('columns', nodes, edges, opts), col = new Map();
  nodes.forEach(n => { const x = Math.round(pos.get(n.id).x - n.w / 2); (col.get(x) || col.set(x, []).get(x)).push(n.id); });
  assert.ok(col.size > 1 && col.size < nodes.length); // several tables share a left edge
  const order = [...nodes].sort((a, b) => pos.get(a.id).x - pos.get(b.id).x || pos.get(a.id).y - pos.get(b.id).y).map(n => n.tags[0]);
  assert.deepEqual(order, [...order].sort((a, b) => a - b)); // tag 10 first, then 20
});

test('spread: keeps the order of tables when they already have room, and separates stacked ones', () => {
  const placed = nodes.slice(0, 3).map((n, i) => ({...n, x: i * 1000, y: 0}));
  const pos = arrange('spread', placed, [], opts);
  assert.ok(pos.get(1).x < pos.get(2).x && pos.get(2).x < pos.get(3).x);
  assert.deepEqual(overlaps(nodes, arrange('spread', nodes, [], opts), 20), []); // all stacked at 0,0
  const unplaced = nodes.map(n => ({...n, x: null, y: null}));
  assert.deepEqual(overlaps(unplaced, arrange('spread', unplaced, [], opts), 0), []);
});

test('layers: parents are above children', () => {
  const pos = arrange('layers', nodes, edges, opts);
  [[1, 2], [1, 3], [2, 4], [3, 4], [4, 5], [6, 7], [7, 8], [8, 9], [7, 10]].forEach(([p, c]) => assert.ok(pos.get(p).y < pos.get(c).y, `${p} above ${c}`));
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

test('unknown arrangement is an error', () => assert.throws(() => arrange('nope', nodes, edges), /Unknown arrangement/));
