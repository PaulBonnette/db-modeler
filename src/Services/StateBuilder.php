<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Services;

use DbModeler\Models\Project;

/** Flattens a project into one plain array: what the UI, the normalizer and the generator all read. */
class StateBuilder
{
    public static function build(Project $project): array
    {
        $project->load(['tags', 'tables.fields', 'tables.constraints', 'tables.records', 'tables.tags', 'relationships',
            'scenarios.tags', 'scenarios.steps.tables']);

        return [
            'project' => $project->only(['id', 'name', 'description', 'ai_instructions']),
            'tags' => $project->tags->map->only(['id', 'name', 'color', 'description', 'sort'])->values()->all(),
            'tables' => $project->tables->map(fn ($t) => array_merge($t->only([
                'id', 'name', 'description', 'notes', 'ai_instructions', 'auto_id', 'has_timestamps', 'soft_deletes', 'pos_x', 'pos_y', 'pos_z',
            ]), [
                'tag_ids' => $t->tags->pluck('id')->values()->all(),
                'fields' => $t->fields->map->toArray()->values()->all(),
                'constraints' => $t->constraints->map->toArray()->values()->all(),
                'records' => $t->records->map(fn ($r) => ['id' => $r->id, 'values' => (object) ($r->values ?? [])])->values()->all(),
            ]))->values()->all(),
            'relationships' => $project->relationships->map->only([
                'id', 'from_table_id', 'to_table_id', 'type', 'fk_name', 'nullable', 'on_delete', 'on_update',
                'pivot_table', 'label', 'ai_instructions', 'parent_key',
            ])->values()->all(),
            'scenarios' => $project->scenarios->map(fn ($s) => array_merge($s->only([
                'id', 'name', 'description', 'ai_instructions',
            ]), [
                'tag_ids' => $s->tags->pluck('id')->values()->all(),
                'steps' => $s->steps->map(fn ($st) => [
                    'id' => $st->id, 'position' => $st->position, 'title' => $st->title,
                    'description' => $st->description,
                    'tables' => $st->tables->map(fn ($t) => ['id' => $t->id, 'effect' => $t->pivot->effect])->values()->all(),
                ])->values()->all(),
            ]))->values()->all(),
            'types' => config('db-modeler.types'),
        ];
    }
}
