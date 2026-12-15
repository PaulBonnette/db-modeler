<?php

namespace AiDbModeler\Http\Controllers;

use AiDbModeler\Models\Constraint;
use AiDbModeler\Models\DesignTable;
use AiDbModeler\Models\Field;
use AiDbModeler\Models\Project;
use AiDbModeler\Models\Relationship;
use AiDbModeler\Models\Scenario;
use AiDbModeler\Models\ScenarioStep;
use AiDbModeler\Models\Tag;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** One small CRUD endpoint for every kind of thing in a project. Everything is scoped to the project in the URL. */
class ResourceController extends Controller
{
    private const MODELS = [
        'tags' => Tag::class, 'tables' => DesignTable::class, 'fields' => Field::class,
        'constraints' => Constraint::class, 'relationships' => Relationship::class,
        'scenarios' => Scenario::class, 'steps' => ScenarioStep::class,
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
            'positions.*.x' => 'required|numeric', 'positions.*.y' => 'required|numeric',
        ])['positions'];
        DB::transaction(function () use ($project, $rows) {
            foreach ($rows as $r) {
                DesignTable::inProject($project->id)->whereKey($r['id'])->update(['pos_x' => $r['x'], 'pos_y' => $r['y']]);
            }
        });

        return response()->noContent();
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

    private function defaults(string $resource, Project $project, array $data): array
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
            case 'fields':
                $data += ['sort' => (int) Field::where('table_id', $data['table_id'])->max('sort') + 1];
                break;
            case 'steps':
                $data += ['position' => (int) ScenarioStep::where('scenario_id', $data['scenario_id'])->max('position') + 1];
                break;
        }

        return $data;
    }

    private function sync(string $resource, Model $model, array $data): void
    {
        if (in_array($resource, ['tables', 'scenarios'], true) && array_key_exists('tag_ids', $data)) {
            $model->tags()->sync($data['tag_ids'] ?? []);
        }
        if ($resource === 'steps' && array_key_exists('tables', $data)) {
            $model->tables()->sync(collect($data['tables'] ?? [])->mapWithKeys(
                fn ($t) => [$t['id'] => ['effect' => $t['effect'] ?? null]])->all());
        }
    }

    private function rules(string $resource, Project $project, Request $request, ?Model $m = null): array
    {
        $pid = $project->id;
        $tableExists = Rule::exists('adm_tables', 'id')->where('project_id', $pid);
        $tagExists = Rule::exists('adm_tags', 'id')->where('project_id', $pid);
        $text = ['nullable', 'string', 'max:20000'];
        $ident = ['required', 'string', 'max:64', 'regex:/^[A-Za-z][A-Za-z0-9_]*$/'];
        $identOpt = ['nullable', 'string', 'max:64', 'regex:/^[A-Za-z][A-Za-z0-9_]*$/'];
        $bool = ['boolean'];
        $actions = ['required', Rule::in(['cascade', 'restrict', 'set null', 'no action'])];

        return match ($resource) {
            'tags' => [
                'name' => ['required', 'string', 'max:80', Rule::unique('adm_tags', 'name')->where('project_id', $pid)->ignore($m?->id)],
                'color' => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/'],
                'description' => $text,
                'sort' => ['nullable', 'integer', 'min:0'],
            ],
            'tables' => [
                'name' => [...$ident, Rule::unique('adm_tables', 'name')->where('project_id', $pid)->ignore($m?->id)],
                'description' => $text, 'ai_instructions' => $text,
                'auto_id' => $bool, 'has_timestamps' => $bool, 'soft_deletes' => $bool,
                'pos_x' => ['nullable', 'numeric'], 'pos_y' => ['nullable', 'numeric'],
                'tag_ids' => ['nullable', 'array'], 'tag_ids.*' => [$tagExists],
            ],
            'fields' => [
                'table_id' => ['required', $tableExists],
                'name' => [...$ident, Rule::unique('adm_fields', 'name')->where('table_id', $m?->table_id ?? $request->input('table_id'))->ignore($m?->id)],
                'type' => ['required', Rule::in(config('ai-db-modeler.types'))],
                'length' => ['nullable', 'string', 'max:20'], 'options' => ['nullable', 'string', 'max:500'],
                'nullable' => $bool, 'is_unsigned' => $bool, 'is_primary' => $bool, 'is_unique' => $bool, 'is_indexed' => $bool,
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
                'fk_name' => $identOpt, 'pivot_table' => $identOpt, 'nullable' => $bool,
                'on_delete' => $actions, 'on_update' => $actions,
                'label' => ['nullable', 'string', 'max:120'], 'ai_instructions' => $text,
            ],
            'scenarios' => [
                'name' => ['required', 'string', 'max:160'],
                'description' => $text, 'ai_instructions' => $text,
                // a scenario always belongs to at least one tag
                'tag_ids' => ['required', 'array', 'min:1'], 'tag_ids.*' => [$tagExists],
            ],
            'steps' => [
                'scenario_id' => ['required', Rule::exists('adm_scenarios', 'id')->where('project_id', $pid)],
                'title' => ['required', 'string', 'max:200'], 'description' => $text,
                'tables' => ['nullable', 'array'],
                'tables.*.id' => ['required', $tableExists],
                'tables.*.effect' => ['nullable', 'string', 'max:5000'],
            ],
        };
    }
}
