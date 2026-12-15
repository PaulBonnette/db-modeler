<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="{{ csrf_token() }}">
<title>AI DB Modeler</title>
<link rel="stylesheet" href="{{ route('ai-db-modeler.asset', 'app.css') }}">
<script>window.ADM = { base: @json($base) + '/api', home: @json(url('/')) };</script>
<script src="{{ route('ai-db-modeler.asset', 'app.js') }}"></script>
<script defer src="{{ route('ai-db-modeler.asset', 'alpine.min.js') }}"></script>
</head>
<body>
@verbatim
<div x-data="modeler()" x-init="init()" x-cloak class="app">
  <header class="top">
    <strong class="brand">AI DB Modeler</strong>
    <select x-model.number="pid" @change="loadProject()">
      <option value="">— choose a database —</option>
      <template x-for="p in projects" :key="p.id"><option :value="p.id" x-text="p.name"></option></template>
    </select>
    <button @click="newProject()">+ New database</button>
    <button @click="renameProject()" x-show="s">Rename</button>
    <button class="danger" @click="deleteProject()" x-show="s">Delete</button>
    <span class="grow"></span>
    <span class="toast" x-show="msg" x-text="msg" :class="{err: msgErr}"></span>
    <button class="primary" x-show="s" @click="openGraph()">⛶ Graph (full screen)</button>
  </header>

  <template x-if="!s"><main class="empty"><h2>No database selected</h2><p>Create a new database design, or choose one above.</p></main></template>

  <template x-if="s">
  <div class="body">
    <nav class="tabs">
      <template x-for="t in tabs" :key="t[0]">
        <button :class="{on: tab===t[0]}" @click="tab=t[0]; if(t[0]==='norm') loadNorm(); if(t[0]==='ai') loadAi()" x-text="t[1]"></button>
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
        <template x-for="t in s.tables" :key="t.id">
          <div class="item" :class="{on: t.id===tid}" @click="tid=t.id">
            <b x-text="t.name"></b>
            <span class="dots"><template x-for="g in t.tag_ids" :key="g"><i :style="'background:'+tagColor(g)"></i></template></span>
            <small x-text="t.fields.length+' fields'"></small>
          </div>
        </template>
      </aside>
      <section x-show="table">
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
          <label class="ai">AI instructions for this table <textarea rows="3" x-model="table.ai_instructions" @change="save('tables',table)" placeholder="Anything the AI must know to build this table: conventions, business rules, seed data, model behaviour…"></textarea></label>
          <div class="tagpick">Tags:
            <template x-for="g in s.tags" :key="g.id">
              <label class="pill" :style="table.tag_ids.includes(g.id) ? 'background:'+g.color+';color:#fff' : ''">
                <input type="checkbox" :checked="table.tag_ids.includes(g.id)" @change="toggleTag(table,g.id)"><span x-text="g.name"></span>
              </label>
            </template>
            <em x-show="!s.tags.length">Define tags in the Tags tab first.</em>
          </div>

          <h3>Fields</h3>
          <div class="fields">
            <div class="fh"><span>Name</span><span>Type</span><span>Length</span><span>Default</span><span title="Null">Null</span><span>PK</span><span>Uniq</span><span>Idx</span><span>Uns</span><span></span></div>
            <template x-for="f in table.fields" :key="f.id">
              <div class="frow">
                <div class="fr">
                  <input x-model="f.name" @change="save('fields',f)">
                  <select x-model="f.type" @change="save('fields',f)"><template x-for="ty in s.types" :key="ty"><option x-text="ty"></option></template></select>
                  <input x-model="f.length" @change="save('fields',f)" :placeholder="f.type==='decimal'?'10,2':f.type==='string'?'255':''">
                  <input x-model="f.default" @change="save('fields',f)">
                  <input type="checkbox" x-model="f.nullable" @change="save('fields',f)">
                  <input type="checkbox" x-model="f.is_primary" @change="save('fields',f)">
                  <input type="checkbox" x-model="f.is_unique" @change="save('fields',f)">
                  <input type="checkbox" x-model="f.is_indexed" @change="save('fields',f)">
                  <input type="checkbox" x-model="f.is_unsigned" @change="save('fields',f)">
                  <span><button class="mini" @click="f._open=!f._open" :class="{on:f.ai_instructions||f.description}" title="Description and AI instructions">✎</button>
                  <button class="mini danger" @click="del('fields',f,'Delete field '+f.name+'?')">✕</button></span>
                </div>
                <div class="fx" x-show="f._open">
                  <label x-show="f.type==='enum'">Enum values (comma separated) <input x-model="f.options" @change="save('fields',f)"></label>
                  <label>Description <input x-model="f.description" @change="save('fields',f)"></label>
                  <label class="ai">AI instructions for this field <textarea rows="2" x-model="f.ai_instructions" @change="save('fields',f)" placeholder="e.g. Store money in cents, validate with a regex, generate with faker->…"></textarea></label>
                </div>
              </div>
            </template>
          </div>
          <button @click="addField()">+ Add field</button>

          <h3>Indexes &amp; constraints</h3>
          <template x-for="c in table.constraints" :key="c.id">
            <div class="row">
              <select x-model="c.kind" @change="save('constraints',c)"><template x-for="k in ['index','unique','primary','fulltext','check']"><option x-text="k"></option></template></select>
              <input x-model="c.name" @change="save('constraints',c)" placeholder="name (optional)">
              <template x-if="c.kind!=='check'"><input class="wide" :value="(c.columns||[]).join(', ')" @change="c.columns=$event.target.value.split(',').map(x=>x.trim()).filter(Boolean); save('constraints',c)" placeholder="columns, comma separated"></template>
              <template x-if="c.kind==='check'"><input class="wide" x-model="c.expression" @change="save('constraints',c)" placeholder="expression, e.g. price >= 0"></template>
              <input class="wide" x-model="c.ai_instructions" @change="save('constraints',c)" placeholder="AI instructions">
              <button class="danger" @click="del('constraints',c,'Delete this constraint?')">✕</button>
            </div>
          </template>
          <button @click="addConstraint()">+ Add index / constraint</button>

          <h3>Relationships of this table</h3>
          <template x-for="r in relsOf(table.id)" :key="r.id"><div class="rel" x-text="relText(r)"></div></template>
          <em x-show="!relsOf(table.id).length">None yet — define them in the Relationships tab.</em>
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

  <!-- GRAPH -->
  <div class="graph" x-show="graphOpen" x-cloak x-ref="graphBox">
    <div class="gbar">
      <b>Graph</b>
      <div class="seg"><button :class="{on:gmode==='2d'}" @click="setMode('2d')">2D</button><button :class="{on:gmode==='3d'}" @click="setMode('3d')">3D (tags = layers)</button></div>
      <label class="chk"><input type="checkbox" x-model="gnorm" @change="graphData()"> normalized (junction tables)</label>
      <label class="chk"><input type="checkbox" x-model="gcols" @change="graphData()"> show columns</label>
      <select x-model.number="gscen" @change="gstep=-1; redraw()"><option value="0">Scenario highlight: none</option>
        <template x-for="sc in s.scenarios" :key="sc.id"><option :value="sc.id" x-text="sc.name"></option></template></select>
      <template x-if="gscenObj()"><span class="stepper"><button @click="stepTo(gstep-1)" :disabled="gstep<=-1">◀</button>
        <span x-text="gstep<0 ? 'all steps' : 'Step '+(gstep+1)+'/'+gscenObj().steps.length"></span>
        <button @click="stepTo(gstep+1)" :disabled="gstep>=gscenObj().steps.length-1">▶</button></span></template>
      <span class="grow"></span>
      <button x-show="gmode==='3d'" @click="gaction('reset')">Reset view</button>
      <button :class="{on: kmOpen}" @click="kmOpen=!kmOpen; if(!kmOpen) stopCapture()">Key map<span x-show="kmDirty"> •</span></button>
      <button @click="relayout()">Re-layout</button>
      <button @click="toggleFull()">Full screen</button>
      <button class="danger" @click="closeGraph()">Close</button>
    </div>
    <div class="gtags">
      <span class="tagnav" title="Focus a tag: the other tables fade and the view slides to it">Focus tag
        <button class="mini" @click="tagFocus(-1)">◀</button><b x-text="gtagName || 'all'"></b><button class="mini" @click="tagFocus(1)">▶</button></span>
      Filter:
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
    <div class="gstage" x-ref="stage">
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
<canvas x-ref="cv"></canvas>
      <div class="rcol">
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
        </div>
        <div class="tbody" x-show="ptab==='info'">
          <div class="ttags"><span class="hint">Tags — click to filter / unfilter:</span>
            <template x-for="id in psel.tags" :key="id"><button class="pill" :class="{sel: gtags.includes(id)}" :style="'border-color:'+tagColor(id)+';'+(gtags.includes(id)?'background:'+tagColor(id)+';color:#fff':'')" @click="toggleTagFilter(id)" x-text="(gtags.includes(id)?'✓ ':'')+tagName(id)"></button></template>
            <em x-show="!psel.tags.length" class="hint">none</em></div>
          <template x-if="ptable"><div>
            <p class="desc" x-text="ptable.description || 'No description.'"></p>
            <div class="flags"><span x-show="ptable.auto_id">auto id</span><span x-show="ptable.has_timestamps">timestamps</span><span x-show="ptable.soft_deletes">soft deletes</span>
              <span x-text="ptable.fields.length+' fields'"></span><span x-text="pparents.length+' parents'"></span><span x-text="pchildren.length+' children'"></span></div>
          </div></template>
          <p class="desc" x-show="!ptable">Junction table created for a many-to-many relationship. It only holds the two keys that join its parents.</p>
        </div>
        <div class="tbody" x-show="ptab==='fields'">
          <template x-if="ptable"><div>
            <p class="hint" x-show="!ptable.fields.length">No fields yet.</p>
            <template x-for="f in ptable.fields" :key="f.id"><div class="fcard">
              <div class="fl"><b x-text="f.name"></b><small x-text="fieldType(f)"></small><span x-text="fieldFlags(f)"></span></div>
              <p class="desc pre" x-show="f.description" x-text="f.description"></p>
              <p class="ai pre" x-show="f.ai_instructions"><em>AI:</em> <span x-text="f.ai_instructions"></span></p>
              <p class="hint" x-show="!f.ai_instructions">No AI instructions.</p>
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
        <div class="tbody" x-show="ptab==='children'">
          <p class="hint" x-show="!pchildren.length">No children: no other table points at this one.</p>
          <template x-for="p in pchildren" :key="p.id+p.text+p.kind"><button class="link" @click="goto(p.id)"><span class="lname"><b x-text="p.name"></b><em x-show="p.kind" x-text="p.kind"></em><span class="dots"><template x-for="t in p.tags" :key="t"><i :style="'background:'+tagColor(t)"></i></template></span></span><small x-text="p.text"></small></button></template>
        </div>
      </div></template>
      <div class="gnote" x-show="gnote()" x-html="gnote()"></div>
      </div></div>
  </div>
</div>
@endverbatim
</body>
</html>
