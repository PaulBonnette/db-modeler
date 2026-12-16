<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Http\Controllers;

use DbModeler\Models\DesignTable;
use DbModeler\Models\Project;
use DbModeler\Services\StateBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Save whole designs to a file and load them again. Loading always adds new databases; nothing is overwritten. */
class FileController extends ResourceController
{
    private const FORMAT = 'db-modeler';

    /** One database (?project=id) or all of them. */
    public function export(Request $request)
    {
        $projects = $request->filled('project') ? [Project::findOrFail($request->integer('project'))] : Project::orderBy('name')->get()->all();

        return ['format' => self::FORMAT, 'version' => 1, 'projects' => array_map(function (Project $p) {
            $state = StateBuilder::build($p);

            return Arr::except($state['project'], 'id') + Arr::only($state, ['tags', 'tables', 'relationships', 'scenarios']);
        }, $projects)];
    }

    public function import(Request $request)
    {
        $file = $request->all();
        if (($file['format'] ?? null) !== self::FORMAT || ($file['version'] ?? null) !== 1 || ! is_array($file['projects'] ?? null) || ! $file['projects']) {
            $this->fail('This is not a DB Modeler file. Choose a .json file made with "Save to file" or "Save all".');
        }
        $names = DB::transaction(fn () => array_map(fn ($p) => $this->load((array) $p, $request), array_values($file['projects'])));

        return response()->json(['projects' => $names], 201);
    }

    private function load(array $in, Request $request): array
    {
        $name = Str::limit(trim((string) ($in['name'] ?? '')) ?: 'Loaded database', 110, '');
        for ($n = 2, $free = $name; Project::where('name', $free)->exists(); $n++) {
            $free = "$name ($n)";
        }
        $project = Project::create(['name' => $free] + $this->check(Arr::only($in, ['description', 'ai_instructions']),
            ['description' => 'nullable|string|max:20000', 'ai_instructions' => 'nullable|string|max:20000'], 'the database'));

        // The file's ids only tie its parts together; every row gets a new id here.
        $tags = $tables = [];
        $ref = fn (array $map, $old, string $where) => $map[$old] ?? $this->fail("The file is damaged: $where points at something that is not in it. Save it again from the original database.");
        foreach ($this->rows($in, 'tags') as $row) {
            $tags[$row['id'] ?? ''] = $this->add('tags', $project, $row, 'tag '.($row['name'] ?? '?'))->id;
        }
        $rows = $this->rows($in, 'tables');
        foreach ($rows as $row) {
            $row['tag_ids'] = array_map(fn ($id) => $ref($tags, $id, 'a table'), (array) ($row['tag_ids'] ?? []));
            $table = $this->add('tables', $project, Arr::except($row, ['fields', 'constraints', 'records']), 'table '.($row['name'] ?? '?'));
            $table->update($this->check(Arr::only($row, ['notes']), ['notes' => 'nullable|string|max:20000'], 'table '.$table->name));
            $tables[$row['id'] ?? ''] = $table->id;
            foreach (['fields', 'constraints', 'records'] as $kind) {
                foreach ($this->rows($row, $kind) as $child) {
                    $this->add($kind, $project, ['table_id' => $table->id] + $child, "table {$table->name}, $kind ".($child['name'] ?? ''));
                }
            }
        }
        foreach ($this->rows($in, 'relationships') as $row) {
            $row['from_table_id'] = $ref($tables, $row['from_table_id'] ?? '', 'a relationship');
            $row['to_table_id'] = $ref($tables, $row['to_table_id'] ?? '', 'a relationship');
            $this->add('relationships', $project, $row, 'a relationship');
        }
        foreach ($this->rows($in, 'scenarios') as $row) {
            $row['tag_ids'] = array_map(fn ($id) => $ref($tags, $id, 'a scenario'), (array) ($row['tag_ids'] ?? []));
            $scenario = $this->add('scenarios', $project, Arr::except($row, 'steps'), 'scenario '.($row['name'] ?? '?'));
            foreach ($this->rows($row, 'steps') as $step) {
                $step['tables'] = array_map(fn ($t) => ['id' => $ref($tables, $t['id'] ?? '', 'a scenario step'), 'effect' => $t['effect'] ?? null], (array) ($step['tables'] ?? []));
                $this->add('steps', $project, ['scenario_id' => $scenario->id] + $step, "scenario {$scenario->name}, a step");
            }
        }

        return ['id' => $project->id, 'name' => $project->name, 'tables' => DesignTable::where('project_id', $project->id)->count()];
    }

    private function rows(array $in, string $key): array
    {
        return array_map(fn ($r) => (array) $r, array_values((array) ($in[$key] ?? [])));
    }

    /** Create one row, held to the same rules as when it is typed in. */
    private function add(string $resource, Project $project, array $row, string $where)
    {
        unset($row['id']);
        $rules = $this->rules($resource, $project, new Request($row));
        if ($resource === 'scenarios' && empty($row['tag_ids'])) {
            unset($rules['tag_ids']); // a saved scenario may have lost its only tag
        }
        if ($resource === 'records' && empty($row['values'])) {
            $rules['values'] = ['present', 'array']; // a blank row is still a row
        }
        $data = $this->check($row, $rules, $where);
        $model = static::MODELS[$resource]::create($this->defaults($resource, $project, Arr::except($data, ['tag_ids', 'tables'])));
        $this->sync($resource, $model, $data);

        return $model;
    }

    private function check(array $row, array $rules, string $where): array
    {
        $v = Validator::make($row, $rules);
        if ($v->fails()) {
            $this->fail("Nothing was loaded. In $where: ".$v->errors()->first().' Correct that entry in the file, or save the file again from the original database.');
        }

        return $v->validated();
    }

    private function fail(string $message): never
    {
        throw ValidationException::withMessages(['file' => $message]);
    }
}
