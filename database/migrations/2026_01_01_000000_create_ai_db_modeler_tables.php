<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('adm_projects', function (Blueprint $t) {
            $t->id();
            $t->string('name');
            $t->text('description')->nullable();
            $t->text('ai_instructions')->nullable();
            $t->timestamps();
        });

        Schema::create('adm_tags', function (Blueprint $t) {
            $t->id();
            $t->foreignId('project_id')->constrained('adm_projects')->cascadeOnDelete();
            $t->string('name');
            $t->string('color', 9)->default('#3b82f6');
            $t->text('description')->nullable();
            $t->unsignedInteger('sort')->default(0); // order of the layers in the 3D view
            $t->timestamps();
            $t->unique(['project_id', 'name']);
        });

        Schema::create('adm_tables', function (Blueprint $t) {
            $t->id();
            $t->foreignId('project_id')->constrained('adm_projects')->cascadeOnDelete();
            $t->string('name');
            $t->text('description')->nullable();
            $t->text('ai_instructions')->nullable();
            $t->boolean('auto_id')->default(true);
            $t->boolean('has_timestamps')->default(true);
            $t->boolean('soft_deletes')->default(false);
            $t->float('pos_x')->nullable();
            $t->float('pos_y')->nullable();
            $t->timestamps();
            $t->unique(['project_id', 'name']);
        });

        Schema::create('adm_table_tag', function (Blueprint $t) {
            $t->foreignId('table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->foreignId('tag_id')->constrained('adm_tags')->cascadeOnDelete();
            $t->primary(['table_id', 'tag_id']);
        });

        Schema::create('adm_fields', function (Blueprint $t) {
            $t->id();
            $t->foreignId('table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->string('name');
            $t->string('type')->default('string');
            $t->string('length')->nullable();       // 255, or "10,2" for decimals
            $t->string('options')->nullable();      // enum values, comma separated
            $t->boolean('nullable')->default(false);
            $t->boolean('is_unsigned')->default(false);
            $t->boolean('is_primary')->default(false);
            $t->boolean('is_unique')->default(false);
            $t->boolean('is_indexed')->default(false);
            $t->string('default')->nullable();
            $t->text('description')->nullable();
            $t->text('ai_instructions')->nullable();
            $t->unsignedInteger('sort')->default(0);
            $t->timestamps();
            $t->unique(['table_id', 'name']);
        });

        // Composite indexes / unique keys, fulltext, and check constraints.
        Schema::create('adm_constraints', function (Blueprint $t) {
            $t->id();
            $t->foreignId('table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->string('kind'); // index | unique | primary | fulltext | check
            $t->string('name')->nullable();
            $t->json('columns')->nullable();
            $t->text('expression')->nullable(); // for check
            $t->text('ai_instructions')->nullable();
            $t->timestamps();
        });

        Schema::create('adm_relationships', function (Blueprint $t) {
            $t->id();
            $t->foreignId('project_id')->constrained('adm_projects')->cascadeOnDelete();
            // "from" is the parent / "one" side; "to" is the child / "many" side.
            $t->foreignId('from_table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->foreignId('to_table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->string('type')->default('one_to_many'); // one_to_one | one_to_many | many_to_many
            $t->string('fk_name')->nullable();          // column on the child; default <parent>_id
            $t->boolean('nullable')->default(false);
            $t->string('on_delete')->default('restrict');
            $t->string('on_update')->default('cascade');
            $t->string('pivot_table')->nullable();      // many_to_many junction name
            $t->string('label')->nullable();
            $t->text('ai_instructions')->nullable();
            $t->timestamps();
        });

        Schema::create('adm_scenarios', function (Blueprint $t) {
            $t->id();
            $t->foreignId('project_id')->constrained('adm_projects')->cascadeOnDelete();
            $t->string('name');
            $t->text('description')->nullable();
            $t->text('ai_instructions')->nullable(); // hints for the generated Laravel test
            $t->timestamps();
        });

        Schema::create('adm_scenario_tag', function (Blueprint $t) {
            $t->foreignId('scenario_id')->constrained('adm_scenarios')->cascadeOnDelete();
            $t->foreignId('tag_id')->constrained('adm_tags')->cascadeOnDelete();
            $t->primary(['scenario_id', 'tag_id']);
        });

        Schema::create('adm_scenario_steps', function (Blueprint $t) {
            $t->id();
            $t->foreignId('scenario_id')->constrained('adm_scenarios')->cascadeOnDelete();
            $t->unsignedInteger('position')->default(0);
            $t->string('title');
            $t->text('description')->nullable();
            $t->timestamps();
        });

        Schema::create('adm_step_table', function (Blueprint $t) {
            $t->foreignId('step_id')->constrained('adm_scenario_steps')->cascadeOnDelete();
            $t->foreignId('table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->text('effect')->nullable(); // how this table is affected in this step
            $t->primary(['step_id', 'table_id']);
        });
    }

    public function down(): void
    {
        foreach (['adm_step_table', 'adm_scenario_steps', 'adm_scenario_tag', 'adm_scenarios', 'adm_relationships',
            'adm_constraints', 'adm_fields', 'adm_table_tag', 'adm_tables', 'adm_tags', 'adm_projects'] as $t) {
            Schema::dropIfExists($t);
        }
    }
};
