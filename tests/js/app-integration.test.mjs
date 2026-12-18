// Loads the real app.js with a stubbed browser and drives the real modeler().arrange() / undoArrange() on the real Graph.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const Arrange = createRequire(import.meta.url)('../../resources/dist/arrange.js');
const src = fs.readFileSync(new URL('../../resources/dist/app.js', import.meta.url), 'utf8');

function boot() {
  const noop = () => {}, H = {cv: {}, win: {}};
  const ctx = new Proxy({}, {get: (t, k) => k === 'measureText' ? s => ({width: String(s).length * 7}) : noop, set: () => true});
  const el = {getContext: () => ctx, getBoundingClientRect: () => ({width: 1200, height: 700, left: 0, top: 0}), addEventListener: (n, f) => H.cv[n] = f, style: {}};
  const win = {addEventListener: (n, f) => H.win[n] = f, devicePixelRatio: 1, DBM: {base: '', home: ''}, Arrange, requestAnimationFrame: f => f(), cancelAnimationFrame: noop,
    localStorage: {getItem: () => null, setItem: noop}, navigator: {}, ResizeObserver: class { observe() {} }, document: {addEventListener: noop, createElement: () => el}};
  win.window = win; const sb = vm.createContext(win);
  vm.runInContext(src, sb);
  sb.el = el;
  return {run: code => vm.runInContext(code, sb), sb, H};
}

test('arrange in the real app: all tags, then one tag; no overlap, centred, face-on, one step undo', () => {
  const {run, sb} = boot();
  run(`
    var tags = [{id: 1, color: '#f00'}, {id: 2, color: '#0f0'}, {id: 3, color: '#00f'}];
    var nodes = Array.from({length: 30}, (_, i) => ({id: i + 1, name: 'table_' + i, tags: [1 + (i % 3)], cols: Array.from({length: i % 6}, (_, c) => ({name: 'col' + c, key: ''})), x: 0, y: 0}));
    G = new Graph(el, el, {});
    G.setData(nodes, [{a: 1, b: 4, parent: 1, child: 4, m2m: false}, {a: 4, b: 7, parent: 4, child: 7, m2m: false}], tags);
    var m = modeler(); var saved = [];
    Object.assign(m, {s: {tags, access: 'edit'}, flash() {}, gtags: [], persistPos: n => saved.push(n.map(x => ({id: x.id, x: x.x, y: x.y}))),
      redraw() { G.setView('3d', m.gtags, null); if (G.fitted) G.fit(); }});
    m.redraw();
  `);
  const overlapsIn = () => run(`(() => { const vis = G.nodes.filter(n => G.isVis(n)); return Arrange.overlaps(vis, new Map(vis.map(n => [n.id, n.z == null ? {x: n.x, y: n.y} : {x: n.x, y: n.y, z: n.z}])), 0).length; })()`);
  assert.ok(overlapsIn() > 0, 'starts stacked');
  for (const kind of Object.keys(Arrange.KINDS)) {
    run(`m.arrange('${kind}')`);
    assert.equal(overlapsIn(), 0, kind + ' (all tags)');
    if (Arrange.KINDS[kind].dim) { // 3D: every table once, every tag its own plane, seen at an angle so the planes show
      assert.equal(run('G.volume'), true, kind); assert.equal(run('G.layers.length'), 3); assert.equal(run('G.inst.length'), 30);
      assert.equal(run('G.cam.yaw'), run('VOLYAW')); assert.equal(run('new Set(G.nodes.map(n => n.z)).size'), 3, 'one z per tag');
      assert.equal(run('G.layerZ(1) < G.layerZ(2) && G.layerZ(2) < G.layerZ(3)'), true);
    } else { // flat: one plane, face-on, nothing behind anything
      assert.equal(run('G.volume'), true, kind); assert.equal(run('G.layers.length'), 0); assert.equal(run('G.cam.yaw'), 0, 'face-on');
      assert.ok(run('G.nodes.every(n => n.z === 0)'));
    }
    assert.ok(run('m.arrUndo') !== null);
  }
  // one tag: the plane must be face-on, not on edge, and fitted
  run(`m.gtags = [2]; m.redraw(); m.arrange('columns');`);
  assert.equal(run('G.layers.length'), 0);
  assert.equal(run('G.cam.yaw'), 0, 'a single-tag plane faces the viewer');
  assert.equal(run('G.nodes.filter(n => G.isVis(n)).length'), 10);
  assert.equal(overlapsIn(), 0);
  // tables of tag 2 are all on screen, inside the canvas
  const onScreen = run(`G.refresh(), G.inst.every(i => i.p.x - i.n.w * i.p.s / 2 >= 0 && i.p.x + i.n.w * i.p.s / 2 <= G.W && i.p.y - i.n.h * i.p.s / 2 >= 0 && i.p.y + i.n.h * i.p.s / 2 <= G.H)`);
  assert.ok(onScreen, 'every table is visible after arranging');
  // undo restores the positions before the last arrangement
  const before = run(`JSON.stringify(m.arrUndo)`); run('m.undoArrange()');
  assert.equal(run('m.arrUndo'), null);
  assert.equal(JSON.stringify(run('G.nodes.filter(n => G.isVis(n)).map(n => ({id: n.id, x: n.x, y: n.y, z: n.z ?? null}))')), JSON.stringify(JSON.parse(before)));
  // read only profiles cannot arrange
  run(`m.s.access = 'read_only'; var snap = JSON.stringify(G.nodes.map(n => [n.x, n.y])); m.arrange('grid');`);
  assert.equal(run(`JSON.stringify(G.nodes.map(n => [n.x, n.y])) === snap`), true);
  void sb;
});

test('the 3D view rotates by dragging (right button, Ctrl, Alt) and by the rotate buttons, in plane and in 3D-arranged views', () => {
  const {run, H} = boot();
  run(`
    var tags = [{id: 1, color: '#f00'}, {id: 2, color: '#0f0'}];
    var nodes = Array.from({length: 12}, (_, i) => ({id: i + 1, name: 't' + i, tags: [1 + i % 2], cols: [], x: i * 200, y: 0, z: null}));
    G = new Graph(el, el, {select() {}, moved() {}}); G.setData(nodes, [], tags); G.setView('3d', [], null); G.fit(); G.draw();`);
  const yaw = () => run('G.cam.yaw'), drag = (m, dx) => { H.cv.mousedown({clientX: 500, clientY: 300, button: 0, ...m}); H.win.mousemove({clientX: 500 + dx, clientY: 300}); H.win.mouseup({}); };
  for (const volume of [false, true]) {
    if (volume) run('G.nodes.forEach((n, i) => n.z = (i % 3) * 220); G.dirty = true; G.fit(); G.draw();');
    for (const m of [{ctrlKey: true}, {altKey: true}, {button: 2}]) { const y = yaw(); drag(m, 100); assert.ok(yaw() > y + .5, `${volume} ${JSON.stringify(m)}`); }
    const y = yaw(); run('G.rotate(.2)'); assert.ok(Math.abs(yaw() - y - .2) < 1e-9); run('G.rotate(-.2)'); assert.ok(Math.abs(yaw() - y) < 1e-9);
  }
});

test('< and > move the selected tag along Z in steps of 50, only with a tag selected and a 3D arrangement', () => {
  const {run} = boot();
  run(`
    var tags = [{id: 1, color: '#f00'}, {id: 2, color: '#0f0'}];
    var nodes = Array.from({length: 8}, (_, i) => ({id: i + 1, name: 't' + i, tags: [1 + i % 2], cols: [], x: i * 200, y: 0, z: null}));
    var moved = [], status = [];
    G = new Graph(el, el, {select() {}, moved() {}, movedMany: n => moved.push(n.length), status: t => status.push(t)}); G.setData(nodes, [], tags); G.setView('3d', [], null); G.fit(); G.draw();
    var m = modeler(); Object.assign(m, {graphOpen: true});
    var key = (k, ctrl) => m.zKey({key: k, ctrlKey: !!ctrl, preventDefault() {}, target: {tagName: 'DIV'}});`);
  run(`G.curTag = 1; key('>')`); assert.match(run('status.at(-1)'), /3D layout/, 'classic tag layers: asked to arrange first');
  run(`G.nodes.forEach(n => n.z = n.tags[0] === 1 ? -200 : 200); G.dirty = true; G.fit(); G.draw(); G.curTag = null; key('>')`);
  assert.match(run('status.at(-1)'), /Select a tag/); assert.equal(run('G.nodes.every(n => Math.abs(n.z) === 200)'), true);
  run(`G.curTag = 1; key('>'); key('>'); key('<')`);
  assert.equal(run(`G.nodes.filter(n => n.tags[0] === 1).every(n => n.z === -150)`), true, 'tag 1 moved +50 net');
  assert.equal(run(`G.nodes.filter(n => n.tags[0] === 2).every(n => n.z === 200)`), true, 'other tag untouched');
  assert.equal(run('moved.length'), 3, 'each press saves the moved tables'); assert.equal(run('moved[0]'), 4);
  const y0 = run('G.nodes.filter(n => n.tags[0] === 1).map(n => n.y)');
  run(`key('<', true); key('<', true); key('>', true); key('>', true); key('>', true)`); // Ctrl: up, up, down, down, down = 50 down
  assert.deepEqual(run('G.nodes.filter(n => n.tags[0] === 1).map(n => n.y)'), y0.map(y => y + 50), 'Ctrl + < > moves the tag up and down');
  assert.equal(run(`G.nodes.filter(n => n.tags[0] === 1).every(n => n.z === -150)`), true, 'depth unchanged by Y moves');
  assert.equal(run(`G.nodes.filter(n => n.tags[0] === 2).map(n => n.y).join() === ${JSON.stringify(run('G.nodes.filter(n => n.tags[0] === 2).map(n => n.y)').join())}`), true);
  assert.equal(run('moved.length'), 8);
  run(`key('x'); m.graphOpen = false; key('>')`); assert.equal(run('moved.length'), 8, 'other keys, or a closed graph, do nothing');
});
