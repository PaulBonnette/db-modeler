{{-- DB Modeler. SPDX-License-Identifier: MIT --}}
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="{{ csrf_token() }}">
<title>DB Modeler</title>
<link rel="stylesheet" href="{{ route('db-modeler.asset', 'app.css') }}">
<script>window.DBM = { base: @json($base) + '/api', home: @json(url('/')) };</script>
<script src="{{ route('db-modeler.asset', 'arrange.js') }}"></script>
<script src="{{ route('db-modeler.asset', 'app.js') }}"></script>
<script defer src="{{ route('db-modeler.asset', 'alpine.min.js') }}"></script>
</head>
<body>
@verbatim
<div x-data="modeler()" x-init="init()" x-cloak class="app" :class="{ro: !canEdit}">
  <header class="top">
    <strong class="brand">DB Modeler</strong>
    <select x-model.number="pid" @change="loadProject()">
      <option value="">— choose a database —</option>
      <template x-for="p in projects" :key="p.id"><option :value="p.id" x-text="p.name"></option></template>
    </select>
    <button @click="newProject()" x-show="canEdit">+ New database</button>
    <button @click="renameProject()" x-show="s">Rename</button>
    <button class="danger" @click="deleteProject()" x-show="s && canEdit">Delete</button>
    <button @click="saveFile(false)" x-show="s" title="Save this database to a file">Save to file</button>
    <button @click="saveFile(true)" x-show="projects.length > 1" title="Save every database to one file">Save all</button>
    <button @click="$refs.load.click()" x-show="canEdit" title="Add the database(s) from a saved file; nothing is overwritten">Load from file</button>
    <input type="file" accept=".json,application/json" x-ref="load" @change="loadFile($event)" hidden>
    <span class="badge-ro" x-show="s && !canEdit" x-text="canNotes ? 'Read-only · you can edit notes' : 'Read-only'"></span>
    <span class="grow"></span>
    <span class="toast" x-show="msg" x-text="msg" :class="{err: msgErr}"></span>
  </header>

  <template x-if="!s"><main class="empty"><h2>No database selected</h2><p>Create a new database design, or choose one above.</p></main></template>

  <template x-if="s">
  <div class="body">
    <nav class="tabs">
      <template x-for="t in tabs" :key="t[0]">
        <button :class="{on: tab===t[0]}" @click="if(t[0]==='view') return openGraph(); tab=t[0]; if(t[0]==='norm') loadNorm(); if(t[0]==='ai') loadAi()" x-text="t[1]"></button>
      </template>
    </nav>

    <!-- 0 TAGS -->
    <template x-if="tab==='tags'"><main>
      <h2>Tags</h2>
      <p class="hint">Tags group tables and scenarios (sales, hr, billing…). In the 3D graph each tag becomes a layer; the order below is the layer order.</p>
      <div class="card" x-show="!s.tags.length"><em>No tags yet. Add the first one below.</em></div>
      <template x-for="(t,i) in s.tags" :key="t.id">
        <div class="row">
          <input type="color" x-model="t.color" @change="save('tags',t)">
          <input x-model="t.name" @change="save('tags',t)" placeholder="Tag name">
          <input class="wide" x-model="t.description" @change="save('tags',t)" placeholder="Description (optional)">
          <span class="count" x-text="tagUse(t.id)"></span>
          <button @click="moveTag(i,-1)" :disabled="i===0">↑</button>
          <button @click="moveTag(i,1)" :disabled="i===s.tags.length-1">↓</button>
          <button class="danger" @click="del('tags',t,'Delete tag '+t.name+'?')">✕</button>
        </div>
      </template>
      <div class="row add">
        <input type="color" x-model="nt.color"><input x-model="nt.name" placeholder="New tag name" @keydown.enter="addTag()">
        <input class="wide" x-model="nt.description" placeholder="Description (optional)" @keydown.enter="addTag()">
        <button class="primary" @click="addTag()">Add tag</button>
      </div>
    </main></template>

    <!-- 1 TABLES -->
    <template x-if="tab==='tables'"><main class="split">
      <aside>
        <div class="row add"><input x-model="ntable" placeholder="new_table_name" @keydown.enter="addTable()"><button class="primary" @click="addTable()">Add</button></div>
        <div class="row add"><input type="search" x-model="tfind" placeholder="Find table…" aria-label="Find table" @input="$nextTick(() => document.querySelector('aside .item.hit')?.scrollIntoView({block: 'nearest'}))" @keydown.enter="if(tfind.trim() && matching(tfind).length) tid=matching(tfind)[0].id" @keydown.escape="tfind=''"></div>
        <small class="hint" x-show="tfind.trim()" x-text="matching(tfind).length+' of '+s.tables.length+' tables highlighted'"></small>
        <template x-for="t in s.tables" :key="t.id">
          <div class="item" :class="{on: t.id===tid, hit: tfind.trim() && matching(tfind).includes(t), miss: tfind.trim() && !matching(tfind).includes(t)}" @click="tid=t.id">
            <b x-text="t.name"></b>
            <span class="dots"><template x-for="g in t.tag_ids" :key="g"><i :style="'background:'+tagColor(g)"></i></template></span>
            <small x-text="t.fields.length+' fields'"></small>
          </div>
        </template>
      </aside>
      <section x-show="table" x-effect="if (ttab==='ai' && table) loadTableAi(table.id)">
        <template x-if="table">
        <div>
          <div class="row">
            <label>Table name <input x-model="table.name" @change="save('tables',table)"></label>
            <label class="chk"><input type="checkbox" x-model="table.auto_id" @change="save('tables',table)"> auto <code>id</code></label>
            <label class="chk"><input type="checkbox" x-model="table.has_timestamps" @change="save('tables',table)"> timestamps</label>
            <label class="chk"><input type="checkbox" x-model="table.soft_deletes" @change="save('tables',table)"> soft deletes</label>
            <span class="grow"></span>
            <button class="danger" @click="del('tables',table,'Delete table '+table.name+' with its fields and relationships?')">Delete table</button>
          </div>
          <label>Description <textarea rows="2" x-model="table.description" @change="save('tables',table)"></textarea></label>
          <label class="ai">AI instructions for this table <textarea rows="2" x-model="table.ai_instructions" @change="save('tables',table)" placeholder="Anything the AI must know to build this table: conventions, business rules, model behaviour…"></textarea></label>
          <div class="tagpick">Tags:
            <template x-for="g in s.tags" :key="g.id">
              <label class="pill" :style="table.tag_ids.includes(g.id) ? 'background:'+g.color+';color:#fff' : ''">
                <input type="checkbox" :checked="table.tag_ids.includes(g.id)" @change="toggleTag(table,g.id)"><span x-text="g.name"></span>
              </label>
            </template>
            <em x-show="!s.tags.length">Define tags in the Tags tab first.</em>
          </div>

          <nav class="subtabs">
            <button :class="{on: ttab==='fields'}" @click="ttab='fields'">Fields <i x-text="table.fields.length"></i></button>
            <button :class="{on: ttab==='indexes'}" @click="ttab='indexes'">Indexes &amp; constraints <i x-text="table.constraints.length"></i></button>
            <button :class="{on: ttab==='records'}" @click="ttab='records'">Default records <i x-text="table.records.length"></i></button>
            <button :class="{on: ttab==='relations'}" @click="ttab='relations'">Parents &amp; children <i x-text="relsOf(table.id).length"></i></button>
            <button :class="{on: ttab==='scen'}" @click="ttab='scen'">Scenarios <i x-text="tscenCount(table.id)"></i></button>
            <button :class="{on: ttab==='notes'}" @click="ttab='notes'">Notes <i x-show="table.notes" x-text="'●'"></i></button>
            <button :class="{on: ttab==='ai'}" @click="ttab='ai'">AI preview</button>
          </nav>

          <!-- FIELDS -->
          <div x-show="ttab==='fields'">
            <p class="hint">Each field can be <b>Required</b> (NOT NULL) or <b>Nullable</b>. <b>✦</b> holds the AI instructions for the field: grey when empty, coloured when it has some. Click it to read or edit. <b>⋯</b> opens more attributes.</p>
            <div class="fields">
              <div class="fh"><span>Name</span><span>Type</span><span>Length</span><span>Default</span><span>Value</span><span>PK</span><span>Uniq</span><span>Idx</span><span>Uns</span><span>AI</span><span></span></div>
              <template x-for="f in table.fields" :key="f.id">
                <div class="frow">
                  <div class="fr">
                    <input x-model="f.name" @change="save('fields',f)">
                    <select x-model="f.type" @change="save('fields',f)"><template x-for="ty in s.types" :key="ty"><option x-text="ty"></option></template></select>
                    <input x-model="f.length" @change="save('fields',f)" :placeholder="f.type==='decimal'?'10,2':f.type==='string'?'255':''">
                    <input x-model="f.default" @change="save('fields',f)">
                    <select class="reqsel" :class="f.nullable ? 'nullable' : 'required'" :value="f.nullable ? 'null' : 'req'" @change="f.nullable = $event.target.value==='null'; save('fields',f)"><option value="req">Required</option><option value="null">Nullable</option></select>
                    <input type="checkbox" x-model="f.is_primary" @change="save('fields',f)">
                    <input type="checkbox" x-model="f.is_unique" @change="save('fields',f)">
                    <input type="checkbox" x-model="f.is_indexed" @change="save('fields',f)">
                    <input type="checkbox" x-model="f.is_unsigned" @change="save('fields',f)">
                    <button class="aiicon" :class="{full: f.ai_instructions}" @click="openAi('fields', f, table.name+'.'+f.name)" title="AI instructions — click to edit">✦</button>
                    <span><button class="mini" @click="f._open=!f._open" :class="{on: f._open}" title="More attributes">⋯</button><button class="mini danger" @click="del('fields',f,'Delete field '+f.name+'?')">✕</button></span>
                  </div>
                  <div class="fx" x-show="f._open">
                    <label x-show="f.type==='enum'">Enum values (comma separated) <input x-model="f.options" @change="save('fields',f)"></label>
                    <label>Description <input x-model="f.description" @change="save('fields',f)"></label>
                    <label>Validation rules (Laravel) <input x-model="f.validation" @change="save('fields',f)" placeholder="required|email|max:190"></label>
                    <div class="flagrow">
                      <label class="chk"><input type="checkbox" x-model="f.auto_increment" @change="save('fields',f)"> auto-increment</label>
                      <label class="chk"><input type="checkbox" x-model="f.is_fillable" @change="save('fields',f)"> mass-assignable</label>
                      <label class="chk"><input type="checkbox" x-model="f.is_hidden" @change="save('fields',f)"> hidden from arrays / JSON</label>
                      <label class="chk"><input type="checkbox" x-model="f.is_searchable" @change="save('fields',f)"> searchable</label>
                      <label class="chk"><input type="checkbox" x-model="f.is_title" @change="save('fields',f)"> record title</label>
                    </div>
                  </div>
                </div>
              </template>
              <p class="hint pad" x-show="!table.fields.length">No fields yet.</p>
            </div>
            <button class="primary" @click="addField()">+ Add field</button>
          </div>

          <!-- INDEXES -->
          <div x-show="ttab==='indexes'">
            <p class="hint">Indexes, unique keys, full-text indexes and check constraints. Single-column keys set on a field appear here in grey. Column order matters in a composite index.</p>
            <table class="grid idx">
              <thead><tr><th>Type</th><th>Name</th><th>Columns / expression</th><th>AI</th><th></th></tr></thead>
              <tbody>
                <template x-for="d in derivedIdx()" :key="d.key"><tr class="derived"><td x-text="d.kind"></td><td><em>from field flag</em></td><td x-text="d.cols"></td><td></td><td></td></tr></template>
                <template x-for="c in table.constraints" :key="c.id">
                  <tr>
                    <td><select x-model="c.kind" @change="save('constraints',c)"><template x-for="k in ['index','unique','primary','fulltext','check']" :key="k"><option x-text="k"></option></template></select></td>
                    <td><input x-model="c.name" @change="save('constraints',c)" placeholder="optional"></td>
                    <td>
                      <template x-if="c.kind==='check'"><input class="wide" x-model="c.expression" @change="save('constraints',c)" placeholder="e.g. price >= 0"></template>
                      <template x-if="c.kind!=='check'"><div class="chips">
                        <template x-for="(col,i) in (c.columns||[])" :key="col"><span class="chip2"><button class="mini" @click="moveIdxCol(c,i,-1)" :disabled="i===0">‹</button><span x-text="col"></span><button class="mini" @click="moveIdxCol(c,i,1)" :disabled="i===(c.columns||[]).length-1">›</button><button class="mini" @click="rmIdxCol(c,col)">✕</button></span></template>
                        <select @change="addIdxCol(c,$event)"><option value="">+ column…</option><template x-for="n in tcols().filter(n => !(c.columns||[]).includes(n))" :key="n"><option :value="n" x-text="n"></option></template></select>
                      </div></template>
                    </td>
                    <td><button class="aiicon" :class="{full: c.ai_instructions}" @click="openAi('constraints', c, table.name+' '+c.kind)" title="AI instructions — click to edit">✦</button></td>
                    <td><button class="mini danger" @click="del('constraints',c,'Delete this index / constraint?')">✕</button></td>
                  </tr>
                </template>
              </tbody>
            </table>
            <button class="primary" @click="addConstraint()">+ Add index / constraint</button>
          </div>

          <!-- DEFAULT RECORDS -->
          <div x-show="ttab==='records'">
            <p class="hint">Rows created in this table when the database is built. Ideal for lookup tables (statuses, countries, roles). Leave <code>id</code> empty to let the database number it.</p>
            <div class="recwrap">
              <table class="grid recs">
                <thead><tr><template x-for="col in reccols()" :key="col"><th x-text="col"></th></template><th></th></tr></thead>
                <tbody>
                  <template x-for="r in table.records" :key="r.id">
                    <tr><template x-for="col in reccols()" :key="col"><td><input x-model="r.values[col]" @change="saveRecord(r)"></td></template>
                      <td><button class="mini danger" @click="del('records',r)">✕</button></td></tr>
                  </template>
                </tbody>
              </table>
            </div>
            <p class="hint pad" x-show="!table.records.length">No default records.</p>
            <div class="row"><button class="primary" @click="addRecord()">+ Add row</button><button @click="showPaste=!showPaste">Paste from a spreadsheet…</button></div>
            <div class="card" x-show="showPaste">
              <label>Paste rows. The first line must be the column names (tab- or comma-separated, e.g. copied from Excel / Sheets).
                <textarea rows="6" x-model="pasteText" placeholder="code&#9;name&#10;open&#9;Open&#10;paid&#9;Paid"></textarea></label>
              <div class="row"><label class="chk"><input type="checkbox" x-model="pasteReplace"> replace the existing records</label><button class="primary" @click="importPaste()">Import</button></div>
            </div>
          </div>

          <!-- PARENTS & CHILDREN -->
          <div x-show="ttab==='relations'">
            <p class="hint">A <b>parent</b> is a table this one points at (it holds the foreign key). A <b>child</b> is a table that points at this one. Choose the foreign-key column (an existing field, or a new name) and the parent column it references (default: its primary key).</p>
            <template x-for="grp in relGroups()" :key="grp.side">
              <div>
                <h4 x-text="grp.title"></h4>
                <template x-for="r in grp.rels" :key="r.id">
                  <div class="card rel2">
                    <div class="row">
                      <select x-show="grp.side==='parent'" x-model.number="r.from_table_id" @change="save('relationships',r)"><template x-for="t in s.tables" :key="t.id"><option :value="t.id" x-text="t.name"></option></template></select>
                      <b x-show="grp.side==='child'" x-text="table.name"></b>
                      <select x-model="r.type" @change="save('relationships',r)"><option value="one_to_many">has many →</option><option value="one_to_one">has one →</option><option value="many_to_many">⇄ many-to-many</option></select>
                      <b x-show="grp.side==='parent'" x-text="table.name"></b>
                      <select x-show="grp.side==='child'" x-model.number="r.to_table_id" @change="save('relationships',r)"><template x-for="t in s.tables" :key="t.id"><option :value="t.id" x-text="t.name"></option></template></select>
                      <span class="grow"></span><button class="danger" @click="del('relationships',r,'Remove this relationship?')">Remove</button>
                    </div>
                    <div class="row" x-show="r.type!=='many_to_many'">
                      <label>Foreign-key column (in <b x-text="tname(r.to_table_id)"></b>) <input :list="'dlf'+r.id" x-model="r.fk_name" @change="save('relationships',r)" :placeholder="fkDefault(r)"></label>
                      <datalist :id="'dlf'+r.id"><template x-for="f in fieldsOf(r.to_table_id)" :key="f.id"><option :value="f.name"></option></template></datalist>
                      <label>References (in <b x-text="tname(r.from_table_id)"></b>) <input :list="'dlp'+r.id" x-model="r.parent_key" @change="save('relationships',r)" placeholder="primary key"></label>
                      <datalist :id="'dlp'+r.id"><template x-for="f in fieldsOf(r.from_table_id)" :key="f.id"><option :value="f.name"></option></template></datalist>
                      <label class="chk"><input type="checkbox" x-model="r.nullable" @change="save('relationships',r)"> nullable</label>
                      <label>On delete <select x-model="r.on_delete" @change="save('relationships',r)"><template x-for="a in actions" :key="a"><option x-text="a"></option></template></select></label>
                    </div>
                    <div class="row" x-show="r.type==='many_to_many'"><label>Junction table <input x-model="r.pivot_table" @change="save('relationships',r)" placeholder="auto"></label></div>
                  </div>
                </template>
                <p class="hint" x-show="!grp.rels.length" x-text="grp.empty"></p>
                <div class="row add">
                  <select x-model="rnew[grp.side]"><option value="">— choose a table —</option><option value="__new__">+ New table…</option><template x-for="t in s.tables" :key="t.id"><option :value="t.id" x-text="t.name"></option></template></select>
                  <button class="primary" @click="addRelation(grp.side)" :disabled="!rnew[grp.side]" x-text="grp.side==='parent' ? '+ Add parent' : '+ Add child'"></button>
                </div>
              </div>
            </template>
          </div>

          <!-- SCENARIOS: what this table has to be able to do -->
          <div x-show="ttab==='scen'">
            <p class="hint">Every scenario step that involves this table: what it must be able to do once the database is in use. These become the tests. Edit them in the Scenarios tab.</p>
            <p class="hint pad" x-show="!tscen(table.id).length">No scenario step uses this table yet.</p>
            <template x-for="sc in tscen(table.id)" :key="sc.id">
              <div class="card"><b x-text="sc.name"></b>
                <template x-for="st in sc.steps" :key="st.i"><div class="srow"><em x-text="'Step '+(st.i+1)"></em> <b x-text="st.title"></b><p class="hint" x-text="st.description"></p><p x-show="st.effect" x-text="'Effect on this table: '+st.effect"></p></div></template>
              </div>
            </template>
          </div>

          <!-- NOTES -->
          <div x-show="ttab==='notes'">
            <p class="hint">Notes for people working on this design: decisions, open questions, reminders. They are <b>not</b> sent to the AI. <span x-show="!canNotes"><b>Your profile is read-only.</b></span></p>
            <textarea class="keep notes" rows="14" x-model="table.notes" :readonly="!canNotes" @change="saveNotes(table)" placeholder="Write notes about this table…"></textarea>
          </div>

          <!-- AI PREVIEW -->
          <div x-show="ttab==='ai'">
            <div class="row"><button @click="loadTableAi(table.id)">Refresh</button><button class="primary keep" @click="copyTableAi()">Copy</button>
              <span class="hint">Everything the AI will be told about this table: project notes, columns, field instructions, indexes, relationships, default records and the scenarios that use it.</span></div>
            <textarea class="md" readonly x-model="tableAi"></textarea>
          </div>
        </div>
        </template>
      </section>
      <section x-show="!table" class="empty"><p>Select or add a table.</p></section>
    </main></template>

    <!-- 2 RELATIONSHIPS -->
    <template x-if="tab==='rels'"><main>
      <h2>Relationships</h2>
      <p class="hint">The <b>parent</b> ("one") side comes first. For one-to-many the foreign key lives on the child table. Many-to-many creates a junction table.</p>
      <div class="row"><input class="wide" x-model="relQ" placeholder="Filter relationships by table name…"><span class="hint" x-text="relsFiltered().length+' of '+s.relationships.length"></span></div>
      <template x-for="r in relsFiltered()" :key="r.id">
        <div class="card">
          <div class="row sum"><b x-text="relText(r)"></b><small x-show="r.label" x-text="'· '+r.label"></small><small x-text="'· delete: '+r.on_delete"></small>
            <span class="grow"></span><button @click="r._open=!r._open" x-text="r._open?'Close':'Edit'"></button><button class="danger" @click="del('relationships',r,'Delete this relationship?')">✕</button></div>
          <template x-if="r._open"><div>
          <div class="row">
            <select x-model.number="r.from_table_id" @change="save('relationships',r)"><template x-for="t in s.tables" :key="t.id"><option :value="t.id" x-text="t.name"></option></template></select>
            <select x-model="r.type" @change="save('relationships',r)">
              <option value="one_to_many">has many →</option><option value="one_to_one">has one →</option><option value="many_to_many">⇄ many-to-many</option>
            </select>
            <select x-model.number="r.to_table_id" @change="save('relationships',r)"><template x-for="t in s.tables" :key="t.id"><option :value="t.id" x-text="t.name"></option></template></select>
          </div>
          <div class="row">
            <label x-show="r.type!=='many_to_many'">FK column <input x-model="r.fk_name" @change="save('relationships',r)" :placeholder="fkDefault(r)"></label>
            <label x-show="r.type==='many_to_many'">Junction table <input x-model="r.pivot_table" @change="save('relationships',r)" placeholder="auto"></label>
            <label x-show="r.type!=='many_to_many'" class="chk"><input type="checkbox" x-model="r.nullable" @change="save('relationships',r)"> FK nullable</label>
            <label>On delete <select x-model="r.on_delete" @change="save('relationships',r)"><template x-for="a in actions"><option x-text="a"></option></template></select></label>
            <label>On update <select x-model="r.on_update" @change="save('relationships',r)"><template x-for="a in actions"><option x-text="a"></option></template></select></label>
            <label class="wide">Label <input x-model="r.label" @change="save('relationships',r)" placeholder="e.g. author of the post"></label>
          </div>
          <label class="ai">AI instructions <textarea rows="2" x-model="r.ai_instructions" @change="save('relationships',r)"></textarea></label>
          </div></template>
        </div>
      </template>
      <div class="row add"><button class="primary" @click="addRel()" :disabled="s.tables.length<1">+ Add relationship</button><em x-show="!s.tables.length">Add tables first.</em></div>
    </main></template>

    <!-- 3 NORMALIZED -->
    <template x-if="tab==='norm'"><main>
      <h2>Normalized view</h2>
      <p class="hint">What the database will really contain: keys only, foreign keys as columns, many-to-many as junction tables.</p>
      <div class="row">
        <label class="chk"><input type="checkbox" x-model="normAll" @change="loadNorm()"> show all columns</label>
        <template x-for="g in s.tags" :key="g.id"><button class="pill" :class="{sel: normTags.includes(g.id)}" :style="normTags.includes(g.id)?'background:'+g.color+';color:#fff':''" @click="toggleIn(normTags,g.id)" x-text="g.name"></button></template>
      </div>
      <div class="cards">
        <template x-for="t in normFiltered()" :key="t.id">
          <div class="ntable" :class="{virtual:t.virtual}">
            <h4><span x-text="t.name"></span> <small x-show="t.virtual">junction</small>
              <span class="dots"><template x-for="g in t.tag_ids" :key="g"><i :style="'background:'+tagColor(g)"></i></template></span></h4>
            <template x-for="c in t.columns" :key="c.name">
              <div class="ncol">
                <b class="key" x-text="c.key"></b><span x-text="c.name"></span>
                <small x-text="c.type+(c.nullable?' ?':'')+(c.unique&&!c.key.includes('PK')?' uniq':'')"></small>
                <small class="ref" x-show="c.references" x-text="'→ '+c.references"></small>
              </div>
            </template>
          </div>
        </template>
      </div>
      <h3>Foreign keys</h3>
      <table class="grid"><thead><tr><th>Table</th><th>Column</th><th>References</th><th>On delete</th><th>On update</th></tr></thead>
        <tbody><template x-for="e in norm.edges" :key="e.relationship_id+e.column+e.from"><tr>
          <td x-text="nname(e.from)"></td><td x-text="e.column"></td><td x-text="e.references"></td><td x-text="e.on_delete"></td><td x-text="e.on_update"></td></tr></template></tbody></table>
    </main></template>

    <!-- 5 SCENARIOS -->
    <template x-if="tab==='scen'"><main class="split">
      <aside>
        <div class="row add"><input x-model="nscen" placeholder="New scenario name" @keydown.enter="addScenario()"><button class="primary" @click="addScenario()">Add</button></div>
        <template x-for="sc in s.scenarios" :key="sc.id"><div class="item" :class="{on: sc.id===sid}" @click="sid=sc.id"><b x-text="sc.name"></b><small x-text="sc.steps.length+' steps'"></small></div></template>
        <em x-show="!s.tags.length">Scenarios need a tag — add one in the Tags tab.</em>
      </aside>
      <section x-show="scen">
        <template x-if="scen"><div>
          <div class="row"><label class="wide">Name <input x-model="scen.name" @change="save('scenarios',scen)"></label><button class="danger" @click="del('scenarios',scen,'Delete scenario '+scen.name+'?')">Delete</button>
            <button @click="openGraph(scen.id)">Show in graph</button></div>
          <label>Description — how a user would use the finished database to get something done <textarea rows="3" x-model="scen.description" @change="save('scenarios',scen)"></textarea></label>
          <label class="ai">AI instructions for the generated test <textarea rows="2" x-model="scen.ai_instructions" @change="save('scenarios',scen)" placeholder="e.g. Use Pest, fake the payment gateway, assert the stock table decreases…"></textarea></label>
          <div class="tagpick">Tags (at least one):
            <template x-for="g in s.tags" :key="g.id"><label class="pill" :style="scen.tag_ids.includes(g.id) ? 'background:'+g.color+';color:#fff' : ''">
              <input type="checkbox" :checked="scen.tag_ids.includes(g.id)" @change="toggleTag(scen,g.id,'scenarios',$event)"><span x-text="g.name"></span></label></template>
          </div>
          <h3>Steps</h3>
          <template x-for="(st,i) in scen.steps" :key="st.id">
            <div class="card step">
              <div class="row"><b class="num" x-text="i+1"></b><input class="wide" x-model="st.title" @change="saveStep(st)" placeholder="Step title">
                <button @click="moveStep(i,-1)" :disabled="i===0">↑</button><button @click="moveStep(i,1)" :disabled="i===scen.steps.length-1">↓</button>
                <button class="danger" @click="del('steps',st,'Delete this step?')">✕</button></div>
              <label>What happens in this step <textarea rows="2" x-model="st.description" @change="saveStep(st)"></textarea></label>
              <div class="tagpick">Tables highlighted:
                <template x-for="t in s.tables" :key="t.id"><label class="pill" :class="{sel: stepHas(st,t.id)}"><input type="checkbox" :checked="stepHas(st,t.id)" @change="toggleStepTable(st,t.id)"><span x-text="t.name"></span></label></template>
              </div>
              <template x-for="x in st.tables" :key="x.id"><label class="effect"><b x-text="tname(x.id)"></b> is affected how?
                <input x-model="x.effect" @change="saveStep(st)" placeholder="e.g. a new row is inserted with status=pending"></label></template>
            </div>
          </template>
          <button @click="addStep()">+ Add step</button>
        </div></template>
      </section>
      <section x-show="!scen" class="empty"><p>Select or add a scenario.</p></section>
    </main></template>

    <!-- 4 AI -->
    <template x-if="tab==='ai'"><main>
      <h2>AI build instructions</h2>
      <label>Instructions that apply to the whole database <textarea rows="3" x-model="s.project.ai_instructions" @change="saveProject()" placeholder="Framework version, naming conventions, ID strategy, tenancy, soft-delete policy…"></textarea></label>
      <label>Description <textarea rows="2" x-model="s.project.description" @change="saveProject()"></textarea></label>
      <div class="row">
        <span>Include:</span>
        <label class="chk"><input type="checkbox" x-model="aiSchema" @change="loadAi()"> schema</label>
        <label class="chk"><input type="checkbox" x-model="aiTests" @change="loadAi()"> scenarios as tests</label>
        <span>Only tags:</span>
        <template x-for="g in s.tags" :key="g.id"><button class="pill" :class="{sel: aiTags.includes(g.id)}" :style="aiTags.includes(g.id)?'background:'+g.color+';color:#fff':''" @click="toggleIn(aiTags,g.id); loadAi()" x-text="g.name"></button></template>
        <span class="grow"></span>
        <button class="primary" @click="copyAi()">Copy</button><button @click="downloadAi()">Download .md</button>
      </div>
      <textarea class="md" readonly x-model="ai"></textarea>
    </main></template>
  </div>
  </template>

  <!-- AI instructions editor: opened by the ✦ icons -->
  <template x-if="aiEdit"><div class="modalback" @click.self="closeAi()" @keydown.escape.window="closeAi()">
    <div class="modal"><h3>AI instructions <small x-text="aiEdit.title"></small></h3>
      <textarea rows="10" :readonly="!canEdit" x-model="aiEdit.obj.ai_instructions" x-init="$nextTick(() => $el.focus())" placeholder="Tell the AI anything it needs to build this correctly: format, generation rules, business meaning, edge cases…"></textarea>
      <div class="row"><button class="primary" @click="closeAi()" x-text="canEdit ? 'Done' : 'Close'"></button><button @click="aiEdit.obj.ai_instructions = ''" x-show="canEdit">Clear</button><span class="hint">Saved when you press Done or click outside.</span></div></div>
  </div></template>

  <!-- GRAPH -->
  <div class="graph" x-show="graphOpen" x-cloak x-ref="graphBox">
    <div class="gbar">
      <b>View</b>
      <span class="find">
        <input type="search" x-model="gfind" @input="findTables()" @keydown.enter="findNext($event.shiftKey?-1:1)" placeholder="Find table…" title="Any part of a table name. Enter goes to the next match, Esc clears." aria-label="Find table">
        <div class="findbox" x-show="gfind.trim()" x-cloak>
          <small x-text="found().length ? found().length+' found · Enter for next' : 'No table matches'"></small>
          <template x-for="(t,i) in found()" :key="t.id"><button :class="{on: i===gfi}" @click="gfi=i; showFound(t.id)" x-text="t.name"></button></template>
        </div>
      </span>
      <label class="chk" title="Flatten the current tag into a 2D diagram. Uncheck to return to the 3D view."><input type="checkbox" :checked="g2d" @change="set2d($event.target.checked)"> 2D view of current tag</label>
      <label class="chk"><input type="checkbox" x-model="gnorm" @change="graphData()"> normalized (junction tables)</label>
      <label class="chk"><input type="checkbox" x-model="gcols" @change="graphData()"> show columns</label>
      <select x-model.number="gscen" @change="startScenario()"><option value="0">Scenario highlight: none</option>
        <template x-for="sc in s.scenarios" :key="sc.id"><option :value="sc.id" x-text="sc.name"></option></template></select>
      <span class="grow"></span>
      <button x-show="gmode==='3d'" @click="gaction('rot-')" title="Rotate the 3D view to the left (also: right-drag, or Ctrl / Alt-drag)" aria-label="Rotate left">⟲</button>
      <button x-show="gmode==='3d'" @click="gaction('rot+')" title="Rotate the 3D view to the right" aria-label="Rotate right">⟳</button>
      <button x-show="gmode==='3d'" @click="gaction('reset')">Reset view</button>
      <button :class="{on: kmOpen}" @click="kmOpen=!kmOpen; if(!kmOpen) stopCapture()">Key map<span x-show="kmDirty"> •</span></button>
      <button @click="relayout()">Re-layout</button>
      <select x-model="garr" @change="arrange(garr); garr=''" title="Arrange the tables of this view (all tags, or the one tag) so none overlap. One step back is kept." aria-label="Arrange tables">
        <option value="">Arrange…</option>
        <template x-for="[g, kinds] in arrangeGroups()" :key="g"><optgroup :label="g"><template x-for="[id, k] in kinds" :key="id"><option :value="id" :title="k.hint" x-text="k.label"></option></template></optgroup></template></select>
      <button x-show="arrUndo" @click="undoArrange()" title="Put the tables back where they were before the last arrangement">Undo arrange</button>
      <button @click="toggleFull()">Full screen</button>
      <button class="danger" @click="closeGraph()">Close</button>
    </div>
    <div class="gtags">
      <span class="tagnav" title="Focus a tag: the other tables fade and the view slides to it">Focus tag
        <button class="mini" @click="tagFocus(-1)">◀</button><b x-text="gtagName || 'all'"></b><button class="mini" @click="tagFocus(1)">▶</button></span>
      Filter:
      <span class="tagnav" title="Step through the tags, showing one at a time. Past the last (or first) tag shows all again."><button class="mini" @click="stepFilter(-1)">◀</button><button class="mini" @click="stepFilter(1)">▶</button></span>
      <template x-for="g in s.tags" :key="g.id"><button class="pill" :class="{sel: gtags.includes(g.id)}" :style="gtags.includes(g.id)?'background:'+g.color+';color:#fff':''" @click="toggleIn(gtags,g.id); redraw()" x-text="g.name"></button></template>
      <button class="mini" @click="gtags=[]; redraw()" x-show="gtags.length">clear</button>
      <span class="gctl">
        <label>Controls
          <select x-model="gcontrol" @change="gcontrol=$event.target.value; setControl(); $event.target.blur()"><template x-for="c in schemes" :key="c.id"><option :value="c.id" x-text="c.label"></option></template></select></label>
        <label title="Sensitivity">Speed <input type="range" min="0.3" max="3" step="0.1" x-model="gsens" @input="gsens=$event.target.value; setControl()" @change="$event.target.blur()"></label>
        <span class="hint" x-text="controlHint()"></span>
        <span class="hint status" x-show="gstatus" x-text="gstatus"></span>
      </span>
    </div>
    <div class="gstage">
    <div class="kmap" x-show="kmOpen" x-cloak x-effect="if (kmOpen && kmTab==='gamepad') watchPads()">
      <div class="kmhead"><b>Key map</b><span class="grow"></span>
        <div class="seg"><button :class="{on:kmTab==='keyboard'}" @click="stopCapture(); kmTab='keyboard'">Keyboard</button><button :class="{on:kmTab==='gamepad'}" @click="stopCapture(); kmTab='gamepad'">Controller</button></div>
        <button @click="kmOpen=false; stopCapture()">✕</button></div>
      <p class="hint">Click <b>+ Add</b> to give an action another input, or <b>Change</b> to replace its inputs, then press the key / button (or push a stick). Esc cancels. The mouse is not remappable.</p>
      <template x-for="grp in kmGroups()" :key="grp.name">
        <div><h5 x-text="grp.name"></h5>
          <template x-for="a in grp.actions" :key="a.id">
            <div class="kmrow">
              <span class="kmlabel" x-text="a.label"></span>
              <span class="chips">
                <template x-for="sp in (km[kmTab][a.id]||[])" :key="sp"><span class="chip"><span x-text="inputLabel(kmTab, sp)"></span><button @click="unbind(kmTab, a.id, sp)" title="Remove">✕</button></span></template>
                <em x-show="!(km[kmTab][a.id]||[]).length">not set</em>
              </span>
              <template x-if="capture && capture.action===a.id && capture.scheme===kmTab"><span class="listen" x-text="kmTab==='keyboard' ? 'Press a key…' : 'Press a button or push a stick…'"></span></template>
              <template x-if="!(capture && capture.action===a.id && capture.scheme===kmTab)"><span class="kmbtns"><button @click="startCapture(kmTab, a.id, 'add')">+ Add</button><button @click="startCapture(kmTab, a.id, 'replace')">Change</button></span></template>
            </div>
          </template></div>
      </template>
      <p class="padinfo" x-show="kmTab==='gamepad'" x-text="padInfo"></p>
      <div class="row" x-show="kmTab==='gamepad'"><label class="chk">Stick dead zone <input type="range" min="0" max="0.6" step="0.01" x-model.number="km.settings.deadzone" @input="kmDirty=true; applyKm()"> <span x-text="Math.round(km.settings.deadzone*100)+'%'"></span></label></div>
      <div class="row kmfoot">
        <button class="primary" :disabled="!kmDirty" @click="saveKm()">Save to my profile</button>
        <button @click="exportKm()">Export file…</button>
        <label class="btn">Import file…<input type="file" accept="application/json,.json" @change="importKm($event)" hidden></label>
        <button class="danger" @click="resetKm(kmTab)">Reset <span x-text="kmTab==='keyboard'?'keyboard':'controller'"></span> to defaults</button>
        <span class="hint" x-show="kmDirty">Unsaved changes</span>
      </div>
    </div>
<div class="cvwrap" x-ref="stage"><canvas x-ref="cv"></canvas></div>
      <div class="rcol">
      <!-- scenario walk-through: above the side panel -->
      <div class="scard" x-show="gscenObj()" x-cloak>
        <div class="shead"><b x-text="gscenObj()?.name"></b><span class="grow"></span>
          <button class="mini" @click="stepTo(gstep-1)" :disabled="gstep<=-1" title="Previous step">◀</button>
          <span class="snum" x-text="gstep<0 ? 'all steps' : 'step '+(gstep+1)+' / '+(gscenObj()?.steps.length||0)"></span>
          <button class="mini" @click="stepTo(gstep+1)" :disabled="gstep>=(gscenObj()?.steps.length||0)-1" title="Next step">▶</button>
          <button class="mini" @click="stopScenario()" title="Stop the scenario and go back to the table data">✕</button></div>
        <div class="sbody2" x-html="gnote()"></div>
      </div>
      <!-- no table selected: statistics of the selected tag, or of the whole database -->
      <template x-if="!psel"><div class="tpanel stats">
        <template x-if="ptag"><div class="tbody sbody">
          <div class="thead"><i class="dot" :style="'background:'+ptag.color"></i><b x-text="ptag.name"></b><small>tag</small><span class="grow"></span>
            <button class="mini" title="Deselect the tag" x-show="!g2d" @click="deselectTag()">✕</button></div>
          <p class="desc" x-show="ptag.description" x-text="ptag.description"></p>
          <template x-for="st in [tagStats(ptag.id)]" :key="ptag.id">
            <div>
              <div class="kv"><template x-for="r in st.rows" :key="r[0]"><div><b x-text="r[1]"></b><span x-text="r[0]"></span></div></template></div>
              <h5>Tables <i x-text="st.tables.length"></i> <small class="hint">click to select</small></h5>
              <div class="lst"><template x-for="t in st.tables" :key="t.id"><button class="link" @click="goto(t.id)"><span x-text="t.name"></span><small x-text="t.info"></small></button></template></div>
              <h5 x-show="st.links.length">Connections to other tags</h5>
              <div class="lst"><template x-for="l in st.links" :key="l.id"><button class="link" @click="selectTagClick(l.id)"><span class="dot" :style="'background:'+l.color"></span><span x-text="l.name"></span><small x-text="l.n+' relationship'+(l.n>1?'s':'')"></small></button></template></div>
              <h5 x-show="st.scen.length">Scenarios <i x-text="st.scen.length"></i></h5>
              <div class="lst"><template x-for="c in st.scen" :key="c.id"><div class="li"><span x-text="c.name"></span><small x-text="c.steps+' steps'"></small></div></template></div>
            </div>
          </template>
        </div></template>
        <template x-if="!ptag"><div class="tbody sbody">
          <div class="thead"><b x-text="s.project?.name || 'Database'"></b><small>database</small></div>
          <p class="desc" x-show="s.project?.description" x-text="s.project?.description"></p>
          <template x-for="st in [dbStats()]" :key="1">
            <div>
              <div class="kv"><template x-for="r in st.rows" :key="r[0]"><div><b x-text="r[1]"></b><span x-text="r[0]"></span></div></template></div>
              <h5>Design coverage</h5>
              <div class="lst"><template x-for="r in st.cover" :key="r[0]"><div class="li"><span x-text="r[0]"></span><div class="bar"><i :style="'width:'+r[1]+'%'"></i></div><small x-text="r[1]+'%'"></small></div></template></div>
              <h5>Tables per tag <small class="hint">click to select</small></h5>
              <div class="lst"><template x-for="g in st.tags" :key="g.id"><button class="link" @click="selectTagClick(g.id)"><span class="dot" :style="'background:'+g.color"></span><span x-text="g.name"></span><small x-text="g.n+' tables'"></small></button></template></div>
              <h5 x-show="st.busy.length">Most connected tables</h5>
              <div class="lst"><template x-for="t in st.busy" :key="t.id"><button class="link" @click="goto(t.id)"><span x-text="t.name"></span><small x-text="t.n+' relationships'"></small></button></template></div>
              <h5 x-show="st.loose.length">Tables with no relationships</h5>
              <div class="lst"><template x-for="t in st.loose" :key="t.id"><button class="link" @click="goto(t.id)"><span x-text="t.name"></span></button></template></div>
              <p class="hint pad">Click a table to see its details, or a tag tab to see that tag.</p>
            </div>
          </template>
        </div></template>
      </div></template>
      <template x-if="psel"><div class="tpanel">
        <div class="thead"><b x-text="psel.name"></b><small x-show="psel.junction">junction table</small><span class="grow"></span>
          <button class="mini" title="Deselect" @click="clearSel()">✕</button></div>
        <div class="trel" x-show="sedge"><b>Relationship</b> <span x-text="sedge"></span></div>
        <div class="ttabs">
          <button :class="{on: ptab==='info'}" @click="ptab='info'">Information</button>
          <button :class="{on: ptab==='fields'}" @click="ptab='fields'">Fields <i x-text="ptable ? ptable.fields.length : 0"></i></button>
          <button :class="{on: ptab==='ai'}" @click="ptab='ai'">AI instructions</button>
          <button :class="{on: ptab==='parents'}" @click="ptab='parents'">Parents <i x-text="pparents.length"></i></button>
          <button :class="{on: ptab==='children'}" @click="ptab='children'">Children <i x-text="pchildren.length"></i></button>
          <button :class="{on: ptab==='scen'}" @click="ptab='scen'">Scenarios <i x-text="tscenCount()"></i></button>
        </div>
        <div class="tbody" x-show="ptab==='info'">
          <div class="ttags"><span class="hint">Tags — click to filter / unfilter:</span>
            <template x-for="id in psel.tags" :key="id"><button class="pill" :class="{sel: gtagName===tagName(id)}" :style="'border-color:'+tagColor(id)+';'+(gtagName===tagName(id)?'background:'+tagColor(id)+';color:#fff':'')" @click="selectTagClick(id)" x-text="tagName(id)" title="Select this tag (click again to deselect)"></button></template>
            <em x-show="!psel.tags.length" class="hint">none</em></div>
          <template x-if="ptable"><div>
            <p class="desc" x-text="ptable.description || 'No description.'"></p>
            <div class="flags"><span x-show="ptable.auto_id">auto id</span><span x-show="ptable.has_timestamps">timestamps</span><span x-show="ptable.soft_deletes">soft deletes</span>
              <span x-text="ptable.fields.length+' fields'"></span><span x-text="pparents.length+' parents'"></span><span x-text="pchildren.length+' children'"></span></div>
          </div></template>
          <p class="desc" x-show="!ptable">Junction table created for a many-to-many relationship. It only holds the two keys that join its parents.</p>
          <h4 class="rel" x-text="'Parents ('+pparents.length+')'"></h4>
          <p class="hint" x-show="!pparents.length">None.</p>
          <template x-for="p in pparents" :key="p.id+p.text"><button class="link" @click="goto(p.id)"><span class="lname"><b x-text="p.name"></b><span class="dots"><template x-for="t in p.tags" :key="t"><i :style="'background:'+tagColor(t)"></i></template></span></span><small x-text="p.text"></small></button></template>
          <h4 class="rel" x-text="'Children ('+pchildren.length+')'"></h4>
          <p class="hint" x-show="!pchildren.length">None.</p>
          <template x-for="p in pchildren" :key="p.id+p.text+p.kind"><button class="link" @click="goto(p.id)"><span class="lname"><b x-text="p.name"></b><em x-show="p.kind" x-text="p.kind"></em><span class="dots"><template x-for="t in p.tags" :key="t"><i :style="'background:'+tagColor(t)"></i></template></span></span><small x-text="p.text"></small></button></template>
        </div>
        <div class="tbody" x-show="ptab==='fields'">
          <template x-if="ptable"><div>
            <p class="hint" x-show="!ptable.fields.length">No fields yet.</p>
            <template x-for="f in ptable.fields" :key="f.id"><div class="fcard">
              <div class="fl"><b x-text="f.name"></b><small x-text="fieldType(f)"></small><em class="req" x-text="f.nullable ? 'nullable' : 'required'"></em><span x-text="fieldFlags(f)"></span>
                <button class="aiicon" :class="{full: f.ai_instructions}" @click="f._show = !f._show" title="AI instructions — click to show"><span>✦</span></button></div>
              <p class="desc pre" x-show="f.description" x-text="f.description"></p>
              <p class="ai pre" x-show="f._show"><em>AI:</em> <span x-text="f.ai_instructions || 'No AI instructions for this field.'"></span></p>
            </div></template>
          </div></template>
          <p class="desc" x-show="!ptable">A junction table has no designed fields; its columns are the two foreign keys.</p>
        </div>
        <div class="tbody" x-show="ptab==='ai'">
          <template x-if="ptable && ptable.ai_instructions"><p class="desc pre ai" x-text="ptable.ai_instructions"></p></template>
          <p class="hint" x-show="!ptable || !ptable.ai_instructions">No AI instructions for this table. Add them in the Tables tab.</p>
        </div>
        <div class="tbody" x-show="ptab==='parents'">
          <p class="hint" x-show="!pparents.length">No parents: this table does not point at any other table.</p>
          <template x-for="p in pparents" :key="p.id+p.text"><button class="link" @click="goto(p.id)"><span class="lname"><b x-text="p.name"></b><span class="dots"><template x-for="t in p.tags" :key="t"><i :style="'background:'+tagColor(t)"></i></template></span></span><small x-text="p.text"></small></button></template>
        </div>
        <div class="tbody" x-show="ptab==='scen'">
          <p class="hint" x-show="!tscen().length">No scenario step uses this table yet. Add it to a step in the Scenarios tab.</p>
          <p class="hint" x-show="tscen().length">What this table must be able to do, from every scenario. Click a step to play it.</p>
          <template x-for="sc in tscen()" :key="sc.id">
            <div class="tsc"><div class="tsch"><b x-text="sc.name"></b><small x-text="sc.steps.length+' step'+(sc.steps.length>1?'s':'')"></small></div>
              <template x-for="st in sc.steps" :key="st.i">
                <button class="link tstep" :class="{on: gscen===sc.id && gstep===st.i}" @click="playStep(sc.id, st.i)">
                  <span class="lname"><em x-text="'step '+(st.i+1)"></em><b x-text="st.title"></b></span>
                  <small class="pre" x-text="st.effect || st.description"></small></button>
              </template></div>
          </template>
        </div>
        <div class="tbody" x-show="ptab==='children'">
          <p class="hint" x-show="!pchildren.length">No children: no other table points at this one.</p>
          <template x-for="p in pchildren" :key="p.id+p.text+p.kind"><button class="link" @click="goto(p.id)"><span class="lname"><b x-text="p.name"></b><em x-show="p.kind" x-text="p.kind"></em><span class="dots"><template x-for="t in p.tags" :key="t"><i :style="'background:'+tagColor(t)"></i></template></span></span><small x-text="p.text"></small></button></template>
        </div>
      </div></template>
      </div></div>
  </div>
</div>
@endverbatim
</body>
</html>
