<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Http\Controllers;

use DbModeler\Models\Constraint;
use DbModeler\Models\DefaultRecord;
use DbModeler\Models\DesignTable;
use DbModeler\Models\Field;
use DbModeler\Models\Project;
use DbModeler\Models\Relationship;
use DbModeler\Models\Scenario;
use DbModeler\Models\ScenarioStep;
use DbModeler\Models\Tag;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** One small CRUD endpoint for every kind of thing in a project. Everything is scoped to the project in the URL. */
class ResourceController extends Controller
{
    protected const MODELS = [
        'tags' => Tag::class, 'tables' => DesignTable::class, 'fields' => Field::class,
        'constraints' => Constraint::class, 'relationships' => Relationship::class,
        'scenarios' => Scenario::class, 'steps' => ScenarioStep::class, 'records' => DefaultRecord::class,
    ];

    public function store(Request $request, Project $project, string $resource)
    {
        $data = $request->validate($this->rules($resource, $project, $request));

        $model = DB::transaction(function () use ($resource, $project, $data) {
            $model = self::MODELS[$resource]::create($this->defaults($resource, $project, Arr::except($data, ['tag_ids', 'tables'])));
            $this->sync($resource, $model, $data);

            return $model;
        });

        return response()->json(['data' => $model->fresh()], 201);
    }

    public function update(Request $request, Project $project, string $resource, int $id)
    {
        $model = self::MODELS[$resource]::inProject($project->id)->findOrFail($id);
        $rules = collect($this->rules($resource, $project, $request, $model))
            ->except(['table_id', 'scenario_id'])
            ->map(fn ($r) => array_merge(['sometimes'], (array) $r))->all();
        $data = $request->validate($rules);

        DB::transaction(function () use ($resource, $model, $data) {
            $model->update(Arr::except($data, ['tag_ids', 'tables']));
            $this->sync($resource, $model, $data);
        });

        return ['data' => $model->fresh()];
    }

    public function destroy(Project $project, string $resource, int $id)
    {
        self::MODELS[$resource]::inProject($project->id)->findOrFail($id)->delete();

        return response()->noContent();
    }

    /** Save the graph positions of many tables in one request. */
    public function positions(Request $request, Project $project)
    {
        $rows = $request->validate([
            'positions' => 'required|array|max:2000', 'positions.*.id' => 'required|integer',
            'positions.*.x' => 'required|numeric', 'positions.*.y' => 'required|numeric', 'positions.*.z' => 'nullable|numeric',
        ])['positions'];
        DB::transaction(function () use ($project, $rows) {
            foreach ($rows as $r) {
                DesignTable::inProject($project->id)->whereKey($r['id'])->update(['pos_x' => $r['x'], 'pos_y' => $r['y'], 'pos_z' => $r['z'] ?? null]);
            }
        });

        return response()->noContent();
    }

    /** Table notes: the only thing a notes_only user may change. Human notes, never sent to the AI. */
    public function notes(Request $request, Project $project, int $table)
    {
        $table = DesignTable::inProject($project->id)->findOrFail($table);
        $data = $request->validate(['notes' => ['nullable', 'string', 'max:20000']]);
        $table->update(['notes' => $data['notes'] ?? null]);

        return response()->json(['notes' => $table->notes]);
    }

    /** Add many default records at once (pasted from a spreadsheet). */
    public function importRecords(Request $request, Project $project, int $table)
    {
        $table = DesignTable::inProject($project->id)->findOrFail($table);
        $data = $request->validate([
            'rows' => ['required', 'array', 'max:2000'], 'rows.*' => ['array', 'max:100', $this->scalars()],
            'replace' => ['boolean'],
        ]);
        DB::transaction(function () use ($table, $data) {
            if ($data['replace'] ?? false) {
                $table->records()->delete();
            }
            $sort = (int) $table->records()->max('sort');
            foreach ($data['rows'] as $row) {
                $table->records()->create(['values' => $row, 'sort' => ++$sort]);
            }
        });

        return response()->json(['count' => count($data['rows'])], 201);
    }

    /** Values of a default record are plain text/numbers keyed by column name. */
    private function scalars(): \Closure
    {
        return function ($attribute, $value, $fail) {
            foreach ((array) $value as $k => $v) {
                if (! is_string($k) || ! preg_match('/^[A-Za-z_][A-Za-z0-9_]{0,63}$/', $k) || (! is_null($v) && ! is_scalar($v)) || strlen((string) $v) > 2000) {
                    return $fail("$attribute has a bad column name or value.");
                }
            }
        };
    }

    public function reorder(Request $request, Project $project, int $scenario)
    {
        $scenario = Scenario::inProject($project->id)->findOrFail($scenario);
        $ids = $request->validate(['ids' => 'required|array', 'ids.*' => 'integer'])['ids'];
        DB::transaction(function () use ($scenario, $ids) {
            foreach (array_values($ids) as $i => $id) {
                $scenario->steps()->whereKey($id)->update(['position' => $i + 1]);
            }
        });

        return response()->noContent();
    }

    protected function defaults(string $resource, Project $project, array $data): array
    {
        switch ($resource) {
            case 'tags':
                $data += ['sort' => (int) Tag::inProject($project->id)->max('sort') + 1];
                // no break
            case 'tables':
            case 'relationships':
            case 'scenarios':
                $data['project_id'] = $project->id;
                break;
            case 'records':
                $data += ['sort' => (int) DefaultRecord::where('table_id', $data['table_id'])->max('sort') + 1];
                break;
            case 'fields':
                $data += ['sort' => (int) Field::where('table_id', $data['table_id'])->max('sort') + 1];
                break;
            case 'steps':
                $data += ['position' => (int) ScenarioStep::where('scenario_id', $data['scenario_id'])->max('position') + 1];
                break;
        }

        return $data;
    }

    protected function sync(string $resource, Model $model, array $data): void
    {
        if (in_array($resource, ['tables', 'scenarios'], true) && array_key_exists('tag_ids', $data)) {
            $model->tags()->sync($data['tag_ids'] ?? []);
        }
        if ($resource === 'steps' && array_key_exists('tables', $data)) {
            $model->tables()->sync(collect($data['tables'] ?? [])->mapWithKeys(
                fn ($t) => [$t['id'] => ['effect' => $t['effect'] ?? null]])->all());
        }
    }

    protected function rules(string $resource, Project $project, Request $request, ?Model $m = null): array
    {
        $pid = $project->id;
        $tableExists = Rule::exists('dbm_tables', 'id')->where('project_id', $pid);
        $tagExists = Rule::exists('dbm_tags', 'id')->where('project_id', $pid);
        $text = ['nullable', 'string', 'max:20000'];
        $ident = ['required', 'string', 'max:64', 'regex:/^[A-Za-z][A-Za-z0-9_]*$/'];
        $identOpt = ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z][A-Za-z0-9_]*$/'];
        $bool = ['boolean'];
        $actions = ['required', Rule::in(['cascade', 'restrict', 'set null', 'no action'])];

        return match ($resource) {
            'tags' => [
                'name' => ['required', 'string', 'max:80', Rule::unique('dbm_tags', 'name')->where('project_id', $pid)->ignore($m?->id)],
                'color' => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/'],
                'description' => $text,
                'sort' => ['nullable', 'integer', 'min:0'],
            ],
            'tables' => [
                'name' => [...$ident, Rule::unique('dbm_tables', 'name')->where('project_id', $pid)->ignore($m?->id)],
                'description' => $text, 'ai_instructions' => $text,
                'auto_id' => $bool, 'has_timestamps' => $bool, 'soft_deletes' => $bool,
                'pos_x' => ['nullable', 'numeric'], 'pos_y' => ['nullable', 'numeric'], 'pos_z' => ['nullable', 'numeric'],
                'tag_ids' => ['nullable', 'array'], 'tag_ids.*' => [$tagExists],
            ],
            'fields' => [
                'table_id' => ['required', $tableExists],
                'name' => [...$ident, Rule::unique('dbm_fields', 'name')->where('table_id', $m?->table_id ?? $request->input('table_id'))->ignore($m?->id)],
                'type' => ['required', Rule::in(config('db-modeler.types'))],
                'length' => ['nullable', 'string', 'max:20'], 'options' => ['nullable', 'string', 'max:500'],
                'nullable' => $bool, 'is_unsigned' => $bool, 'is_primary' => $bool, 'is_unique' => $bool, 'is_indexed' => $bool,
                'auto_increment' => $bool, 'is_hidden' => $bool, 'is_fillable' => $bool, 'is_searchable' => $bool, 'is_title' => $bool,
                'validation' => ['nullable', 'string', 'max:500'],
                'default' => ['nullable', 'string', 'max:255'],
                'description' => $text, 'ai_instructions' => $text,
                'sort' => ['nullable', 'integer', 'min:0'],
            ],
            'constraints' => [
                'table_id' => ['required', $tableExists],
                'kind' => ['required', Rule::in(['index', 'unique', 'primary', 'fulltext', 'check'])],
                'name' => ['nullable', 'string', 'max:64'],
                'columns' => ['nullable', 'array'], 'columns.*' => ['string', 'max:64'],
                'expression' => ['nullable', 'string', 'max:2000', Rule::requiredIf(($m?->kind ?? $request->input('kind')) === 'check')],
                'ai_instructions' => $text,
            ],
            'relationships' => [
                'from_table_id' => ['required', $tableExists], 'to_table_id' => ['required', $tableExists],
                'type' => ['required', Rule::in(['one_to_one', 'one_to_many', 'many_to_many'])],
                'fk_name' => $identOpt, 'pivot_table' => $identOpt, 'parent_key' => $identOpt, 'nullable' => $bool,
                'on_delete' => $actions, 'on_update' => $actions,
                'label' => ['nullable', 'string', 'max:120'], 'ai_instructions' => $text,
            ],
            'scenarios' => [
                'name' => ['required', 'string', 'max:160'],
                'description' => $text, 'ai_instructions' => $text,
                // a scenario always belongs to at least one tag
                'tag_ids' => ['required', 'array', 'min:1'], 'tag_ids.*' => [$tagExists],
            ],
            'records' => [
                'table_id' => ['required', $tableExists],
                'values' => ['required', 'array', 'max:100', $this->scalars()],
            ],
            'steps' => [
                'scenario_id' => ['required', Rule::exists('dbm_scenarios', 'id')->where('project_id', $pid)],
                'title' => ['required', 'string', 'max:200'], 'description' => $text,
                'tables' => ['nullable', 'array'],
                'tables.*.id' => ['required', $tableExists],
                'tables.*.effect' => ['nullable', 'string', 'max:5000'],
            ],
        };
    }
}
