/* AI DB Modeler front end. Alpine app + a small canvas graph (2D, and 3D with tags as layers). No build step. */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- 3D/2D control schemes ----------
 * To add a way of navigating the graph, add one entry here. It shows up in the "Controls" dropdown on its own.
 *   label : text in the dropdown
 *   hint  : (mode) => help text shown next to the dropdown
 *   start : (graph) => stopFn. Register a per-frame function with graph.tick(fn(dt) => bool) and call graph.nav(dt, v)
 *           from it; graph.cb.action('reset'|'prev'|'next'|'toggle') triggers app actions, graph.cb.status(text) shows a status line.
 * The mouse scheme is built into Graph (drag / wheel); in 3D the other schemes switch the mouse camera off.
 */
const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
const CONTROL_SCHEMES = {
  mouse: {
    label: 'Mouse',
    hint: m => m === '3d' ? 'Drag to rotate · wheel to zoom · right-drag or Shift-drag to pan' : 'Drag a table to move it · drag background to pan · wheel to zoom',
    start: () => () => {},
  },
  keyboard: {
    label: 'Keyboard',
    hint: () => '← → orbit · ↑ ↓ tilt (↑ = lower, toward a side view) · Q / E zoom out / in · W A S D move · L side view · R reset · [ ] scenario step',
    start(g) {
      const down = new Set(), once = {'r': 'reset', 'l': 'level', '[': 'prev', ']': 'next', 'm': 'toggle'};
      const kd = e => {
        if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (once[k]) { if (!e.repeat) g.cb.action(once[k]); e.preventDefault(); return; }
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd', 'q', 'e', '+', '-', '='].includes(k)) { down.add(k); e.preventDefault(); }
      };
      const ku = e => down.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
      const clear = () => down.clear();
      addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', clear);
      const stopTick = g.tick(dt => {
        const h = (a, b) => (down.has(a) ? 1 : 0) - (down.has(b) ? 1 : 0);
        return g.nav(dt, {rx: h('ArrowRight', 'ArrowLeft'), ry: h('ArrowDown', 'ArrowUp'), px: h('a', 'd'), py: h('w', 's'), z: h('e', 'q') + h('+', '-') + h('=', '-')});
      });
      return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', clear); stopTick(); };
    },
  },
  gamepad: {
    label: 'Game controller (EasySMX / Xbox-style)',
    hint: () => 'Left stick move · right stick ← → orbit, ↑ ↓ tilt (↑ = lower, toward a side view) · RT / LT zoom in / out · B side view · A reset · LB / RB scenario step · Y 2D ⇄ 3D',
    start(g) {
      const DEAD = .15, dz = v => Math.abs(v) < DEAD ? 0 : Math.sign(v) * (Math.abs(v) - DEAD) / (1 - DEAD);
      let prev = [], label = null;
      const pad = () => { const l = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected); return l.find(p => p.mapping === 'standard') || l[0] || null; };
      const status = () => g.cb.status(label ? `Controller connected: ${label}` : 'No controller found. Plug it in (EasySMX: X-input mode) and press any button on it.');
      const onConn = () => { label = null; status(); };
      addEventListener('gamepadconnected', onConn); addEventListener('gamepaddisconnected', onConn);
      status();
      const stopTick = g.tick(dt => {
        const p = pad();
        if ((p?.id ?? null) !== label) { label = p?.id ?? null; status(); }
        if (!p) return false;
        const b = i => p.buttons[i]?.value ?? 0, ax = i => dz(p.axes[i] ?? 0);
        const names = {0: 'reset', 1: 'level', 4: 'prev', 5: 'next', 3: 'toggle'};
        Object.entries(names).forEach(([i, a]) => { const on = b(+i) > .5; if (on && !prev[i]) g.cb.action(a); prev[i] = on; });
        return g.nav(dt, {px: -ax(0), py: -ax(1), rx: ax(2), ry: ax(3), z: b(7) - b(6) + (b(12) ? 1 : 0) - (b(13) ? 1 : 0)});
      });
      return () => { removeEventListener('gamepadconnected', onConn); removeEventListener('gamepaddisconnected', onConn); stopTick(); g.cb.status(''); };
    },
  },
};

const PITCH_MIN = .04, PITCH_MAX = 1.0, PITCH_DEFAULT = .35, PITCH_LEVEL = .04; // tilt range: from level (side view) to steeply above; never upside down, never rolled
let G = null; // the graph lives outside Alpine so it is not wrapped in reactive proxies

const SAVE = {
  tags: ['name','color','description'],
  tables: ['name','description','ai_instructions','auto_id','has_timestamps','soft_deletes','tag_ids'],
  fields: ['name','type','length','options','nullable','is_unsigned','is_primary','is_unique','is_indexed','default','description','ai_instructions'],
  constraints: ['kind','name','columns','expression','ai_instructions'],
  relationships: ['from_table_id','to_table_id','type','fk_name','nullable','on_delete','on_update','pivot_table','label','ai_instructions'],
  scenarios: ['name','description','ai_instructions','tag_ids'],
};

function modeler() { return {
  projects: [], pid: '', s: null, tab: 'tags', msg: '', msgErr: false, _t: null,
  tabs: [['tags','0 · Tags'],['tables','1 · Tables & fields'],['rels','2 · Relationships'],['norm','3 · Normalized view'],['ai','4 · AI instructions'],['scen','5 · Scenarios']],
  actions: ['restrict','cascade','set null','no action'],
  nt: {name:'', color:'#3b82f6', description:''}, ntable: '', nscen: '', tid: null, sid: null,
  norm: {tables:[], edges:[]}, normAll: false, normTags: [],
  ai: '', aiSchema: true, aiTests: true, aiTags: [],
  graphOpen: false, gstatus: '', gcontrol: localStorage.getItem('adm.control') || 'mouse', gsens: +(localStorage.getItem('adm.sens') || 1), ginvert: localStorage.getItem('adm.invert') === '1',
  schemes: Object.entries(CONTROL_SCHEMES).map(([id, c]) => ({id, label: c.label})), gmode: '2d', gnorm: false, gcols: true, gtags: [], gscen: 0, gstep: -1, ginfo: '',

  /* ---------- plumbing ---------- */
  async call(method, path, body) {
    const r = await fetch(ADM.base + path, { method, credentials: 'same-origin',
      headers: {'Accept':'application/json','Content-Type':'application/json','X-CSRF-TOKEN': document.querySelector('meta[name=csrf-token]').content},
      body: body ? JSON.stringify(body) : undefined });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.errors ? Object.values(j.errors).flat().join(' ') : (j.message || 'Error ' + r.status));
    return j;
  },
  flash(m, err = false) { this.msg = m; this.msgErr = err; clearTimeout(this._t); this._t = setTimeout(() => this.msg = '', err ? 6000 : 1500); },
  p(path) { return `/projects/${this.pid}${path}`; },
  async init() {
    await this.loadProjects();
    const last = +localStorage.getItem('adm.pid');
    if (last && this.projects.some(p => p.id === last)) { this.pid = last; await this.loadProject(); }
  },
  async loadProjects() { this.projects = await this.call('GET', '/projects'); },
  async loadProject() {
    if (!this.pid) { this.s = null; return; }
    localStorage.setItem('adm.pid', this.pid);
    await this.reload();
    this.tid = this.s.tables[0]?.id ?? null; this.sid = this.s.scenarios[0]?.id ?? null;
    this.normTags = []; this.aiTags = []; this.gtags = []; this.gscen = 0; this.gstep = -1;
  },
  async reload() {
    const open = new Set((this.s?.tables || []).flatMap(t => t.fields.filter(f => f._open).map(f => f.id)));
    const s = await this.call('GET', this.p('/state'));
    s.tables.forEach(t => t.fields.forEach(f => f._open = open.has(f.id)));
    this.s = s;
    if (this.tab === 'norm') this.loadNorm();
  },
  async newProject() {
    const name = prompt('Name of the new database design:'); if (!name) return;
    try { const p = await this.call('POST', '/projects', {name}); await this.loadProjects(); this.pid = p.id; await this.loadProject(); this.tab = 'tags'; }
    catch (e) { this.flash(e.message, true); }
  },
  async renameProject() {
    const name = prompt('New name:', this.s.project.name); if (!name) return;
    await this.call('PUT', this.p(''), {name}); await this.loadProjects(); await this.reload();
  },
  async deleteProject() {
    if (!confirm(`Delete the whole design "${this.s.project.name}"?`)) return;
    await this.call('DELETE', this.p('')); this.pid = ''; this.s = null; localStorage.removeItem('adm.pid'); await this.loadProjects();
  },
  async saveProject() {
    const {name, description, ai_instructions} = this.s.project;
    try { await this.call('PUT', this.p(''), {name, description, ai_instructions}); this.flash('Saved'); } catch (e) { this.flash(e.message, true); }
  },
  async save(kind, obj) {
    const body = {}; SAVE[kind].forEach(k => body[k] = obj[k]);
    try { await this.call('PUT', this.p(`/${kind}/${obj.id}`), body); this.flash('Saved'); }
    catch (e) { this.flash(e.message, true); await this.reload(); }
  },
  async saveStep(st) {
    try { await this.call('PUT', this.p(`/steps/${st.id}`), {title: st.title, description: st.description, tables: st.tables.map(x => ({id: x.id, effect: x.effect || null}))}); this.flash('Saved'); }
    catch (e) { this.flash(e.message, true); await this.reload(); }
  },
  async create(kind, body) {
    try { const r = await this.call('POST', this.p(`/${kind}`), body); await this.reload(); return r.data; }
    catch (e) { this.flash(e.message, true); return null; }
  },
  async del(kind, obj, ask) {
    if (ask && !confirm(ask)) return;
    try { await this.call('DELETE', this.p(`/${kind}/${obj.id}`)); await this.reload(); this.fixSelection(); } catch (e) { this.flash(e.message, true); }
  },
  fixSelection() {
    if (!this.s.tables.some(t => t.id === this.tid)) this.tid = this.s.tables[0]?.id ?? null;
    if (!this.s.scenarios.some(t => t.id === this.sid)) this.sid = this.s.scenarios[0]?.id ?? null;
  },
  toggleIn(arr, v) { const i = arr.indexOf(v); i < 0 ? arr.push(v) : arr.splice(i, 1); },
  tagColor(id) { return this.s.tags.find(t => t.id === id)?.color || '#94a3b8'; },
  tname(id) { return this.s.tables.find(t => t.id === id)?.name ?? '?'; },

  /* ---------- 0 tags ---------- */
  tagUse(id) { return `${this.s.tables.filter(t => t.tag_ids.includes(id)).length} tables · ${this.s.scenarios.filter(t => t.tag_ids.includes(id)).length} scen.`; },
  async addTag() { if (await this.create('tags', {...this.nt})) this.nt = {name:'', color: this.nt.color, description:''}; },
  async moveTag(i, d) {
    const a = [...this.s.tags]; [a[i], a[i + d]] = [a[i + d], a[i]];
    await Promise.all(a.map((t, k) => this.call('PUT', this.p(`/tags/${t.id}`), {sort: k + 1}))); await this.reload();
  },
  async toggleTag(obj, id, kind = 'tables', ev = null) {
    const ids = obj.tag_ids.includes(id) ? obj.tag_ids.filter(x => x !== id) : [...obj.tag_ids, id];
    if (kind === 'scenarios' && !ids.length) { this.flash('A scenario needs at least one tag.', true); if (ev) ev.target.checked = true; return; }
    obj.tag_ids = ids; await this.save(kind, obj);
  },

  /* ---------- 1 tables ---------- */
  get table() { return this.s?.tables.find(t => t.id === this.tid); },
  async addTable() { const t = await this.create('tables', {name: this.ntable}); if (t) { this.tid = t.id; this.ntable = ''; } },
  async addField() { const n = this.table.fields.length + 1; await this.create('fields', {table_id: this.table.id, name: 'field_' + n, type: 'string'}); },
  async addConstraint() { await this.create('constraints', {table_id: this.table.id, kind: 'index', columns: []}); },
  relsOf(id) { return this.s.relationships.filter(r => r.from_table_id === id || r.to_table_id === id); },
  relText(r) {
    const a = this.tname(r.from_table_id), b = this.tname(r.to_table_id);
    return r.type === 'many_to_many' ? `${a} ⇄ ${b} (junction ${r.pivot_table || 'auto'})`
      : `${a} ${r.type === 'one_to_one' ? '1—1' : '1—∞'} ${b}  via ${b}.${r.fk_name || this.fkDefault(r)}`;
  },
  fkDefault(r) { const n = this.tname(r.from_table_id); return (n.endsWith('ies') ? n.slice(0, -3) + 'y' : n.replace(/s$/, '')) + '_id'; },

  /* ---------- 2 relationships ---------- */
  relQ: '',
  relsFiltered() { const q = this.relQ.trim().toLowerCase(); return q ? this.s.relationships.filter(r => (this.relText(r) + ' ' + (r.label || '')).toLowerCase().includes(q)) : this.s.relationships; },
  async addRel() {
    const t = this.s.tables;
    await this.create('relationships', {from_table_id: t[0].id, to_table_id: (t[1] || t[0]).id, type: 'one_to_many', on_delete: 'restrict', on_update: 'cascade'});
  },

  /* ---------- 3 normalized ---------- */
  async loadNorm() { this.norm = await this.call('GET', this.p('/normalized' + (this.normAll ? '?all=1' : ''))); },
  normFiltered() { return this.norm.tables.filter(t => !this.normTags.length || t.tag_ids.some(g => this.normTags.includes(g))); },
  nname(id) { return this.norm.tables.find(t => t.id === id)?.name ?? '?'; },

  /* ---------- 4 AI instructions ---------- */
  async loadAi() {
    const q = new URLSearchParams();
    this.aiTags.forEach(t => q.append('tags[]', t));
    if (this.aiSchema) q.append('sections[]', 'schema');
    if (this.aiTests) q.append('sections[]', 'tests');
    this.ai = (await this.call('GET', this.p('/instructions?' + q))).markdown;
  },
  async copyAi() { try { await navigator.clipboard.writeText(this.ai); } catch { document.querySelector('textarea.md').select(); document.execCommand('copy'); } this.flash('Copied'); },
  downloadAi() {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([this.ai], {type: 'text/markdown'}));
    a.download = this.s.project.name.replace(/\W+/g, '-').toLowerCase() + '-build-instructions.md'; a.click();
  },

  /* ---------- 5 scenarios ---------- */
  get scen() { return this.s?.scenarios.find(t => t.id === this.sid); },
  async addScenario() {
    if (!this.s.tags.length) return this.flash('Add a tag first: every scenario belongs to at least one tag.', true);
    const sc = await this.create('scenarios', {name: this.nscen, tag_ids: [this.s.tags[0].id]});
    if (sc) { this.sid = sc.id; this.nscen = ''; }
  },
  async addStep() { await this.create('steps', {scenario_id: this.scen.id, title: 'Step ' + (this.scen.steps.length + 1)}); },
  stepHas(st, id) { return st.tables.some(x => x.id === id); },
  async toggleStepTable(st, id) { st.tables = this.stepHas(st, id) ? st.tables.filter(x => x.id !== id) : [...st.tables, {id, effect: ''}]; await this.saveStep(st); },
  async moveStep(i, d) {
    const a = this.scen.steps.map(x => x.id); [a[i], a[i + d]] = [a[i + d], a[i]];
    await this.call('POST', this.p(`/scenarios/${this.scen.id}/reorder`), {ids: a}); await this.reload();
  },

  /* ---------- graph ---------- */
  async openGraph(scenId = 0) {
    this.graphOpen = true; if (scenId) { this.gscen = scenId; this.gstep = -1; }
    await this.$nextTick();
    if (!G) G = new Graph(this.$refs.cv, this.$refs.stage, { pick: n => this.pick(n), moved: n => this.persistPos([n]), status: t => this.gstatus = t, action: a => this.gaction(a) });
    this.setControl(); G.resize(); await this.graphData();
    try { await this.$refs.graphBox.requestFullscreen?.(); } catch {}
  },
  closeGraph() { this.graphOpen = false; G?.setControl(null); if (document.fullscreenElement) document.exitFullscreen(); },
  toggleFull() { document.fullscreenElement ? document.exitFullscreen() : this.$refs.graphBox.requestFullscreen?.(); },
  async graphData() {
    let nodes, edges;
    const pos = id => this.s.tables.find(t => t.id === id);
    if (this.gnorm) {
      const n = await this.call('GET', this.p('/normalized' + (this.gcols ? '?all=1' : '')));
      nodes = n.tables.map(t => ({id: t.id, name: t.name, tags: t.tag_ids, junction: !!t.virtual, rel: t.relationship_id,
        cols: this.gcols ? t.columns.map(c => ({name: c.name, key: c.key})) : [], x: pos(t.id)?.pos_x ?? null, y: pos(t.id)?.pos_y ?? null}));
      edges = n.edges.map(e => ({a: e.from, b: e.to, arrowB: true}));
      nodes.filter(x => x.junction).forEach(j => { const r = this.s.relationships.find(r => r.id === j.rel); j.ends = [r.from_table_id, r.to_table_id]; });
    } else {
      nodes = this.s.tables.map(t => ({id: t.id, name: t.name, tags: t.tag_ids, cols: this.gcols ? this.fieldCols(t) : [], x: t.pos_x ?? null, y: t.pos_y ?? null}));
      edges = this.s.relationships.map(r => ({a: r.from_table_id, b: r.to_table_id, arrowB: r.type !== 'one_to_one', arrowA: r.type === 'many_to_many'}));
    }
    G.setData(nodes, edges, this.s.tags);
    this.persistPos(G.layout(false)); this.redraw();
  },
  fieldCols(t) { const c = t.auto_id && !t.fields.some(f => f.is_primary) ? [{name: 'id', key: 'PK'}] : []; return c.concat(t.fields.map(f => ({name: f.name, key: f.is_primary ? 'PK' : ''}))); },
  persistPos(nodes) {
    const rows = nodes.filter(n => typeof n.id === 'number').map(n => {
      const t = this.s.tables.find(t => t.id === n.id); if (!t) return null;
      t.pos_x = Math.round(n.x); t.pos_y = Math.round(n.y); return {id: t.id, x: t.pos_x, y: t.pos_y};
    }).filter(Boolean);
    if (rows.length) this.call('POST', this.p('/positions'), {positions: rows}).catch(() => {});
  },
  relayout() { this.persistPos(G.layout(true)); this.redraw(); },
  setControl() {
    if (!CONTROL_SCHEMES[this.gcontrol]) this.gcontrol = 'mouse';
    localStorage.setItem('adm.control', this.gcontrol); localStorage.setItem('adm.sens', this.gsens); localStorage.setItem('adm.invert', this.ginvert ? '1' : '0');
    G.opts = {sens: +this.gsens, invert: this.ginvert}; G.setControl(this.gcontrol);
  },
  controlHint() { return CONTROL_SCHEMES[this.gcontrol]?.hint(this.gmode) || ''; },
  gaction(a) {
    if (a === 'reset') { G.resetView(); G.draw(); }
    else if (a === 'level') { if (this.gmode !== '3d') this.setMode('3d'); G.levelView(); }
    else if (a === 'toggle') this.setMode(this.gmode === '3d' ? '2d' : '3d');
    else if (this.gscenObj()) this.stepTo(this.gstep + (a === 'next' ? 1 : -1));
  },
  setMode(m) { this.gmode = m; this.redraw(); },
  gscenObj() { return this.s.scenarios.find(x => x.id === this.gscen); },
  stepTo(i) { this.gstep = Math.max(-1, Math.min(this.gscenObj().steps.length - 1, i)); this.redraw(); },
  hlSet() {
    const sc = this.gscenObj(); if (!sc) return null;
    const steps = this.gstep < 0 ? sc.steps : [sc.steps[this.gstep]];
    const ids = new Set(steps.flatMap(st => st.tables.map(t => t.id)));
    G.nodes.filter(n => n.junction && n.ends.every(e => ids.has(e))).forEach(n => ids.add(n.id));
    return ids;
  },
  redraw() { if (G) { G.setView(this.gmode, this.gtags, this.hlSet()); G.draw(); } },
  gnote() {
    const sc = this.gscenObj(); if (!sc) return '';
    if (this.gstep < 0) return `<b>${esc(sc.name)}</b><p>${esc(sc.description)}</p><p><i>All ${sc.steps.length} steps highlighted. Use ▶ to walk through them.</i></p>`;
    const st = sc.steps[this.gstep];
    return `<b>${esc(sc.name)} — step ${this.gstep + 1}: ${esc(st.title)}</b><p>${esc(st.description)}</p><ul>` +
      st.tables.map(t => `<li><b>${esc(this.tname(t.id))}</b>${t.effect ? ': ' + esc(t.effect) : ''}</li>`).join('') + '</ul>';
  },
  pick(n) {
    if (!n) { this.ginfo = ''; return; }
    const t = this.s.tables.find(t => t.id === n.id);
    const tags = n.tags.map(id => esc(this.s.tags.find(g => g.id === id)?.name)).join(', ') || 'no tags';
    this.ginfo = `<b>${esc(n.name)}</b>${n.junction ? ' <i>(junction)</i>' : ''}<p>${tags}</p>` + (t ? `<p>${esc(t.description)}</p><p>${t.fields.length} fields · ${this.relsOf(t.id).length} relationships</p>` : '');
  },
}; }

/* ======================= canvas graph ======================= */
class Graph {
  constructor(cv, stage, cb) {
    this.cv = cv; this.stage = stage; this.cb = cb; this.ctx = cv.getContext('2d');
    this.nodes = []; this.edges = []; this.tags = []; this.mode = '2d'; this.filter = []; this.hl = null;
    this.c2 = {zoom: .85, px: 0, py: 0}; this.c3 = {yaw: -.55, pitch: PITCH_DEFAULT, zoom: .8, px: 0, py: 0};
    this.W = 800; this.H = 600; this.inst = [];
    this.scheme = 'mouse'; this.opts = {sens: 1, invert: false}; this.tickers = new Set(); this.stopScheme = null;
    new ResizeObserver(() => { this.resize(); this.draw(); }).observe(stage);
    this.bind();
  }
  get mouseCam() { return this.mode === '2d' || this.scheme === 'mouse'; }
  setControl(id) {
    this.stopScheme?.(); this.stopScheme = null; this.scheme = id || 'mouse';
    if (id) this.stopScheme = CONTROL_SCHEMES[id]?.start(this) || null;
  }
  resetView() { Object.assign(this.mode === '3d' ? this.c3 : this.c2, this.mode === '3d' ? {yaw: -.55, pitch: PITCH_DEFAULT, zoom: .8, px: 0, py: 0} : {zoom: .85, px: 0, py: 0}); }
  levelView() { const c = this.c3; c.pitch = c.pitch > PITCH_LEVEL + .05 ? PITCH_LEVEL : PITCH_DEFAULT; this.draw(); }
  /** Register a per-frame function (dt seconds) -> true when it moved the camera. Returns a function that unregisters it. */
  tick(fn) {
    this.tickers.add(fn);
    if (!this._loop) {
      let last = performance.now();
      const frame = t => {
        const dt = Math.min(.05, (t - last) / 1000); last = t; let moved = false;
        this.tickers.forEach(f => { if (f(dt)) moved = true; });
        if (moved) this.paint();
        this._loop = this.tickers.size ? requestAnimationFrame(frame) : 0;
      };
      this._loop = requestAnimationFrame(frame);
    }
    return () => this.tickers.delete(fn);
  }
  /** Move the camera by stick/key amounts in -1..1: rx orbits around the tables (3D), ry tilts (kept between level and steep, so tables never go sideways), px/py move, z zooms. */
  nav(dt, v) {
    const c = this.cam, k = this.opts.sens;
    if (!(v.rx || v.ry || v.px || v.py || v.z)) return false;
    if (this.mode === '3d') { c.yaw += (v.rx || 0) * dt * 1.6 * k; c.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, c.pitch + (v.ry || 0) * dt * .9 * k)); }
    c.px += (v.px || 0) * dt * 600 * k; c.py += (v.py || 0) * dt * 600 * k;
    c.zoom = Math.max(.15, Math.min(4, c.zoom * Math.exp((v.z || 0) * dt * 1.5 * k)));
    return true;
  }
  get cam() { return this.mode === '3d' ? this.c3 : this.c2; }
  resize() {
    const d = window.devicePixelRatio || 1, r = this.stage.getBoundingClientRect();
    this.W = r.width; this.H = r.height; this.cv.width = r.width * d; this.cv.height = r.height * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  setData(nodes, edges, tags) {
    this.tags = tags; this.edges = edges; this.nodes = nodes;
    const ctx = this.ctx; ctx.font = '600 13px system-ui';
    nodes.forEach(n => {
      const shown = n.cols.slice(0, 14);
      ctx.font = '600 13px system-ui'; let w = ctx.measureText(n.name).width;
      ctx.font = '12px system-ui'; shown.forEach(c => w = Math.max(w, ctx.measureText(`${c.key ? c.key + ' ' : ''}${c.name}`).width));
      n.shown = shown; n.more = n.cols.length - shown.length; n.w = Math.max(90, w + 26); n.h = 28 + shown.length * 16 + (n.more > 0 ? 16 : 0);
    });
    this.dirty = true;
  }
  setView(mode, filter, hl) { this.mode = mode; this.filter = filter; this.hl = hl; this.dirty = true; }

  /* force layout; nodes with saved x/y stay put unless all=true. Returns the nodes that were placed. */
  layout(all) {
    const N = this.nodes, free = N.filter(n => all || n.x == null);
    if (!free.length) return [];
    const R = Math.max(220, N.length * 45);
    N.forEach((n, i) => { if (all || n.x == null) { const a = i / N.length * 6.2832; n.x = Math.cos(a) * R * (.5 + Math.random() * .5); n.y = Math.sin(a) * R * (.5 + Math.random() * .5); n.free = true; } else n.free = false; n.vx = n.vy = 0; });
    const byId = new Map(N.map(n => [n.id, n]));
    const E = this.edges.map(e => [byId.get(e.a), byId.get(e.b)]).filter(([a, b]) => a && b && a !== b);
    for (let it = 0; it < 450; it++) {
      for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
        const a = N[i], b = N[j]; let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy + .01, d = Math.sqrt(d2);
        let f = Math.min(90000 / d2, 40); const ox = (a.w + b.w) / 2 + 50 - Math.abs(dx), oy = (a.h + b.h) / 2 + 40 - Math.abs(dy);
        if (ox > 0 && oy > 0) f += 6; // overlapping boxes: shove apart
        dx /= d; dy /= d; if (a.free) { a.vx -= dx * f; a.vy -= dy * f; } if (b.free) { b.vx += dx * f; b.vy += dy * f; }
      }
      E.forEach(([a, b]) => { const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) + .01, f = (d - 260) * .02;
        if (a.free) { a.vx += dx / d * f; a.vy += dy / d * f; } if (b.free) { b.vx -= dx / d * f; b.vy -= dy / d * f; } });
      const cool = 1 - it / 450;
      N.forEach(n => { if (!n.free) return; n.vx -= n.x * .004; n.vy -= n.y * .004; n.vx *= .82; n.vy *= .82;
        n.x += Math.max(-30, Math.min(30, n.vx)) * cool; n.y += Math.max(-30, Math.min(30, n.vy)) * cool; });
    }
    this.dirty = true; return free;
  }

  /* one drawn box per (table, layer). 2D: one per table. 3D: a copy on every tag layer the table has. */
  build() {
    const f = this.filter, vis = n => !f.length || n.tags.some(t => f.includes(t));
    const order = this.tags.map(t => t.id), rank = t => t === 0 ? 1e9 : order.indexOf(t);
    this.inst = []; const used = new Set();
    this.nodes.filter(vis).forEach(n => {
      let ts = n.tags.filter(t => !f.length || f.includes(t)).sort((a, b) => rank(a) - rank(b));
      if (this.mode === '2d' || !ts.length) ts = [ts[0] ?? 0];
      ts.forEach(t => { this.inst.push({n, tag: t}); used.add(t); });
    });
    this.layers = [...used].sort((a, b) => rank(a) - rank(b));
    const L = this.layers.length, gap = 300;
    this.inst.forEach(i => i.z = this.mode === '3d' ? (this.layers.indexOf(i.tag) - (L - 1) / 2) * gap : 0);
    const vn = this.inst.map(i => i.n);
    this.cx = vn.length ? vn.reduce((s, n) => s + n.x, 0) / vn.length : 0; this.cy = vn.length ? vn.reduce((s, n) => s + n.y, 0) / vn.length : 0;
    this.R = Math.max(300, ...this.inst.map(i => Math.hypot(i.n.x - this.cx, i.n.y - this.cy, i.z) + Math.hypot(i.n.w, i.n.h) / 2));
    this.dist = Math.max(1500, this.R * 2.4 + 300); // camera is always well outside the scene, so close-ups can't blow up
    this.dirty = false;
  }
  proj(x, y, z) {
    const c = this.cam; x -= this.cx; y -= this.cy;
    if (this.mode === '2d') return {x: this.W / 2 + c.px + x * c.zoom, y: this.H / 2 + c.py + y * c.zoom, s: c.zoom, d: 0};
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const X = x * cy + z * sy, Z = -x * sy + z * cy, Y = y * cp - Z * sp, Z2 = y * sp + Z * cp, s = this.dist / Math.max(this.dist * .3, this.dist + Z2) * c.zoom;
    return {x: this.W / 2 + c.px + X * s, y: this.H / 2 + c.py + Y * s, s, d: Z2};
  }
  color(i) { return this.tags.find(t => t.id === i.tag)?.color || '#64748b'; }

  draw() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.paint(); }); }
  paint() {
    if (this.dirty) this.build();
    this.c3.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.c3.pitch));
    const ctx = this.ctx; ctx.clearRect(0, 0, this.W, this.H);
    const hl = this.hl, dim = n => hl && !hl.has(n.id), three = this.mode === '3d';
    this.inst.forEach(i => { i.p = this.proj(i.n.x, i.n.y, i.z); });
    if (!Number.isFinite(this.dist)) return;

    if (three) this.layers.forEach(t => { // layer planes, far to near
      const z = (this.layers.indexOf(t) - (this.layers.length - 1) / 2) * 300, vs = this.inst.filter(i => i.tag === t).map(i => i.n);
      if (!vs.length) return;
      const x0 = Math.min(...vs.map(n => n.x - n.w)) - 60, x1 = Math.max(...vs.map(n => n.x + n.w)) + 60, y0 = Math.min(...vs.map(n => n.y - n.h)) - 60, y1 = Math.max(...vs.map(n => n.y + n.h)) + 60;
      const q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => this.proj(x, y, z)), col = this.tags.find(g => g.id === t)?.color || '#64748b';
      ctx.beginPath(); q.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
      ctx.globalAlpha = .09; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = .6; ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = col; ctx.font = `600 ${Math.max(11, 15 * q[0].s)}px system-ui`; ctx.fillText(this.tags.find(g => g.id === t)?.name || 'untagged', q[3].x + 6, q[3].y - 8);
    });

    if (three) { // same table on several layers: join the copies
      const by = new Map(); this.inst.forEach(i => (by.get(i.n.id) || by.set(i.n.id, []).get(i.n.id)).push(i));
      by.forEach(a => { if (a.length > 1) { a.sort((p, q) => p.z - q.z); ctx.setLineDash([4, 5]); ctx.strokeStyle = '#94a3b8'; ctx.globalAlpha = dim(a[0].n) ? .15 : .6; ctx.lineWidth = 1;
        ctx.beginPath(); a.forEach((i, k) => k ? ctx.lineTo(i.p.x, i.p.y) : ctx.moveTo(i.p.x, i.p.y)); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; } });
    }

    const by = new Map(); this.inst.forEach(i => (by.get(i.n.id) || by.set(i.n.id, []).get(i.n.id)).push(i));
    this.edges.forEach(e => {
      const A = by.get(e.a), B = by.get(e.b); if (!A || !B) return;
      let best = [A[0], B[0]], bd = 1e9; A.forEach(a => B.forEach(b => { const d = Math.abs(a.z - b.z); if (d < bd) { bd = d; best = [a, b]; } }));
      const [a, b] = best, on = hl && hl.has(e.a) && hl.has(e.b);
      if (!this.visible(a) && !this.visible(b)) return;
      ctx.globalAlpha = hl ? (on ? 1 : .12) : .75; ctx.strokeStyle = on ? '#f59e0b' : '#94a3b8'; ctx.lineWidth = on ? 3 : 1.5;
      const pa = this.edgePt(a, b.p), pb = this.edgePt(b, a.p);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; if (e.arrowB) this.arrow(pb, pa); if (e.arrowA) this.arrow(pa, pb); ctx.globalAlpha = 1;
    });

    [...this.inst].sort((p, q) => q.p.d - p.p.d).forEach(i => { if (this.visible(i)) this.box(i, dim(i.n), hl && hl.has(i.n.id)); });
  }
  visible(i) { // off screen or huge: don't draw (huge boxes are what freezes the browser)
    const r = this.rect(i);
    return r.w < 3000 && r.h < 3000 && r.x + r.w > -50 && r.y + r.h > -50 && r.x < this.W + 50 && r.y < this.H + 50;
  }
  rect(i) { const w = i.n.w * i.p.s, h = i.n.h * i.p.s; return {x: i.p.x - w / 2, y: i.p.y - h / 2, w, h}; }
  edgePt(i, to) { // where the line leaves the box
    const r = this.rect(i), dx = to.x - i.p.x, dy = to.y - i.p.y; if (!dx && !dy) return i.p;
    const t = Math.min(dx ? (r.w / 2) / Math.abs(dx) : 1e9, dy ? (r.h / 2) / Math.abs(dy) : 1e9, 1);
    return {x: i.p.x + dx * t, y: i.p.y + dy * t};
  }
  arrow(tip, from) {
    const a = Math.atan2(tip.y - from.y, tip.x - from.x), s = 9 * Math.max(.7, this.cam.zoom), c = this.ctx;
    c.beginPath(); c.moveTo(tip.x, tip.y); c.lineTo(tip.x - s * Math.cos(a - .4), tip.y - s * Math.sin(a - .4)); c.lineTo(tip.x - s * Math.cos(a + .4), tip.y - s * Math.sin(a + .4)); c.closePath(); c.fill();
  }
  box(i, dim, lit) {
    const c = this.ctx, r = this.rect(i), s = i.p.s, n = i.n, col = this.color(i);
    c.globalAlpha = dim ? .2 : 1;
    if (lit) { c.shadowColor = '#f59e0b'; c.shadowBlur = 22; }
    c.fillStyle = n.junction ? '#fef3c7' : '#f8fafc'; c.strokeStyle = lit ? '#f59e0b' : col; c.lineWidth = lit ? 3 : 1.5;
    c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, 6 * s); c.fill(); c.stroke(); c.shadowBlur = 0;
    c.fillStyle = col; c.beginPath(); c.roundRect(r.x, r.y, r.w, 24 * s, [6 * s, 6 * s, 0, 0]); c.fill();
    c.fillStyle = '#fff'; c.font = `600 ${13 * s}px system-ui`; c.textBaseline = 'middle'; c.fillText(n.name, r.x + 9 * s, r.y + 12 * s);
    c.font = `${12 * s}px system-ui`; c.fillStyle = '#0f172a';
    n.shown.forEach((k, j) => { c.fillStyle = k.key ? '#1d4ed8' : '#0f172a'; c.fillText(`${k.key ? k.key + ' ' : ''}${k.name}`, r.x + 9 * s, r.y + (24 + 8 + j * 16) * s); });
    if (n.more > 0) { c.fillStyle = '#64748b'; c.fillText(`… ${n.more} more`, r.x + 9 * s, r.y + (24 + 8 + n.shown.length * 16) * s); }
    c.textBaseline = 'alphabetic'; c.globalAlpha = 1;
  }
  hit(x, y) {
    return [...this.inst].sort((p, q) => p.p.d - q.p.d).find(i => { const r = this.rect(i); return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; })?.n || null;
  }
  bind() {
    const cv = this.cv; let st = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => { const [x, y] = pos(e); st = {x, y, node: this.hit(x, y), pan: e.button === 2 || e.shiftKey, moved: false}; cv.style.cursor = 'grabbing'; });
    window.addEventListener('mousemove', e => {
      if (!st) return; const [x, y] = pos(e), dx = x - st.x, dy = y - st.y; st.x = x; st.y = y; if (Math.abs(dx) + Math.abs(dy) > 0) st.moved = true;
      const c = this.cam;
      if (st.node && this.mode === '2d' && !st.pan) { st.node.x += dx / c.zoom; st.node.y += dy / c.zoom; st.node.drag = true; }
      else if (!this.mouseCam) { /* camera is driven by the chosen control scheme */ }
      else if (this.mode === '3d' && !st.pan) { c.yaw += dx * .008; c.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, c.pitch + dy * .006)); }
      else { c.px += dx; c.py += dy; }
      this.draw();
    });
    window.addEventListener('mouseup', () => {
      if (!st) return; cv.style.cursor = 'grab';
      if (st.node?.drag) { st.node.drag = false; this.cb.moved(st.node); } else if (!st.moved) this.cb.pick(st.node);
      st = null;
    });
    cv.addEventListener('wheel', e => { e.preventDefault(); if (!this.mouseCam) return; const c = this.cam; c.zoom = Math.max(.15, Math.min(4, c.zoom * Math.exp(-e.deltaY * .001))); this.draw(); }, {passive: false});
  }
}
