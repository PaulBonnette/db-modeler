<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('adm_fields', function (Blueprint $t) {
            $t->boolean('auto_increment')->default(false)->after('is_unsigned');
            $t->boolean('is_hidden')->default(false);          // left out of arrays / JSON (passwords, tokens)
            $t->boolean('is_fillable')->default(true);         // mass assignable
            $t->boolean('is_searchable')->default(false);      // used by search boxes
            $t->boolean('is_title')->default(false);           // the column that names a record
            $t->string('validation', 500)->nullable();         // Laravel rules, e.g. required|email|max:190
        });

        Schema::table('adm_relationships', function (Blueprint $t) {
            $t->string('parent_key', 64)->nullable();          // column on the parent the foreign key points at (default: its primary key)
        });

        // Default (seed) records, mostly for lookup tables.
        Schema::create('adm_records', function (Blueprint $t) {
            $t->id();
            $t->foreignId('table_id')->constrained('adm_tables')->cascadeOnDelete();
            $t->json('values');
            $t->unsignedInteger('sort')->default(0);
            $t->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('adm_records');
        Schema::table('adm_relationships', fn (Blueprint $t) => $t->dropColumn('parent_key'));
        Schema::table('adm_fields', fn (Blueprint $t) => $t->dropColumn(['auto_increment', 'is_hidden', 'is_fillable', 'is_searchable', 'is_title', 'validation']));
    }
};
