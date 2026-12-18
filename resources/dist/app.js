/* DB Modeler. SPDX-License-Identifier: MIT */
/* DB Modeler front end. Alpine app + a small canvas graph (2D, and 3D with tags as layers). No build step. */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- control bindings and schemes ----------
 * Every keyboard key / controller input is looked up in a KEY MAP, so users can change them (Key map panel) and
 * save the map to disk. To add a new action: add it to ACTIONS, say what it does in ANALOG (smooth, held) or DO (one-shot),
 * and give it a default in DEFAULT_KEYMAP. Old saved maps keep working: missing actions get their defaults.
 *
 * Input names:  keyboard "ArrowLeft", "w", "[" ...   controller "b0".."b16" (buttons), "a0-" "a0+" (stick directions)
 *
 * To add a whole new control scheme (a dropdown entry): add it to CONTROL_SCHEMES with
 *   label, hint(mode), start(graph) -> stopFn   and drive the graph with graph.tick / nav / selectDir / focusTag / cycleEdge.
 * The 3D tilt is fixed on purpose: nobody needs to look up or down at tables.
 */
const clone = o => JSON.parse(JSON.stringify(o));
const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
const keyName = e => e.key.length === 1 ? e.key.toLowerCase() : e.key;

const ACTIONS = [
  {id: 'move_left', label: 'Move left', kind: 'analog', group: 'Move'}, {id: 'move_right', label: 'Move right', kind: 'analog', group: 'Move'},
  {id: 'move_up', label: 'Move up', kind: 'analog', group: 'Move'}, {id: 'move_down', label: 'Move down', kind: 'analog', group: 'Move'},
  {id: 'rotate_left', label: 'Rotate left', kind: 'analog', group: 'Rotate the structure'}, {id: 'rotate_right', label: 'Rotate right', kind: 'analog', group: 'Rotate the structure'},
  {id: 'zoom_in', label: 'Zoom in', kind: 'analog', group: 'Zoom'}, {id: 'zoom_out', label: 'Zoom out', kind: 'analog', group: 'Zoom'},
  {id: 'select_left', label: 'Select table to the left', kind: 'repeat', group: 'Select a table (in the focused tag)'},
  {id: 'select_right', label: 'Select table to the right', kind: 'repeat', group: 'Select a table (in the focused tag)'},
  {id: 'select_up', label: 'Select table above', kind: 'repeat', group: 'Select a table (in the focused tag)'},
  {id: 'select_down', label: 'Select table below', kind: 'repeat', group: 'Select a table (in the focused tag)'},
  {id: 'tag_prev', label: 'Previous tag', kind: 'once', group: 'Focus a tag'}, {id: 'tag_next', label: 'Next tag', kind: 'once', group: 'Focus a tag'},
  {id: 'edge_prev', label: 'Previous relationship', kind: 'once', group: 'Select a relationship'}, {id: 'edge_next', label: 'Next relationship', kind: 'once', group: 'Select a relationship'},
  {id: 'step_prev', label: 'Previous scenario step', kind: 'once', group: 'Scenario'}, {id: 'step_next', label: 'Next scenario step', kind: 'once', group: 'Scenario'},
  {id: 'view_reset', label: 'Reset the view', kind: 'once', group: 'View'}, {id: 'toggle_mode', label: 'Switch 2D / 3D', kind: 'once', group: 'View'},
];
/* smooth actions: which camera axis they push, and in which direction */
const ANALOG = {move_left: ['px', 1], move_right: ['px', -1], move_up: ['py', 1], move_down: ['py', -1], rotate_left: ['rx', -1], rotate_right: ['rx', 1], zoom_in: ['z', 1], zoom_out: ['z', -1]};
/* one-shot actions */
const DO = {
  select_left: g => g.selectDir(-1, 0), select_right: g => g.selectDir(1, 0), select_up: g => g.selectDir(0, -1), select_down: g => g.selectDir(0, 1),
  tag_prev: g => g.focusTag(-1), tag_next: g => g.focusTag(1), edge_prev: g => g.cycleEdge(-1), edge_next: g => g.cycleEdge(1),
  step_prev: g => g.cb.action('prev'), step_next: g => g.cb.action('next'), view_reset: g => g.cb.action('reset'), toggle_mode: g => g.cb.action('toggle'),
};
const DEFAULT_KEYMAP = {
  version: 1, name: 'Default', settings: {deadzone: .15},
  keyboard: {
    move_left: ['a'], move_right: ['d'], move_up: ['w'], move_down: ['s'], rotate_left: ['z'], rotate_right: ['c'], zoom_in: ['e', '+', '='], zoom_out: ['q', '-'],
    select_left: ['ArrowLeft'], select_right: ['ArrowRight'], select_up: ['ArrowUp'], select_down: ['ArrowDown'],
    tag_prev: ['['], tag_next: [']'], edge_prev: [','], edge_next: ['.'], step_prev: ['p'], step_next: ['n'], view_reset: ['r'], toggle_mode: ['m'],
  },
  gamepad: {
    move_left: ['a0-'], move_right: ['a0+'], move_up: ['a1-'], move_down: ['a1+'], rotate_left: ['a2-'], rotate_right: ['a2+'], zoom_in: ['a3-'], zoom_out: ['a3+'],
    select_left: ['b14'], select_right: ['b15'], select_up: ['b12'], select_down: ['b13'],
    tag_prev: ['b5'], tag_next: ['b4'], edge_prev: ['b6'], edge_next: ['b7'], step_prev: ['b2'], step_next: ['b1'], view_reset: ['b0'], toggle_mode: ['b3'],
  },
};
/** Saved/imported maps are merged over the defaults, so unknown or missing entries can never break the controls. */
function mergeKeymap(saved) {
  const km = clone(DEFAULT_KEYMAP); if (!saved || typeof saved !== 'object') return km;
  if (typeof saved.name === 'string') km.name = saved.name.slice(0, 60);
  const dz = Number(saved.settings?.deadzone); if (dz >= 0 && dz <= .9) km.settings.deadzone = dz;
  for (const sch of ['keyboard', 'gamepad']) for (const a of ACTIONS) {
    const v = saved[sch]?.[a.id];
    if (Array.isArray(v)) km[sch][a.id] = [...new Set(v.filter(x => typeof x === 'string' && x && x.length <= 40))].slice(0, 8);
  }
  return km;
}
const PAD_NAMES = {b0: 'A', b1: 'B', b2: 'X', b3: 'Y', b4: 'LB', b5: 'RB', b6: 'LT', b7: 'RT', b8: 'Back', b9: 'Start', b10: 'Left stick click', b11: 'Right stick click', b12: 'D-pad ↑', b13: 'D-pad ↓', b14: 'D-pad ←', b15: 'D-pad →', b16: 'Guide',
  'a0-': 'Left stick ←', 'a0+': 'Left stick →', 'a1-': 'Left stick ↑', 'a1+': 'Left stick ↓', 'a2-': 'Right stick ←', 'a2+': 'Right stick →', 'a3-': 'Right stick ↑', 'a3+': 'Right stick ↓'};
const KEY_NAMES = {ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace'};
/* ---- controllers: used by both the live controls and the Key map "press a button" capture ---- */
const connectedPads = () => [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected);
/** Inputs a pad is holding right now, as "b0" (button) / "a0-" "a0+" (stick direction). */
const padSpecs = p => {
  const s = new Set();
  p.buttons.forEach((b, i) => { if ((b.value ?? (b.pressed ? 1 : 0)) > .5) s.add('b' + i); });
  p.axes.forEach((v, i) => { if (v > .6) s.add(`a${i}+`); if (v < -.6) s.add(`a${i}-`); });
  return s;
};
const padBusy = p => p.buttons.some(b => (b.value ?? (b.pressed ? 1 : 0)) > .3) || p.axes.some(v => Math.abs(v) > .3 && Math.abs(v) <= 1.01);
const inputLabel = (scheme, spec) => scheme === 'keyboard' ? (KEY_NAMES[spec] || (spec.length === 1 ? spec.toUpperCase() : spec)) : (PAD_NAMES[spec] || spec);

const CONTROL_SCHEMES = {
  mouse: {
    label: 'Mouse',
    hint: m => m === '3d' ? 'Drag the background to pan · wheel to zoom · right-drag to rotate · click a tab to select a tag, then < > slide it sideways and [ ] up and down · Shift-click a tab for 2D (Esc returns) · double-click the background to reset' : 'Drag a table to move it · drag background to move · wheel to zoom · click a table to select it',
    start: () => () => {},
  },
  keyboard: {
    label: 'Keyboard',
    hint: () => 'Open "Key map" to see or change every key.',
    start(g) {
      const down = new Set();
      const kd = e => {
        if (g.capturing || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = keyName(e), hits = ACTIONS.filter(a => (g.keymap.keyboard[a.id] || []).includes(k));
        if (!hits.length) return; e.preventDefault();
        hits.forEach(a => { if (a.kind === 'analog') down.add(k); else if (a.kind === 'repeat' || !e.repeat) DO[a.id](g); });
      };
      const ku = e => down.delete(keyName(e)), clear = () => down.clear();
      addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', clear);
      const stopTick = g.tick(dt => {
        if (g.capturing) return false;
        const v = {px: 0, py: 0, rx: 0, z: 0};
        ACTIONS.forEach(a => { if (a.kind === 'analog' && (g.keymap.keyboard[a.id] || []).some(k => down.has(k))) v[ANALOG[a.id][0]] += ANALOG[a.id][1]; });
        return g.nav(dt, v);
      });
      return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', clear); stopTick(); };
    },
  },
  gamepad: {
    label: 'Game controller (EasySMX / Xbox-style)',
    hint: () => 'Open "Key map" to see or change every button and stick.',
    start(g) {
      const held = {}; let label = null;
      const dz = v => { const D = g.keymap.settings.deadzone ?? .15; return Math.abs(v) < D ? 0 : Math.sign(v) * (Math.abs(v) - D) / (1 - D); };
      let lastIdx = null;
      const pad = () => { // the pad being touched wins; otherwise the last one used; otherwise a standard-mapped one
        const l = connectedPads(), busy = l.find(padBusy); if (busy) lastIdx = busy.index;
        return busy || l.find(p => p.index === lastIdx) || l.find(p => p.mapping === 'standard') || l[0] || null;
      };
      const status = () => g.cb.status(label ? `Controller connected: ${label}` : 'No controller found. Plug it in (EasySMX: X-input mode) and press any button on it.');
      const onConn = () => { label = null; status(); };
      addEventListener('gamepadconnected', onConn); addEventListener('gamepaddisconnected', onConn);
      status();
      const value = (p, spec) => {
        let m = /^b(\d+)$/.exec(spec); if (m) return p.buttons[+m[1]]?.value ?? 0;
        m = /^a(\d+)([+-])$/.exec(spec); if (!m) return 0;
        const d = dz(p.axes[+m[1]] ?? 0); return m[2] === '+' ? Math.max(0, d) : Math.max(0, -d);
      };
      // one-shot actions fire once on press; "repeat" ones again every 140 ms after holding 350 ms
      const press = (id, on, fn, repeat) => {
        const t = performance.now(), h = held[id];
        if (!on) { held[id] = null; return; }
        if (!h) { held[id] = {next: t + 350}; fn(); } else if (repeat && t >= h.next) { h.next = t + 140; fn(); }
      };
      const stopTick = g.tick(dt => {
        const p = pad();
        if ((p?.id ?? null) !== label) { label = p?.id ?? null; status(); }
        if (!p || g.capturing) return false;
        const v = {px: 0, py: 0, rx: 0, z: 0};
        ACTIONS.forEach(a => {
          const x = Math.max(0, ...(g.keymap.gamepad[a.id] || []).map(s => value(p, s)));
          if (a.kind === 'analog') v[ANALOG[a.id][0]] += ANALOG[a.id][1] * x; else press(a.id, x > .5, () => DO[a.id](g), a.kind === 'repeat');
        });
        return g.nav(dt, v);
      });
      return () => { removeEventListener('gamepadconnected', onConn); removeEventListener('gamepaddisconnected', onConn); stopTick(); g.cb.status(''); };
    },
  },
};

let G = null; // the graph lives outside Alpine so it is not wrapped in reactive proxies

const SAVE = {
  tags: ['name','color','description'],
  tables: ['name','description','ai_instructions','auto_id','has_timestamps','soft_deletes','tag_ids'],
  fields: ['name','type','length','options','nullable','is_unsigned','is_primary','is_unique','is_indexed','auto_increment','is_hidden','is_fillable','is_searchable','is_title','validation','default','description','ai_instructions'],
  records: ['values'],
  constraints: ['kind','name','columns','expression','ai_instructions'],
  relationships: ['from_table_id','to_table_id','type','fk_name','parent_key','nullable','on_delete','on_update','pivot_table','label','ai_instructions'],
  scenarios: ['name','description','ai_instructions','tag_ids'],
};

function modeler() { return {
  projects: [], pid: '', s: null, tab: 'tags', msg: '', msgErr: false, _t: null,
  tabs: [['tags','0 · Tags'],['tables','1 · Tables & fields'],['rels','2 · Relationships'],['norm','3 · Normalized view'],['ai','4 · AI instructions'],['scen','5 · Scenarios'],['view','6 · View']],
  actions: ['restrict','cascade','set null','no action'],
  ttab: 'fields', aiEdit: null, tableAi: '', rnew: {parent: '', child: ''}, showPaste: false, pasteText: '', pasteReplace: false,
  nt: {name:'', color:'#3b82f6', description:''}, ntable: '', tfind: '', gfind: '', gfi: -1, nscen: '', tid: null, sid: null,
  norm: {tables:[], edges:[]}, normAll: false, normTags: [],
  ai: '', aiSchema: true, aiTests: true, aiTags: [],
  graphOpen: false, ptag: null, gstatus: '', gtagName: '', psel: null, ptab: 'info', ptable: null, pparents: [], pchildren: [], sedge: '', gcontrol: localStorage.getItem('dbm.control2') || 'mouse', gsens: +(localStorage.getItem('dbm.sens') || 1), ginvert: localStorage.getItem('dbm.invert') === '1',
  km: mergeKeymap(null), kmOpen: false, kmTab: 'keyboard', padInfo: '', kmDirty: false, kmLoaded: false, capture: null, // key map
  schemes: Object.entries(CONTROL_SCHEMES).map(([id, c]) => ({id, label: c.label})), gmode: '3d', garr: '', arrUndo: null, g2d: false, g2dSaved: [], gnorm: false, gcols: true, gtags: [], gscen: 0, gstep: -1, ginfo: '',

  /* ---------- plumbing ---------- */
  get canEdit() { return (this.s?.access ?? 'edit') === 'edit'; },
  get canNotes() { return (this.s?.access ?? 'edit') !== 'read_only'; },
  async saveNotes(t) { try { await this.call('PUT', this.p(`/tables/${t.id}/notes`), {notes: t.notes}); this.flash('Notes saved'); } catch (e) { this.flash(e.message, true); await this.reload(); } },
  async call(method, path, body) {
    const r = await fetch(DBM.base + path, { method, credentials: 'same-origin',
      headers: {'Accept':'application/json','Content-Type':'application/json','X-CSRF-TOKEN': document.querySelector('meta[name=csrf-token]').content},
      body: body ? JSON.stringify(body) : undefined });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.errors ? Object.values(j.errors).flat().join(' ') : (j.message || 'Error ' + r.status));
    return j;
  },
  flash(m, err = false) { this.msg = m; this.msgErr = err; clearTimeout(this._t); this._t = setTimeout(() => this.msg = '', err ? 6000 : 1500); },
  p(path) { return `/projects/${this.pid}${path}`; },
  /** Save the open database, or all of them, to a .json file. */
  async saveFile(all) {
    try {
      const data = await this.call('GET', '/export' + (all ? '' : '?project=' + this.pid));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], {type: 'application/json'}));
      const name = all ? 'all-databases' : this.s.project.name.replace(/\W+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'database';
      a.download = `${name}-${new Date().toISOString().slice(0, 10)}.db-modeler.json`; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { this.flash(e.message, true); }
  },
  /** Load a saved file: it is added as new database(s), then the first one is opened. */
  async loadFile(ev) {
    const file = ev.target.files[0]; ev.target.value = ''; if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return this.flash('That file is not readable JSON. Choose a file made with "Save to file".', true); }
    try {
      const r = await this.call('POST', '/import', data);
      await this.loadProjects(); this.pid = r.projects[0].id; await this.loadProject();
      this.flash('Loaded ' + r.projects.map(p => `${p.name} (${p.tables} tables)`).join(', '));
    } catch (e) { this.flash(e.message, true); }
  },
  async init() {
    await this.loadProjects();
    const last = +localStorage.getItem('dbm.pid');
    if (last && this.projects.some(p => p.id === last)) { this.pid = last; await this.loadProject(); }
  },
  async loadProjects() { this.projects = await this.call('GET', '/projects'); },
  async loadProject() {
    if (!this.pid) { this.s = null; return; }
    localStorage.setItem('dbm.pid', this.pid);
    await this.reload();
    this.tid = this.s.tables[0]?.id ?? null; this.sid = this.s.scenarios[0]?.id ?? null;
    this.normTags = []; this.aiTags = []; this.gtags = []; this.g2d = false; this.gmode = '3d'; this.gscen = 0; this.gstep = -1;
  },
  async reload() {
    const open = new Set((this.s?.tables || []).flatMap(t => t.fields.filter(f => f._open).map(f => f.id)));
    const s = await this.call('GET', this.p('/state'));
    s.tables.forEach(t => { t.fields.forEach(f => f._open = open.has(f.id)); t.records.forEach(r => { if (Array.isArray(r.values)) r.values = {}; }); });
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
    await this.call('DELETE', this.p('')); this.pid = ''; this.s = null; localStorage.removeItem('dbm.pid'); await this.loadProjects();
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
  /* ---------- table editor: AI icon editor, indexes, default records, parents & children ---------- */
  openAi(kind, obj, title) { this.aiEdit = {kind, obj, title}; },
  async closeAi() { const e = this.aiEdit; if (!e) return; this.aiEdit = null; if (this.canEdit) await this.save(e.kind, e.obj); },
  fieldsOf(id) { return this.s.tables.find(t => t.id === id)?.fields ?? []; },
  /** Every column the table has or will get: the id, its fields, foreign keys from its parents, timestamps. */
  tcols() {
    const t = this.table; if (!t) return []; const n = [];
    if (t.auto_id && !t.fields.some(f => f.is_primary)) n.push('id');
    t.fields.forEach(f => n.push(f.name));
    this.s.relationships.filter(r => r.to_table_id === t.id && r.type !== 'many_to_many').forEach(r => { const k = r.fk_name || this.fkDefault(r); if (!n.includes(k)) n.push(k); });
    if (t.has_timestamps) n.push('created_at', 'updated_at'); if (t.soft_deletes) n.push('deleted_at');
    return n;
  },
  derivedIdx() {
    const t = this.table, out = [];
    t.fields.forEach(f => { [['is_primary', 'primary'], ['is_unique', 'unique'], ['is_indexed', 'index']].forEach(([k, kind]) => { if (f[k]) out.push({key: kind + f.id, kind, cols: f.name}); }); });
    this.s.relationships.filter(r => r.to_table_id === t.id && r.type !== 'many_to_many').forEach(r => out.push({key: 'fk' + r.id, kind: 'index (foreign key)', cols: r.fk_name || this.fkDefault(r)}));
    return out;
  },
  async addIdxCol(c, ev) { const v = ev.target.value; ev.target.value = ''; if (!v) return; c.columns = [...(c.columns || []), v]; await this.save('constraints', c); },
  async rmIdxCol(c, col) { c.columns = (c.columns || []).filter(x => x !== col); await this.save('constraints', c); },
  async moveIdxCol(c, i, d) { const a = [...c.columns]; [a[i], a[i + d]] = [a[i + d], a[i]]; c.columns = a; await this.save('constraints', c); },
  reccols() { // the table's columns (no timestamps), plus any other column already used by a record
    const base = this.tcols().filter(n => !['created_at', 'updated_at', 'deleted_at'].includes(n));
    const extra = new Set(); this.table.records.forEach(r => Object.keys(r.values).forEach(k => { if (!base.includes(k)) extra.add(k); }));
    return [...base, ...extra];
  },
  async addRecord() { await this.create('records', {table_id: this.table.id, values: {}}); },
  async saveRecord(r) { try { await this.call('PUT', this.p(`/records/${r.id}`), {values: r.values}); this.flash('Saved'); } catch (e) { this.flash(e.message, true); await this.reload(); } },
  async importPaste() {
    const rows = this.parseTable(this.pasteText); if (rows.length < 2) return this.flash('Paste at least a header line and one row.', true);
    const head = rows[0].map(h => h.trim()), data = rows.slice(1).filter(r => r.some(c => c.trim() !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]).filter(([h]) => h)));
    try { await this.call('POST', this.p(`/tables/${this.table.id}/records/import`), {rows: data, replace: this.pasteReplace}); this.pasteText = ''; this.showPaste = false; await this.reload(); this.flash(data.length + ' records added'); }
    catch (e) { this.flash(e.message, true); }
  },
  parseTable(text) { // tab- or comma-separated, with "quoted, values"
    const delim = text.includes('\t') ? '\t' : ',', rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true; else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  },
  relGroups() {
    const id = this.table.id, rs = this.s.relationships;
    return [{side: 'parent', title: 'Parents — tables this table points at', rels: rs.filter(r => r.to_table_id === id), empty: 'No parents yet.'},
            {side: 'child', title: 'Children — tables that point at this table', rels: rs.filter(r => r.from_table_id === id), empty: 'No children yet.'}];
  },
  async addRelation(side) {
    let other = this.rnew[side]; if (!other) return;
    if (other === '__new__') {
      const name = prompt('Name of the new table:'); if (!name) return;
      const t = await this.create('tables', {name, tag_ids: [...this.table.tag_ids]}); if (!t) return; other = t.id;
    }
    other = +other; const me = this.table.id;
    const r = await this.create('relationships', {from_table_id: side === 'parent' ? other : me, to_table_id: side === 'parent' ? me : other, type: 'one_to_many', on_delete: 'restrict', on_update: 'cascade'});
    if (r) this.rnew[side] = '';
  },
  async loadTableAi(id) {
    try { const r = await this.call('GET', this.p(`/tables/${id}/instructions`)); if (this.table?.id === id) this.tableAi = r.markdown; } catch (e) { this.flash(e.message, true); }
  },
  async copyTableAi() { try { await navigator.clipboard.writeText(this.tableAi); } catch { document.querySelector('textarea.md').select(); document.execCommand('copy'); } this.flash('Copied'); },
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
    if (!this._esc) { this._esc = e => this.onEscape(e); addEventListener('keydown', this._esc); addEventListener('keydown', e => this.zKey(e)); }
    this.graphOpen = true; this.gfind = ''; this.gfi = -1; this.g2d = false; this.gmode = '3d'; if (scenId) { this.gscen = scenId; this.gstep = 0; }
    await this.$nextTick();
    if (!G) G = new Graph(this.$refs.cv, this.$refs.stage, { select: x => this.onSelect(x), tagClick: id => this.selectTagClick(id), tagTo2d: id => this.tagTo2d(id), flatDone: () => this.set2d(true), moved: n => this.persistPos([n]), movedMany: ns => this.persistPos(ns), tag2d: d => this.tag2d(d), status: t => this.gstatus = t, action: a => this.gaction(a) });
    if (!this.kmLoaded) await this.loadKm();
    this.setControl(); G.resize(); await this.graphData(); G.resetSession(); // opening the graph always starts fresh
    this.scenFocus();
    try { await this.$refs.graphBox.requestFullscreen?.(); navigator.keyboard?.lock?.(['Escape']).catch(() => {}); } catch {} // with Escape locked, it reaches the page; hold it to leave full screen
  },
  /** < and > slide the selected tag's plane left and right (X), out of the line the planes are stacked on; [ and ] move it up and down (Y).
   *  Any control scheme, except that the keyboard scheme already uses [ and ] to focus the previous / next tag. */
  zKey(e) {
    if (!this.graphOpen || !G || G.capturing || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key; if (!'<>[]'.includes(k) || k.length !== 1) return;
    if ('[]'.includes(k) && G.scheme === 'keyboard') return;
    e.preventDefault(); G.moveTag('<>'.includes(k) ? 'x' : 'y', k === '>' || k === ']' ? 1 : -1);
  },
  closeGraph() { G?.stopPulse(); navigator.keyboard?.unlock?.(); this.graphOpen = false; this.kmOpen = false; this.stopCapture(); G?.setControl(null); if (document.fullscreenElement) document.exitFullscreen(); },
  toggleFull() { document.fullscreenElement ? document.exitFullscreen() : this.$refs.graphBox.requestFullscreen?.(); },
  async graphData() {
    let nodes, edges;
    const pos = id => this.s.tables.find(t => t.id === id);
    if (this.gnorm) {
      const n = await this.call('GET', this.p('/normalized' + (this.gcols ? '?all=1' : '')));
      nodes = n.tables.map(t => ({id: t.id, name: t.name, tags: t.tag_ids, junction: !!t.virtual, rel: t.relationship_id,
        cols: this.gcols ? t.columns.map(c => ({name: c.name, key: c.key})) : [], x: pos(t.id)?.pos_x ?? null, y: pos(t.id)?.pos_y ?? null, z: pos(t.id)?.pos_z ?? null}));
      edges = n.edges.map(e => ({a: e.from, b: e.to, parent: e.to, child: e.from, m2m: false, arrowB: true, text: `${n.tables.find(t => t.id === e.from)?.name}.${e.column} → ${e.references}`}));
      nodes.filter(x => x.junction).forEach(j => { const r = this.s.relationships.find(r => r.id === j.rel); j.ends = [r.from_table_id, r.to_table_id]; });
    } else {
      nodes = this.s.tables.map(t => ({id: t.id, name: t.name, tags: t.tag_ids, cols: this.gcols ? this.fieldCols(t) : [], x: t.pos_x ?? null, y: t.pos_y ?? null, z: t.pos_z ?? null}));
      edges = this.s.relationships.map(r => ({a: r.from_table_id, b: r.to_table_id, parent: r.from_table_id, child: r.to_table_id, m2m: r.type === 'many_to_many', arrowB: r.type !== 'one_to_one', arrowA: r.type === 'many_to_many', text: this.relText(r)}));
    }
    G.setData(nodes, edges, this.s.tags);
    this.persistPos(G.layout(false)); if (G.fitted) G.fit(); this.redraw();
  },
  fieldCols(t) { const c = t.auto_id && !t.fields.some(f => f.is_primary) ? [{name: 'id', key: 'PK'}] : []; return c.concat(t.fields.map(f => ({name: f.name, key: f.is_primary ? 'PK' : ''}))); },
  persistPos(nodes) {
    if (!this.canEdit) return; // read-only profiles look at the layout but do not save it
    const rows = nodes.filter(n => typeof n.id === 'number').map(n => {
      const t = this.s.tables.find(t => t.id === n.id); if (!t) return null;
      t.pos_x = Math.round(n.x); t.pos_y = Math.round(n.y); t.pos_z = n.z == null ? null : Math.round(n.z); return {id: t.id, x: t.pos_x, y: t.pos_y, z: t.pos_z};
    }).filter(Boolean);
    if (rows.length) this.call('POST', this.p('/positions'), {positions: rows}).catch(() => {});
  },
  relayout() { this.arrUndo = this.snapshotPos(G.nodes); G.nodes.forEach(n => n.z = null); this.persistPos(G.layout(true)); this.redraw(); },
  /** Arrangement wizards (see arrange.js): they work on the tables of the current view and never leave two touching. */
  /** [dim, kinds] for the two groups of the picker. The 2D view only offers the flat ones: depth would stack tables on top of each other there. */
  arrangeGroups() { const all = Object.entries(Arrange.KINDS), flat = all.filter(([, k]) => !k.dim), deep = all.filter(([, k]) => k.dim); return this.g2d ? [['2D', flat]] : [['2D layouts (one flat plane)', flat], ['3D layouts (one plane per tag)', deep]]; },
  snapshotPos(nodes) { return nodes.map(n => ({id: n.id, x: n.x, y: n.y, z: n.z ?? null})); },
  arrange(kind) {
    if (!kind || !G) return;
    if (!this.canEdit) return this.flash('Your access is read only, so the layout cannot be changed.', true);
    const view = G.nodes.filter(n => G.isVis(n)); if (!view.length) return this.flash('There are no tables in this view to arrange.', true);
    const pos = Arrange.arrange(kind, view.map(n => ({id: n.id, name: n.name, w: n.w, h: n.h, x: n.x, y: n.y, tags: n.tags})),
      G.edges.map(e => ({parent: e.parent, child: e.child, m2m: e.m2m})), {tagOrder: this.s.tags.map(t => t.id), focusTags: [...G.filter]});
    this.arrUndo = this.snapshotPos(view);
    view.forEach(n => { const p = pos.get(n.id); n.x = p.x; n.y = p.y; n.z = p.z ?? null; });
    this.persistPos(view); G.dirty = true; G.fit(); this.redraw(); // fit: the arranged view is centred and face-on, never on edge
    this.gstatus = `${Arrange.KINDS[kind].label}${Arrange.KINDS[kind].dim ? ' (3D)' : ''}: ${view.length} tables arranged.`;
  },
  undoArrange() {
    if (!this.arrUndo) return; const rows = this.arrUndo; this.arrUndo = null;
    rows.forEach(r => { const n = G.byId.get(r.id); if (n) { n.x = r.x; n.y = r.y; n.z = r.z ?? null; } });
    this.persistPos(rows.map(r => G.byId.get(r.id)).filter(Boolean)); G.dirty = true; G.fit(); this.redraw(); this.gstatus = 'Arrangement undone.';
  },
  /* ---------- key map ---------- */
  kmGroups() { const out = []; ACTIONS.forEach(a => { let g = out.find(x => x.name === a.group); if (!g) out.push(g = {name: a.group, actions: []}); g.actions.push(a); }); return out; },
  inputLabel(sch, spec) { return inputLabel(sch, spec); },
  applyKm() { if (G) G.keymap = clone(this.km); },
  async loadKm() {
    try { this.km = mergeKeymap(await this.call('GET', '/keymap')); } catch { this.km = mergeKeymap(null); }
    this.kmLoaded = true; this.kmDirty = false; this.applyKm();
  },
  async saveKm() { try { await this.call('PUT', '/keymap', this.km); this.kmDirty = false; this.flash('Key map saved to your profile'); } catch (e) { this.flash(e.message, true); } },
  exportKm() {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(this.km, null, 2)], {type: 'application/json'}));
    a.download = 'db-modeler-keymap.json'; a.click();
  },
  importKm(ev) {
    const f = ev.target.files[0]; if (!f) return; const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result); if (!j || typeof j !== 'object' || !j.keyboard || !j.gamepad) throw new Error('it has no keyboard / gamepad section');
        this.km = mergeKeymap(j); this.kmDirty = true; this.applyKm(); this.flash('Key map loaded. Press "Save to my profile" to keep it.');
      } catch (e) { this.flash('That file is not a key map: ' + e.message, true); }
      ev.target.value = '';
    };
    r.readAsText(f);
  },
  resetKm(sch) { this.km[sch] = clone(DEFAULT_KEYMAP[sch]); if (sch === 'gamepad') this.km.settings.deadzone = DEFAULT_KEYMAP.settings.deadzone; this.kmDirty = true; this.applyKm(); },
  unbind(sch, id, spec) { this.km[sch][id] = (this.km[sch][id] || []).filter(x => x !== spec); this.kmDirty = true; this.applyKm(); },
  bind(sch, id, spec, mode) {
    let took = null; // an input does one thing: take it away from whatever else used it
    ACTIONS.forEach(a => { if (a.id !== id && (this.km[sch][a.id] || []).includes(spec)) { this.km[sch][a.id] = this.km[sch][a.id].filter(x => x !== spec); took = a.label; } });
    const cur = this.km[sch][id] || [];
    this.km[sch][id] = mode === 'replace' ? [spec] : (cur.includes(spec) ? cur : [...cur, spec].slice(0, 8));
    this.kmDirty = true; this.applyKm();
    if (took) this.flash(`${inputLabel(sch, spec)} used to be "${took}"; it now does this instead.`);
  },
  startCapture(scheme, action, mode) {
    this.stopCapture(); this.capture = {scheme, action, mode}; if (G) G.capturing = true;
    this._kd = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.stopCapture(); return; }
      if (scheme !== 'keyboard' || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation(); this.bind('keyboard', action, keyName(e), mode); this.stopCapture();
    };
    addEventListener('keydown', this._kd, true);
    if (scheme === 'gamepad') {
      const active = () => { const all = new Set(); connectedPads().forEach(p => padSpecs(p).forEach(x => all.add(x))); return all; }; // any connected controller
      let held = active();
      const loop = () => {
        if (!this.capture) return;
        const now = active(); held = new Set([...held].filter(x => now.has(x))); // ignore what was already held when we started
        const fresh = [...now].find(x => !held.has(x));
        if (fresh) { this.bind('gamepad', action, fresh, mode); this.stopCapture(); return; }
        this._cap = requestAnimationFrame(loop);
      };
      this._cap = requestAnimationFrame(loop);
    }
  },
  /** Shows what the browser sees (controllers, buttons held) while the Key map's Controller tab is open. */
  watchPads() {
    cancelAnimationFrame(this._watch);
    const f = () => {
      if (!(this.graphOpen && this.kmOpen && this.kmTab === 'gamepad')) { this._watch = 0; return; }
      let t;
      if (!navigator.getGamepads) t = 'This page cannot use controllers: the browser only allows it on https:// or localhost.';
      else {
        const ps = connectedPads();
        t = ps.length
          ? ps.map(p => `${p.id.slice(0, 60)} (${p.mapping === 'standard' ? 'standard layout' : 'non-standard layout'})`).join('  |  ') + (ps.some(padBusy) ? '  ·  pressing: ' + [...new Set(ps.flatMap(p => [...padSpecs(p)]))].map(x => inputLabel('gamepad', x)).join(', ') : '  ·  press a button to test')
          : 'No controller detected yet. Press any button on it while this page is in front (browsers hide a controller until then). EasySMX: set it to X-input mode.';
      }
      if (t !== this.padInfo) this.padInfo = t;
      this._watch = requestAnimationFrame(f);
    };
    f();
  },
  stopCapture() {
    if (this._kd) { removeEventListener('keydown', this._kd, true); this._kd = null; }
    cancelAnimationFrame(this._cap); this.capture = null; if (G) G.capturing = false;
  },
  setControl() {
    if (!CONTROL_SCHEMES[this.gcontrol]) this.gcontrol = 'mouse';
    localStorage.setItem('dbm.control2', this.gcontrol); localStorage.setItem('dbm.sens', this.gsens); localStorage.setItem('dbm.invert', this.ginvert ? '1' : '0');
    G.opts = {sens: +this.gsens, invert: this.ginvert}; G.setControl(this.gcontrol);
  },
  controlHint() { return CONTROL_SCHEMES[this.gcontrol]?.hint(this.gmode) || ''; },
  gaction(a) {
    if (a === 'reset') { G.resetView(); G.draw(); }
    else if (a === 'rot-') G.rotate(-.2); else if (a === 'rot+') G.rotate(.2);
    else if (a === 'toggle') this.set2d(!this.g2d);
    else if (this.gscenObj()) this.stepTo(this.gstep + (a === 'next' ? 1 : -1));
  },
  /** 2D view of the current tag; unchecking goes back to the 3D view with the previous tag filter. */
  set2d(on) {
    if (on === this.g2d) return;
    if (on) {
      const id = G.curTag ?? this.gtags[0] ?? this.s.tags[0]?.id;
      if (id == null) { this.flash('Add a tag first: the 2D view shows one tag.', true); return; }
      this.g2dSaved = [...this.gtags]; this.gtags = [id]; G.curTag = id;
    } else this.gtags = this.g2dSaved;
    this.g2d = on; this.setMode(on ? '2d' : '3d');
  },
  /** ◀ ▶ next to the filter pills: show one tag at a time; after the last one everything is shown again. */
  stepFilter(d) {
    const ids = [null, ...this.s.tags.map(t => t.id)];
    const k = this.gtags.length === 1 ? ids.indexOf(this.gtags[0]) : 0;
    const id = ids[(k + d + ids.length) % ids.length];
    if (this.g2d && id == null) return this.stepFilter(d + (d > 0 ? 1 : -1)); // the 2D view always shows one tag
    this.gtags = id == null ? [] : [id]; G.curTag = id; G.sel = G.selEdge = null; this.redraw();
  },
  /** Previous / next tag while in the 2D view. */
  tag2d(d) {
    const ids = this.s.tags.map(t => t.id); if (!ids.length) return;
    const k = ids.indexOf(this.gtags[0]); const id = ids[((k < 0 ? 0 : k) + d + ids.length) % ids.length];
    this.gtags = [id]; G.curTag = id; G.sel = G.selEdge = null; this.redraw();
  },
  setMode(m) { const was = this.gmode; this.gmode = m; this.redraw(); if (was !== m) G.resetSession(); }, // leaving or entering 3D starts fresh
  gscenObj() { return this.s.scenarios.find(x => x.id === this.gscen); },
  stepTo(i) { this.gstep = Math.max(-1, Math.min(this.gscenObj().steps.length - 1, i)); this.redraw(); this.scenFocus(); },
  /** Tables whose name contains the text, ignoring case; a space matches the underscore. */
  matching(q) {
    const k = String(q || '').trim().toLowerCase().replace(/\s+/g, '_'); if (!k) return this.s?.tables || [];
    return this.s.tables.filter(t => t.name.toLowerCase().includes(k));
  },
  found() { return this.gfind.trim() ? this.matching(this.gfind) : []; },
  /** Typing in the View's search box: the matches stand out and the view slides to them. */
  findTables() { this.gfi = -1; this.redraw(); if (this.found().length) G?.focusHl(); },
  /** Enter / Shift+Enter: go to the next / previous match. */
  findNext(d) { const n = this.found().length; if (!n) return; this.gfi = this.gfi < 0 ? (d > 0 ? 0 : n - 1) : (this.gfi + d + n) % n; this.showFound(this.found()[this.gfi].id); },
  showFound(id) {
    if (this.g2d && !G.inst.some(i => i.n.id === id)) { // the 2D view shows one tag: switch to one that has the table
      const tag = this.s.tables.find(t => t.id === id)?.tag_ids[0];
      if (tag == null) this.set2d(false); else { this.gtags = [tag]; G.curTag = tag; this.redraw(); }
    }
    this.goto(id);
  },
  clearFind() { this.gfind = ''; this.gfi = -1; this.redraw(); },
  hlSet() {
    const hits = this.found(); if (hits.length) return new Set(hits.map(t => t.id)); // a search takes the highlight over from a scenario
    const sc = this.gscenObj(); if (!sc) return null;
    const steps = this.gstep < 0 ? sc.steps : [sc.steps[this.gstep]];
    const ids = new Set(steps.flatMap(st => st.tables.map(t => t.id)));
    G.nodes.filter(n => n.junction && n.ends.every(e => ids.has(e))).forEach(n => ids.add(n.id));
    return ids;
  },
  redraw() { if (G) { G.fx = this.fxList(); G.setView(this.gmode, this.gtags, this.hlSet()); if (G.fitted) G.fit(); G.draw(); G.pruneSelection(); } },
  /** Every scenario step that involves the selected table: what it has to be able to do. */
  tscen(tid) {
    const id = tid ?? this.psel?.id; if (id == null) return [];
    return this.s.scenarios.map(sc => ({id: sc.id, name: sc.name, steps: sc.steps.map((st, i) => ({i, title: st.title, description: st.description, effect: st.tables.find(t => t.id === id)?.effect || '', has: st.tables.some(t => t.id === id)})).filter(x => x.has)})).filter(sc => sc.steps.length);
  },
  tscenCount(tid) { return this.tscen(tid).reduce((n, sc) => n + sc.steps.length, 0); },
  /** Play one step of a scenario from the table's Scenarios tab: highlight, animate, and keep the table selected. */
  playStep(scId, i) { this.gscen = scId; this.gstep = i; this.redraw(); this.scenFocus(); },
  startScenario() { this.gstep = this.gscen ? 0 : -1; this.redraw(); this.scenFocus(); },
  stopScenario() { this.gscen = 0; this.gstep = -1; this.redraw(); },
  /** Slide the view to the tables of the current step. */
  scenFocus() { if (G && this.gscen) G.focusHl(); },
  /** What is said about each table in the current step, in order: the highlighted tables loop through it. */
  fxList() {
    const sc = this.gscenObj(); if (!sc || this.gstep < 0 || this.found().length) return [];
    return sc.steps[this.gstep].tables.map(t => ({id: t.id, text: t.effect || ''}));
  },
  gnote() {
    const sc = this.gscenObj(); if (!sc) return '';
    if (this.gstep < 0) return `<p>${esc(sc.description)}</p><p><i>All ${sc.steps.length} steps highlighted. Use ▶ to walk through them.</i></p>`;
    const st = sc.steps[this.gstep];
    return `<b>${esc(st.title)}</b><p>${esc(st.description)}</p><ul>` +
      st.tables.map(t => `<li class="${t.id === this.psel?.id ? 'me' : ''}"><b>${esc(this.tname(t.id))}</b>${t.effect ? ': ' + esc(t.effect) : ''}</li>`).join('') + '</ul>';
  },
  tagFocus(d) { G?.focusTag(d); },
  /** Numbers about the whole design, for the side panel when nothing is selected. */
  dbStats() {
    const s = this.s, T = s.tables, R = s.relationships, pct = (a, b) => b ? Math.round(100 * a / b) : 0;
    const fields = T.reduce((n, t) => n + t.fields.length, 0), deg = new Map(T.map(t => [t.id, 0]));
    R.forEach(r => { deg.set(r.from_table_id, (deg.get(r.from_table_id) || 0) + 1); deg.set(r.to_table_id, (deg.get(r.to_table_id) || 0) + 1); });
    const parents = new Set(R.filter(r => r.type !== 'many_to_many').map(r => r.to_table_id));
    const byType = ty => R.filter(r => r.type === ty).length;
    const aiF = T.reduce((n, t) => n + t.fields.filter(f => f.ai_instructions).length, 0);
    return {
      rows: [['tables', T.length], ['fields', fields], ['relationships', R.length], ['indexes & constraints', T.reduce((n, t) => n + t.constraints.length, 0)],
             ['tags', s.tags.length], ['scenarios', s.scenarios.length], ['default records', T.reduce((n, t) => n + t.records.length, 0)],
             ['top-level tables (no parents)', T.filter(t => !parents.has(t.id)).length], ['one-to-many', byType('one_to_many')], ['one-to-one', byType('one_to_one')], ['many-to-many', byType('many_to_many')]],
      cover: [['Tables with a description', pct(T.filter(t => t.description).length, T.length)], ['Tables with AI instructions', pct(T.filter(t => t.ai_instructions).length, T.length)],
              ['Fields with AI instructions', pct(aiF, fields)], ['Tables used in a scenario', pct(new Set(s.scenarios.flatMap(c => c.steps.flatMap(st => st.tables.map(x => x.id)))).size, T.length)]],
      tags: s.tags.map(g => ({id: g.id, name: g.name, color: g.color, n: T.filter(t => t.tag_ids.includes(g.id)).length})),
      busy: [...T].sort((a, b) => deg.get(b.id) - deg.get(a.id)).filter(t => deg.get(t.id) > 0).slice(0, 5).map(t => ({id: t.id, name: t.name, n: deg.get(t.id)})),
      loose: T.filter(t => !deg.get(t.id)).slice(0, 12).map(t => ({id: t.id, name: t.name})),
    };
  },
  /** Numbers about one tag. */
  tagStats(id) {
    const s = this.s, T = s.tables.filter(t => t.tag_ids.includes(id)), ids = new Set(T.map(t => t.id));
    const inside = s.relationships.filter(r => ids.has(r.from_table_id) && ids.has(r.to_table_id));
    const cross = s.relationships.filter(r => ids.has(r.from_table_id) !== ids.has(r.to_table_id)), other = new Map();
    cross.forEach(r => { const o = s.tables.find(t => t.id === (ids.has(r.from_table_id) ? r.to_table_id : r.from_table_id)); (o?.tag_ids || []).filter(g => g !== id).forEach(g => other.set(g, (other.get(g) || 0) + 1)); });
    const sc = s.scenarios.filter(c => c.tag_ids.includes(id));
    return {
      rows: [['tables', T.length], ['fields', T.reduce((n, t) => n + t.fields.length, 0)], ['relationships inside', inside.length], ['relationships to other tags', cross.length],
             ['indexes & constraints', T.reduce((n, t) => n + t.constraints.length, 0)], ['default records', T.reduce((n, t) => n + t.records.length, 0)], ['scenarios', sc.length],
             ['tables also in other tags', T.filter(t => t.tag_ids.length > 1).length]],
      tables: T.map(t => ({id: t.id, name: t.name, info: t.fields.length + ' fields' + (t.ai_instructions ? ' · AI' : '')})),
      links: [...other].map(([g, n]) => { const x = s.tags.find(t => t.id === g); return {id: g, name: x?.name || '?', color: x?.color || '#64748b', n}; }).sort((a, b) => b.n - a.n),
      scen: sc.map(c => ({id: c.id, name: c.name, steps: c.steps.length})),
    };
  },
  onSelect({node, edge, tag}) {
    this.ptag = tag ? this.s.tags.find(t => t.id === tag.id) || tag : null; this.gtagName = tag?.name || ''; this.sedge = edge?.text || '';
    if (!node) { this.psel = null; this.ptable = null; this.pparents = []; this.pchildren = []; return; }
    if (this.psel?.id !== node.id) this.ptab = 'info'; // a different table: back to the first tab
    this.psel = {id: node.id, name: node.name, tags: [...node.tags], junction: !!node.junction};
    this.ptable = this.s.tables.find(t => t.id === node.id) || null;
    const item = (e, other, kind) => { const o = G.byId.get(other); return {id: other, name: o?.name ?? '?', tags: o?.tags ?? [], text: e.text, kind}; };
    this.pparents = G.edges.filter(e => e.child === node.id && !e.m2m).map(e => item(e, e.parent, ''));
    this.pchildren = G.edges.filter(e => e.parent === node.id && !e.m2m).map(e => item(e, e.child, ''))
      .concat(G.edges.filter(e => e.m2m && (e.parent === node.id || e.child === node.id)).map(e => item(e, e.parent === node.id ? e.child : e.parent, 'many-to-many')));
  },
  tagName(id) { return this.s.tags.find(g => g.id === id)?.name ?? '?'; },
  fieldFlags(f) { return [f.is_primary && 'PK', f.is_unique && 'UNIQUE', f.is_indexed && 'INDEX', f.nullable && 'NULL'].filter(Boolean).join(' '); },
  fieldType(f) { return f.type + (f.length ? '(' + f.length + ')' : '') + (f.type === 'enum' && f.options ? ' [' + f.options + ']' : ''); },
  /** Clicking a tag (a chip or a layer caption) filters the graph to it, or removes that filter. */
  /** Click on a tag (layer tab or chip): it becomes the selected tag, which the 2D view then shows. No camera change. */
  /** Shift-click on a tag tab: select it, turn the structure face-on, then continue into the 2D view. */
  tagTo2d(id) { if (this.g2d) return; G.curTag = id; G.sel = G.selEdge = null; G.changed(); G.spinFlat(); },
  /** Escape: leave the 2D view, else drop the selection. */
  onEscape(e) {
    if (e.key !== 'Escape' || !this.graphOpen || this.capture || this.aiEdit || this.kmOpen) return;
    if (this.gfind) { e.preventDefault(); this.clearFind(); }
    else if (this.g2d) { e.preventDefault(); this.set2d(false); } else if (this.gscen) this.stopScenario();
    else if (G.sel != null || G.curTag != null || G.selEdge != null) { G.sel = G.selEdge = G.curTag = null; G.changed(); }
  },
  selectTagClick(id) {
    if (this.g2d) { this.gtags = [id]; G.curTag = id; G.sel = G.selEdge = null; this.redraw(); return; } // 2D always shows exactly one tag
    G.selectTag(id);
  },
  toggleTagFilter(id) { this.toggleIn(this.gtags, id); this.redraw(); G?.pruneSelection(); },
  deselectTag() { if (G && G.curTag != null) G.selectTag(G.curTag); },
  clearSel() { G?.selectNode(null, false); },
  goto(id) { // Parents / Children links: select that table and bring it to the middle
    if (!G.inst.some(i => i.n.id === id)) { this.gtags = []; this.redraw(); } // hidden by the filter: show everything again
    G.selectNode(id, false); G.centerOn(id);
  },
}; }

/* ======================= canvas graph ======================= */
const YAW0 = Math.PI / 2; // default: seen from the side, so the tag layers (planes) are on edge and the middle one is a line
const VOLYAW = .6;     // 3D arrangements (one plane per tag) start at an angle, so the planes can be told apart; flat ones are seen face-on
const PITCH = 0;       // fixed: always look straight at the tables, never down or up
const ZSTEP = 50;      // one press of < > (sideways) or [ ] (up / down) moves the selected tag's plane this far (planes of a 3D arrangement are 400 apart in depth)
const GAP = 300;       // distance between tag layers in 3D
const SEL = '#22d3ee', REL = '#facc15';
class Graph {
  constructor(cv, stage, cb) {
    this.cv = cv; this.stage = stage; this.cb = cb; this.ctx = cv.getContext('2d');
    this.nodes = []; this.edges = []; this.tags = []; this.mode = '2d'; this.filter = []; this.hl = null; this.fx = []; this.pt = 0; this.byId = new Map();
    this.c2 = {zoom: .85, px: 0, py: 0}; this.c3 = {yaw: YAW0, pitch: PITCH, zoom: .8, px: 0, py: 0};
    this.W = 800; this.H = 600; this.inst = []; this.layers = [];
    this.caps = []; // clickable layer captions drawn in 3D: {x, y, w, h, tag}
    this.sel = null; this.selEdge = null; this.curTag = null; // selected table id, selected relationship index, focused tag id
    this.scheme = 'mouse'; this.opts = {sens: 1}; this.tickers = new Set(); this.stopScheme = null;
    this.keymap = clone(DEFAULT_KEYMAP); this.capturing = false; this.fitted = true; // fitted: the view is still the untouched default, so it re-fits when the window resizes
    new ResizeObserver(() => { this.resize(); if (this.fitted) this.fit(); this.draw(); }).observe(stage);
    this.bind();
  }
  get mouseCam() { return this.mode === '2d' || this.scheme === 'mouse'; }
  get cam() { return this.mode === '3d' ? this.c3 : this.c2; }
  setControl(id) {
    this.stopScheme?.(); this.stopScheme = null; this.scheme = id || 'mouse';
    if (id) this.stopScheme = CONTROL_SCHEMES[id]?.start(this) || null;
  }
  /** Zoom limits follow the size of the scene: you can always back away well past the fit-everything view. */
  clampZoom(z) { return Math.max(Math.max(.01, Math.min(.15, (this.fitZoom || .15) * .4)), Math.min(4, z)); }
  /** Back to the starting view: centred on every axis and far enough back to see all tables. */
  resetView() { this.stopGlide(); this.fit(); }
  /** Start fresh, as if the graph had just been opened: default view, nothing selected, no tag focused. */
  resetSession() { this.stopGlide(); this.sel = this.selEdge = this.curTag = null; this.dirty = true; this.fit(); this.changed(); }
  fit() {
    if (this.dirty) this.build();
    const c = this.cam; Object.assign(c, this.mode === '3d' ? {yaw: this.volume ? (this.layers.length ? VOLYAW : 0) : this.layers.length > 1 ? YAW0 : 0, pitch: PITCH, zoom: 1, px: 0, py: 0} : {zoom: 1, px: 0, py: 0});
    this.fitted = true;
    if (!this.inst.length || !this.W || !this.H) return;
    let mx = 1, my = 1; // everything scales with zoom, so measure at zoom 1 and divide
    const take = (q, hw = 0, hh = 0) => { mx = Math.max(mx, Math.abs(q.x - this.W / 2) + hw); my = Math.max(my, Math.abs(q.y - this.H / 2) + hh); };
    this.inst.forEach(i => { const q = this.proj(i.n.x, i.n.y, i.z); take(q, i.n.w * q.s / 2, i.n.h * q.s / 2); });
    if (this.mode === '3d') this.layers.forEach(t => {
      const vs = this.inst.filter(i => i.tag === t).map(i => i.n), z = this.layerZ(t); if (!vs.length) return;
      const x0 = Math.min(...vs.map(n => n.x - n.w)) - 60, x1 = Math.max(...vs.map(n => n.x + n.w)) + 60, y0 = Math.min(...vs.map(n => n.y - n.h)) - 60, y1 = Math.max(...vs.map(n => n.y + n.h)) + 60;
      [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(([x, y]) => take(this.proj(x, y, z)));
    });
    this.fitZoom = Math.max(.01, Math.min(1.2, (this.W / 2 * .92) / mx, (this.H / 2 * .92) / my)); c.zoom = this.fitZoom;
  }
  resize() {
    const d = window.devicePixelRatio || 1, r = this.stage.getBoundingClientRect();
    this.W = r.width; this.H = r.height; this.cv.width = r.width * d; this.cv.height = r.height * d;
    this.ctx.setTransform(d, 0, 0, d, 0, 0);
  }

  /* ---- per-frame functions (used by the control schemes and by glides) ---- */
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
  /** Move the camera by stick/key amounts in -1..1: px/py move, rx orbits around the structure (3D), z zooms. The tilt is fixed. */
  nav(dt, v) {
    if (!(v.rx || v.px || v.py || v.z)) return false;
    const c = this.cam, k = this.opts.sens;
    this.stopGlide(); this.fitted = false;
    if (this.mode === '3d') c.yaw += (v.rx || 0) * dt * 1.8 * k;
    c.px += (v.px || 0) * dt * 1200 * k; c.py += (v.py || 0) * dt * 1200 * k;
    c.zoom = this.clampZoom(c.zoom * Math.exp((v.z || 0) * dt * 1.5 * k));
    return true;
  }
  /** Turn the 3D view by an angle (buttons: works with every control scheme, and without a modifier key). */
  /** Move the selected tag's plane (all the tables drawn in it) along X (left / right) or Y (up / down). Only for views arranged with a 3D layout, where each table has its own depth. */
  moveTag(axis, d) {
    if (this.mode !== '3d') return this.cb.status?.('Switch to the 3D view to move a tag.');
    if (this.curTag == null) return this.cb.status?.('Select a tag first (click its tab), then press < or > to slide it sideways ([ and ] move it up and down).');
    this.refresh(); if (!this.volume) return this.cb.status?.('Arrange the tables with a 3D layout first: then every tag is a plane that can be moved in depth.');
    const ns = this.inst.filter(i => i.tag === this.curTag).map(i => i.n); if (!ns.length) return;
    ns.forEach(n => n[axis] += d * ZSTEP); this.dirty = true; this.cb.movedMany?.(ns); this.draw();
    this.cb.status?.(`${this.tags.find(t => t.id === this.curTag)?.name ?? 'Tag'}: ${axis === 'x' ? 'moved ' + (d < 0 ? 'left' : 'right') + ' to x ' + Math.round(ns[0].x) : 'moved ' + (d < 0 ? 'up' : 'down') + ' to y ' + Math.round(ns[0].y)}`);
  }
  rotate(d) { if (this.mode !== '3d') return; this.stopGlide(); this.fitted = false; this.c3.yaw += d; this.draw(); }
  stopGlide() { this._glide = null; this._glideOff?.(); this._glideOff = null; }
  /** Smoothly slide the view so the screen point (x, y) ends up in the middle. */
  /** Turn the structure face-on (yaw 0) in a short animation, then call cb.flatDone: used to fly a tag out into the 2D view. */
  spinFlat() {
    this.stopGlide(); const c = this.c3, y0 = c.yaw, target = Math.round(y0 / (2 * Math.PI)) * 2 * Math.PI; let t = 0; this.fitted = false;
    const off = this.tick(dt => { t += dt; const k = Math.min(1, t / .7); c.yaw = y0 + (target - y0) * (1 - Math.pow(1 - k, 3)); if (k >= 1) { off(); this.cb.flatDone?.(); } return true; });
  }
  panToScreen(x, y) {
    const c = this.cam; this.fitted = false; this._glide = {tx: c.px - (x - this.W / 2), ty: c.py - (y - this.H / 2)};
    if (this._glideOff) return;
    this._glideOff = this.tick(dt => {
      const g = this._glide, k = 1 - Math.exp(-dt * 9); if (!g) return false;
      c.px += (g.tx - c.px) * k; c.py += (g.ty - c.py) * k;
      if (Math.hypot(g.tx - c.px, g.ty - c.py) < .5) { c.px = g.tx; c.py = g.ty; this.stopGlide(); }
      return true;
    });
  }

  /* ---- data ---- */
  setData(nodes, edges, tags) {
    this.tags = tags; this.edges = edges; this.nodes = nodes; this.byId = new Map(nodes.map(n => [n.id, n]));
    this.sel = this.selEdge = this.curTag = null;
    const ctx = this.ctx;
    nodes.forEach(n => {
      const shown = n.cols.slice(0, 14);
      ctx.font = '600 13px system-ui'; let w = ctx.measureText(n.name).width;
      ctx.font = '12px system-ui'; shown.forEach(c => w = Math.max(w, ctx.measureText(`${c.key ? c.key + ' ' : ''}${c.name}`).width));
      n.shown = shown; n.more = n.cols.length - shown.length; n.w = Math.max(90, w + 26); n.h = 28 + shown.length * 16 + (n.more > 0 ? 16 : 0);
    });
    this.dirty = true; this.changed(false);
  }
  setView(mode, filter, hl) { this.mode = mode; this.filter = filter; this.hl = hl; this.dirty = true; if (hl) this.startPulse(); else this.stopPulse(); }
  /** While a scenario is shown the highlighted tables pulse, and a spotlight walks through the step's tables, saying what happens to each. */
  startPulse() { if (!this._pulseOff) this._pulseOff = this.tick(dt => { this.pt += dt; return true; }); }
  stopPulse() { this._pulseOff?.(); this._pulseOff = null; }
  spot() { const l = (this.fx || []).filter(f => this.hl?.has(f.id)); return l.length ? l[Math.floor(this.pt / 2.4) % l.length] : null; }
  /** Glide so the highlighted tables sit in the middle of the drawing area. */
  focusHl() {
    this.refresh(); const is = this.inst.filter(i => this.hl?.has(i.n.id) && this.visible(i)); if (!is.length) return;
    const xs = is.map(i => i.p.x), ys = is.map(i => i.p.y);
    this.panToScreen((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
  }

  /* force layout; nodes with saved x/y stay put unless all=true. Returns the nodes that were placed. */
  layout(all) {
    const N = this.nodes, free = N.filter(n => all || n.x == null);
    if (!free.length) return [];
    const R = Math.max(220, N.length * 45);
    N.forEach((n, i) => { if (all || n.x == null) { const a = i / N.length * 6.2832; n.x = Math.cos(a) * R * (.5 + Math.random() * .5); n.y = Math.sin(a) * R * (.5 + Math.random() * .5); n.free = true; } else n.free = false; n.vx = n.vy = 0; });
    const byId = new Map(N.map(n => [n.id, n]));
    // rows: a table sits below all of its parents, so tables with no parents are at the top (longest path from a root; loops are cut after N passes)
    const kids = new Map(N.map(n => [n.id, []]));
    this.edges.forEach(e => { if (!e.m2m && e.parent !== e.child && byId.has(e.parent) && byId.has(e.child)) kids.get(e.parent).push(e.child); });
    const depth = new Map(N.map(n => [n.id, 0])), state = new Map(); // state: 1 on the current path, 2 finished
    const pe = []; const walk = id => { state.set(id, 1); kids.get(id).forEach(c => { if (state.get(c) === 1) return; /* an edge that closes a loop is ignored */ pe.push({parent: id, child: c}); if (!state.has(c)) walk(c); }); state.set(id, 2); };
    const hasParent = new Set([...kids.values()].flat()); N.filter(n => !hasParent.has(n.id)).forEach(n => !state.has(n.id) && walk(n.id)); N.forEach(n => !state.has(n.id) && walk(n.id));
    for (let pass = 0; pass < N.length; pass++) { let moved = false; pe.forEach(e => { if (depth.get(e.child) < depth.get(e.parent) + 1) { depth.set(e.child, depth.get(e.parent) + 1); moved = true; } }); if (!moved) break; }
    const rows = Math.max(0, ...depth.values()), ROW = 260, rowY = n => (depth.get(n.id) - rows / 2) * ROW;
    N.forEach(n => { if (all || n.x == null) n.y = rowY(n) + (Math.random() - .5) * 40; });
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
      N.forEach(n => { if (!n.free) return; n.vy += (rowY(n) - n.y) * .12; n.vx -= n.x * .004; n.vy -= n.y * .004; n.vx *= .82; n.vy *= .82;
        n.x += Math.max(-30, Math.min(30, n.vx)) * cool; n.y += Math.max(-30, Math.min(30, n.vy)) * cool; });
    }
    this.dirty = true; return free;
  }

  /* ---- what is drawn: one box per (table, layer). 2D: one per table. 3D: a copy on every tag layer the table has. ---- */
  isVis(n) { return !this.filter.length || n.tags.some(t => this.filter.includes(t)); }
  build() {
    const f = this.filter, order = this.tags.map(t => t.id), rank = t => t === 0 ? 1e9 : order.indexOf(t);
    this.inst = []; const used = new Set(); const vis = this.nodes.filter(n => this.isVis(n));
    // volume: every visible table has its own depth (it was arranged), so each is drawn once, at that depth, instead of once per tag layer
    this.volume = this.mode === '3d' && vis.length > 0 && vis.every(n => n.z != null);
    if (this.volume) vis.forEach(n => { const t = n.tags.filter(t => !f.length || f.includes(t)).sort((a, b) => rank(a) - rank(b))[0] ?? 0; this.inst.push({n, tag: t}); });
    else vis.forEach(n => {
      let ts = n.tags.filter(t => !f.length || f.includes(t)).sort((a, b) => rank(a) - rank(b));
      if (this.mode === '2d' || !ts.length) ts = [ts[0] ?? 0];
      ts.forEach(t => { this.inst.push({n, tag: t}); used.add(t); });
    });
    if (this.volume) { // tables at their own depth: a tag that has all its tables on its own depth is a plane (a flat arrangement has one depth: no planes)
      this.zOf = new Map(); this.inst.forEach(i => { const a = this.zOf.get(i.tag) || this.zOf.set(i.tag, []).get(i.tag); a.push(i.n.z); });
      this.zOf.forEach((a, t) => this.zOf.set(t, a.reduce((x, y) => x + y, 0) / a.length));
      this.layers = new Set(this.inst.map(i => i.n.z)).size > 1 ? [...this.zOf.keys()].sort((a, b) => rank(a) - rank(b)) : [];
    } else this.layers = [...used].sort((a, b) => rank(a) - rank(b));
    this.inst.forEach(i => i.z = this.volume ? i.n.z : this.layerZ(i.tag));
    const lo = (f) => Math.min(...this.inst.map(f)), hi = (f) => Math.max(...this.inst.map(f));
    this.cx = this.inst.length ? (lo(i => i.n.x - i.n.w / 2) + hi(i => i.n.x + i.n.w / 2)) / 2 : 0;
    this.cy = this.inst.length ? (lo(i => i.n.y - i.n.h / 2) + hi(i => i.n.y + i.n.h / 2)) / 2 : 0;
    this.R = Math.max(300, ...this.inst.map(i => Math.hypot(i.n.x - this.cx, i.n.y - this.cy, i.z) + Math.hypot(i.n.w, i.n.h) / 2));
    this.dist = Math.max(1500, this.R * 2.4 + 300); // camera is always well outside the scene, so close-ups can't blow up
    this.dirty = false;
  }
  layerZ(tag) { if (this.volume) return this.zOf.get(tag) ?? 0; return this.mode === '3d' ? (this.layers.indexOf(tag) - (this.layers.length - 1) / 2) * GAP : 0; }
  proj(x, y, z) {
    const c = this.cam; x -= this.cx; y -= this.cy;
    if (this.mode === '2d') return {x: this.W / 2 + c.px + x * c.zoom, y: this.H / 2 + c.py + y * c.zoom, s: c.zoom, d: 0};
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
    const X = x * cy + z * sy, Z = -x * sy + z * cy, Y = y * cp - Z * sp, Z2 = y * sp + Z * cp, s = this.dist / Math.max(this.dist * .3, this.dist + Z2) * c.zoom;
    return {x: this.W / 2 + c.px + X * s, y: this.H / 2 + c.py + Y * s, s, d: Z2};
  }
  refresh() { if (this.dirty) this.build(); this.inst.forEach(i => { i.p = this.proj(i.n.x, i.n.y, i.z); }); }
  color(i) { return this.tags.find(t => t.id === i.tag)?.color || '#64748b'; }
  edgePair(e) { // which copies of the two tables an edge joins (closest layers)
    const A = this.inst.filter(i => i.n.id === e.a), B = this.inst.filter(i => i.n.id === e.b); if (!A.length || !B.length) return null;
    let best = [A[0], B[0]], bd = 1e9; A.forEach(a => B.forEach(b => { const d = Math.abs(a.z - b.z); if (d < bd) { bd = d; best = [a, b]; } }));
    return best;
  }

  /* ---- selection: table, relationship, focused tag ---- */
  changed(draw = true) {
    if (draw) this.draw();
    this.cb.select?.({node: this.sel != null ? this.byId.get(this.sel) : null, edge: this.selEdge != null ? this.edges[this.selEdge] : null,
      tag: this.curTag != null ? this.tags.find(t => t.id === this.curTag) : null});
  }
  selectNode(id, pan = true) {
    this.sel = id; this.selEdge = null; this.refresh();
    const i = id != null && this.instFor(id);
    if (pan && i) this.keepVisible(i.p);
    this.changed();
  }
  instFor(id) { return this.inst.find(i => i.n.id === id && (this.curTag == null || i.tag === this.curTag)) || this.inst.find(i => i.n.id === id); }
  keepVisible(p) { // only slide the view when the thing is near or past the edge of the screen
    if (p.x < this.W * .12 || p.x > this.W * .88 || p.y < this.H * .12 || p.y > this.H * .88) this.panToScreen(p.x, p.y);
  }
  /** Select a tag (click again to deselect): the others fade; the camera does not move. */
  selectTag(id) { this.curTag = this.curTag === id ? null : id; this.sel = this.selEdge = null; this.changed(); }
  capAt(x, y) { return this.caps.find(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h)?.tag ?? null; }
  /** Slide the view so a table is in the middle. */
  centerOn(id) { this.refresh(); const i = this.instFor(id); if (i) this.panToScreen(i.p.x, i.p.y); }
  /** After the filter changes: drop a selection / focus that is no longer on screen. */
  pruneSelection() {
    if (this.dirty) this.build(); let ch = false;
    if (this.sel != null && !this.inst.some(i => i.n.id === this.sel)) { this.sel = this.selEdge = null; ch = true; }
    if (this.curTag != null && this.filter.length && !this.filter.includes(this.curTag)) { this.curTag = null; ch = true; }
    if (ch) this.changed();
  }
  /** Select the neighbouring table in the given screen direction, within the focused tag. */
  selectDir(dx, dy) {
    this.refresh();
    const tag = this.curTag, pool = this.inst.filter(i => tag == null || (this.mode === '3d' ? i.tag === tag : i.n.tags.includes(tag)));
    if (!pool.length) return;
    const cur = this.sel != null ? pool.find(i => i.n.id === this.sel) : null;
    if (!cur) { // nothing selected yet: start with the table nearest the middle of the screen
      const m = pool.reduce((a, b) => Math.hypot(a.p.x - this.W / 2, a.p.y - this.H / 2) <= Math.hypot(b.p.x - this.W / 2, b.p.y - this.H / 2) ? a : b);
      return this.selectNode(m.n.id);
    }
    let best = null, bs = 1e18;
    pool.forEach(c => {
      if (c.n.id === cur.n.id) return;
      const vx = c.p.x - cur.p.x, vy = c.p.y - cur.p.y, along = vx * dx + vy * dy, perp = Math.abs(vx * dy - vy * dx);
      if (along <= 1 || perp > along * 1.7) return; // must lie in that direction (within ~60 degrees)
      const score = along + perp * 2.2; if (score < bs) { bs = score; best = c; }
    });
    if (best) this.selectNode(best.n.id);
  }
  /** Focus the next / previous tag (cycling through "all tags"), slide to it and select a table in it. */
  focusTag(d) {
    if (this.cb.tag2d && this.mode === '2d') return this.cb.tag2d(d); // the 2D view shows one tag: step through them
    this.refresh();
    const ids = [null, ...this.tags.map(t => t.id).filter(id => (!this.filter.length || this.filter.includes(id)) && this.nodes.some(n => n.tags.includes(id) && this.isVis(n)))];
    const k = ids.indexOf(this.curTag);
    this.curTag = ids[((k < 0 ? 0 : k) + d + ids.length) % ids.length]; this.sel = this.selEdge = null;
    if (this.curTag != null) {
      const ns = this.nodes.filter(n => n.tags.includes(this.curTag) && this.isVis(n));
      const cx = ns.reduce((s, n) => s + n.x, 0) / ns.length, cy = ns.reduce((s, n) => s + n.y, 0) / ns.length;
      this.sel = ns.reduce((a, b) => Math.hypot(a.x - cx, a.y - cy) <= Math.hypot(b.x - cx, b.y - cy) ? a : b).id;
      const p = this.proj(cx, cy, this.layerZ(this.curTag)); this.panToScreen(p.x, p.y);
    }
    this.changed();
  }
  /** Select the next / previous relationship of the selected table (of all tables if none is selected). */
  cycleEdge(d) {
    this.refresh();
    const list = this.edges.map((e, i) => i).filter(i => { const e = this.edges[i]; return this.edgePair(e) && (this.sel == null || e.a === this.sel || e.b === this.sel); });
    if (!list.length) return;
    const k = list.indexOf(this.selEdge);
    this.selEdge = k < 0 ? (d > 0 ? list[0] : list[list.length - 1]) : list[(k + d + list.length) % list.length];
    const [a, b] = this.edgePair(this.edges[this.selEdge]); this.keepVisible({x: (a.p.x + b.p.x) / 2, y: (a.p.y + b.p.y) / 2});
    this.changed();
  }

  /* ---- drawing ---- */
  draw() { if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = 0; this.paint(); }); }
  related() { // tables joined to the selected table
    const r = new Set(); if (this.sel != null) this.edges.forEach(e => { if (e.a === this.sel) r.add(e.b); if (e.b === this.sel) r.add(e.a); }); return r;
  }
  alpha(n, hl, rel) {
    let a = 1;
    const inTag = this.curTag == null || n.tags.includes(this.curTag);
    if (hl) { if (!hl.has(n.id)) a = .2; }
    else if (this.sel != null) a = (n.id === this.sel || rel.has(n.id)) ? 1 : (inTag ? .35 : .18); // the selected table and what it is joined to stand out
    else if (!inTag) a = .22;                                                                             // a tag is focused: everything else is semi-transparent
    if (this.selEdge != null) { const e = this.edges[this.selEdge]; a = (n.id === e.a || n.id === e.b) ? 1 : Math.min(a, .3); }
    return a;
  }
  paint() {
    this.refresh(); this.c3.pitch = PITCH;
    const ctx = this.ctx; ctx.clearRect(0, 0, this.W, this.H);
    const hl = this.hl, three = this.mode === '3d', rel = this.related(), tag = this.curTag;
    if (!Number.isFinite(this.dist)) return;

    this.caps = [];
    if (three) this.layers.forEach(t => { // layer planes, far to near
      const z = this.layerZ(t), vs = this.inst.filter(i => i.tag === t).map(i => i.n); if (!vs.length) return;
      const x0 = Math.min(...vs.map(n => n.x - n.w)) - 60, x1 = Math.max(...vs.map(n => n.x + n.w)) + 60, y0 = Math.min(...vs.map(n => n.y - n.h)) - 60, y1 = Math.max(...vs.map(n => n.y + n.h)) + 60;
      const q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => this.proj(x, y, z)), col = this.tags.find(g => g.id === t)?.color || '#64748b';
      const focus = tag == null || tag === t, k = focus ? 1 : .35;
      ctx.beginPath(); q.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
      ctx.globalAlpha = .09 * k; ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = (focus && tag != null ? .95 : .6) * k; ctx.strokeStyle = col; ctx.lineWidth = focus && tag != null ? 3 : 1.5; ctx.stroke(); ctx.globalAlpha = k;
      // a tab on top of the layer: always readable, even when the layer is seen edge-on; clicking it selects the tag without moving the camera
      const fs = 13, cap = (this.filter.includes(t) ? '✓ ' : '') + (this.tags.find(g => g.id === t)?.name || 'untagged');
      ctx.font = `600 ${fs}px system-ui`; const w = ctx.measureText(cap).width + 18, h = fs + 10, on = tag === t, mine = !!this.byId.get(this.sel)?.tags.includes(t);
      const cx = Math.max(w / 2 + 4, Math.min(this.W - w / 2 - 4, (q[0].x + q[1].x) / 2)), top = Math.max(4, Math.min(this.H - h - 4, Math.min(q[0].y, q[1].y) - h - 6));
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.roundRect(cx - w / 2, top, w, h, 6); ctx.fillStyle = on || mine ? col : '#0f172a'; ctx.fill();
      ctx.lineWidth = on || mine ? 3 : 1.5; ctx.strokeStyle = on ? '#fff' : mine ? '#fde047' : col; ctx.stroke(); // yellow rim: the selected table is in this tag
      ctx.fillStyle = on || mine ? '#fff' : col; ctx.textBaseline = 'middle'; ctx.fillText(cap, cx - w / 2 + 9, top + h / 2 + 1); ctx.textBaseline = 'alphabetic';
      if (t != null) this.caps.push({x: cx - w / 2, y: top, w, h, tag: t});
    });

    const by = new Map(); this.inst.forEach(i => (by.get(i.n.id) || by.set(i.n.id, []).get(i.n.id)).push(i));
    if (three) by.forEach(a => { // same table on several layers: a line joins the tops and a line joins the bottoms of all its copies (same x, y on every layer)
      a = a.filter(i => this.visible(i)); if (a.length < 2) return; a.sort((p, q) => p.z - q.z);
      const rs = a.map(i => this.rect(i)), al = Math.max(...a.map(i => this.alpha(i.n, hl, rel)));
      ctx.globalAlpha = .85 * al; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
      [0, 1].forEach(end => { ctx.beginPath(); rs.forEach((r, k) => { const x = r.x + r.w / 2, y = r.y + end * r.h; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); });
      ctx.globalAlpha = 1;
    });

    let labelAt = null;
    this.edges.forEach((e, idx) => {
      const pair = this.edgePair(e); if (!pair) return;
      const [a, b] = pair; if (!this.visible(a) && !this.visible(b)) return;
      const on = hl && hl.has(e.a) && hl.has(e.b), mine = this.sel != null && (e.a === this.sel || e.b === this.sel), chosen = idx === this.selEdge;
      let alpha = hl ? (on ? 1 : .12) : .75, color = on ? '#f59e0b' : '#94a3b8', w = on ? 3 : 1.5;
      if (!hl && this.sel != null) { if (mine) { alpha = 1; color = SEL; w = 3.2; } else alpha = .07; }
      else if (!hl && tag != null && !this.byId.get(e.a).tags.includes(tag) && !this.byId.get(e.b).tags.includes(tag)) alpha = .08;
      if (this.selEdge != null) { if (chosen) { alpha = 1; color = REL; w = 5.5; } else if (!mine) alpha = Math.min(alpha, .1); }
      ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = w;
      const pa = this.edgePt(a, b.p), pb = this.edgePt(b, a.p);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      ctx.fillStyle = color; if (e.arrowB) this.arrow(pb, pa); if (e.arrowA) this.arrow(pa, pb); ctx.globalAlpha = 1;
      if (chosen && e.text) labelAt = {x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, text: e.text};
    });

    [...this.inst].sort((p, q) => q.p.d - p.p.d).forEach(i => { if (this.visible(i)) this.box(i, this.alpha(i.n, hl, rel), hl && hl.has(i.n.id), i.n.id === this.sel); });
    if (hl) this.bubble();
    if (labelAt) { // the chosen relationship, written on top of everything
      const c = ctx; c.font = '600 13px system-ui'; const w = c.measureText(labelAt.text).width + 16;
      c.fillStyle = '#111827'; c.strokeStyle = REL; c.lineWidth = 1.5; c.beginPath(); c.roundRect(labelAt.x - w / 2, labelAt.y - 13, w, 26, 6); c.fill(); c.stroke();
      c.fillStyle = REL; c.textBaseline = 'middle'; c.textAlign = 'center'; c.fillText(labelAt.text, labelAt.x, labelAt.y); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    }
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
  box(i, alpha, lit, picked) {
    const c = this.ctx, r = this.rect(i), s = i.p.s, n = i.n, col = this.color(i);
    c.globalAlpha = alpha;
    if (lit || picked) { c.shadowColor = picked ? SEL : '#f59e0b'; c.shadowBlur = 22; }
    c.fillStyle = n.junction ? '#fef3c7' : '#f8fafc'; c.strokeStyle = picked ? SEL : lit ? '#f59e0b' : col; c.lineWidth = picked ? 4 : lit ? 3 : 1.5;
    c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, 6 * s); c.fill(); c.stroke(); c.shadowBlur = 0;
    c.fillStyle = col; c.beginPath(); c.roundRect(r.x, r.y, r.w, 24 * s, [6 * s, 6 * s, 0, 0]); c.fill();
    c.fillStyle = '#fff'; c.font = `600 ${13 * s}px system-ui`; c.textBaseline = 'middle'; c.fillText(n.name, r.x + 9 * s, r.y + 12 * s);
    c.font = `${12 * s}px system-ui`; c.fillStyle = '#0f172a';
    n.shown.forEach((k, j) => { c.fillStyle = k.key ? '#1d4ed8' : '#0f172a'; c.fillText(`${k.key ? k.key + ' ' : ''}${k.name}`, r.x + 9 * s, r.y + (24 + 8 + j * 16) * s); });
    if (n.more > 0) { c.fillStyle = '#64748b'; c.fillText(`… ${n.more} more`, r.x + 9 * s, r.y + (24 + 8 + n.shown.length * 16) * s); }
    c.textBaseline = 'alphabetic'; c.globalAlpha = 1;
    if (lit && this.hl && this.pt) { // pulse; the spotlighted table sends out a wider ring
      const sp = this.spot()?.id === n.id, k = sp ? (this.pt * 1.1) % 1 : 0, g = (sp ? 4 + 26 * k : 4 + 3 * (1 + Math.sin(this.pt * 4))) * s;
      c.globalAlpha = Math.min(1, alpha) * (sp ? 1 - k : .55); c.strokeStyle = '#fbbf24'; c.lineWidth = sp ? 3 : 2;
      c.beginPath(); c.roundRect(r.x - g, r.y - g, r.w + 2 * g, r.h + 2 * g, 8 * s + g); c.stroke(); c.globalAlpha = 1;
    }
  }
  /** The speech bubble beside the spotlighted table: what the step does to it. */
  bubble() {
    const sp = this.spot(); if (!sp || !sp.text) return; const i = this.inst.filter(x => x.n.id === sp.id && this.visible(x)).sort((a, b) => a.p.d - b.p.d)[0]; if (!i) return;
    const c = this.ctx, r = this.rect(i), words = sp.text.split(/\s+/), lines = []; let cur = ''; c.font = '12px system-ui';
    words.forEach(w => { if (c.measureText(cur + ' ' + w).width > 230 && cur) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }); if (cur) lines.push(cur);
    const w = Math.max(...lines.map(l => c.measureText(l).width)) + 20, h = lines.length * 16 + 14;
    let x = r.x + r.w + 14; if (x + w > this.W - 6) x = Math.max(6, r.x - w - 14); const y = Math.max(6, Math.min(this.H - h - 6, r.y + r.h / 2 - h / 2));
    c.globalAlpha = 1; c.fillStyle = '#1c1204'; c.strokeStyle = '#f59e0b'; c.lineWidth = 2; c.beginPath(); c.roundRect(x, y, w, h, 8); c.fill(); c.stroke();
    c.fillStyle = '#fde68a'; c.textBaseline = 'middle'; lines.forEach((l, k) => c.fillText(l, x + 10, y + 14 + k * 16)); c.textBaseline = 'alphabetic';
  }
  hit(x, y) {
    return [...this.inst].sort((p, q) => p.p.d - q.p.d).find(i => { const r = this.rect(i); return this.visible(i) && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; })?.n || null;
  }
  bind() {
    const cv = this.cv; let st = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('mousedown', e => { const [x, y] = pos(e); const node = this.hit(x, y); st = {x, y, node, cap: node ? null : this.capAt(x, y), pan: e.button === 2 || e.shiftKey, rot: e.button === 2 || e.ctrlKey || e.altKey || e.metaKey, shift: e.shiftKey, moved: false}; cv.style.cursor = 'grabbing'; });
    window.addEventListener('mousemove', e => {
      if (!st) return; const [x, y] = pos(e), dx = x - st.x, dy = y - st.y; st.x = x; st.y = y; if (Math.abs(dx) + Math.abs(dy) > 0) st.moved = true;
      const c = this.cam; this.stopGlide(); this.fitted = false;
      if (st.node && this.mode === '2d' && !st.pan) { st.node.x += dx / c.zoom; st.node.y += dy / c.zoom; st.node.drag = true; }
      else if (!this.mouseCam) { /* camera is driven by the chosen control scheme */ }
      else if (this.mode === '3d' && st.rot) c.yaw += dx * .008; // right-drag (or Ctrl / Alt / Cmd-drag): left / right rotates the whole structure; a plain drag pans
      else { c.px += dx; c.py += dy; }
      this.draw();
    });
    window.addEventListener('mouseup', () => {
      if (!st) return; cv.style.cursor = 'grab';
      if (st.node?.drag) { st.node.drag = false; this.cb.moved(st.node); } else if (!st.moved) { if (st.cap != null) { if (st.shift && this.mode === '3d') this.cb.tagTo2d?.(st.cap); else this.cb.tagClick?.(st.cap); } else this.selectNode(st.node?.id ?? null, false); }
      st = null;
    });
    cv.addEventListener('dblclick', e => { const [x, y] = pos(e); if (!this.hit(x, y) && this.capAt(x, y) == null) { this.resetView(); this.draw(); } });
    cv.addEventListener('mousemove', e => { if (st) return; const [x, y] = pos(e); cv.style.cursor = this.hit(x, y) || this.capAt(x, y) != null ? 'pointer' : 'grab'; });
    cv.addEventListener('wheel', e => { e.preventDefault(); if (!this.mouseCam) return; const c = this.cam; this.fitted = false; c.zoom = this.clampZoom(c.zoom * Math.exp(-e.deltaY * .001)); this.draw(); }, {passive: false});
  }
}
