<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Http\Controllers;

use DbModeler\Access;
use DbModeler\Models\Project;
use DbModeler\Services\InstructionGenerator;
use DbModeler\Services\Normalizer;
use DbModeler\Services\StateBuilder;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;

class ProjectController extends Controller
{
    public function index()
    {
        return Project::orderBy('name')->get(['id', 'name']);
    }

    public function store(Request $request)
    {
        $project = Project::create($this->rules($request));

        return response()->json($project, 201);
    }

    public function update(Request $request, Project $project)
    {
        $project->update($this->rules($request, true));

        return $project;
    }

    public function destroy(Project $project)
    {
        $project->delete();

        return response()->noContent();
    }

    public function state(Request $request, Project $project)
    {
        return StateBuilder::build($project) + ['access' => Access::of($request->user())];
    }

    public function normalized(Request $request, Project $project)
    {
        return Normalizer::build(StateBuilder::build($project), $request->boolean('all'));
    }

    public function instructions(Request $request, Project $project)
    {
        $request->validate(['tags' => 'array', 'tags.*' => 'integer', 'sections' => 'array', 'sections.*' => 'in:schema,tests']);

        return ['markdown' => InstructionGenerator::build(
            StateBuilder::build($project),
            $request->input('tags', []),
            $request->input('sections', ['schema', 'tests']),
        )];
    }

    /** Everything the AI will be told about one table: its fields, indexes, relationships, seed data and the scenarios that touch it. */
    public function tableInstructions(Project $project, int $table)
    {
        abort_unless($project->tables()->whereKey($table)->exists(), 404);

        return ['markdown' => InstructionGenerator::forTable(StateBuilder::build($project), $table)];
    }

    private function rules(Request $request, bool $partial = false): array
    {
        return $request->validate([
            'name' => [$partial ? 'sometimes' : 'required', 'required', 'string', 'max:120'],
            'description' => ['nullable', 'string', 'max:20000'],
            'ai_instructions' => ['nullable', 'string', 'max:20000'],
        ]);
    }
}
