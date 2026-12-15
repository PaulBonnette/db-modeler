<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** The host app's users table gets an access level. Everyone defaults to 'edit' (may change everything). */
    public function up(): void
    {
        $users = config('ai-db-modeler.users_table', 'users');
        $col = config('ai-db-modeler.access_column', 'adm_access');

        if (Schema::hasTable($users) && ! Schema::hasColumn($users, $col)) {
            Schema::table($users, fn (Blueprint $t) => $t->string($col, 20)->default('edit')); // edit | read_only | notes_only
        }

        Schema::table('adm_tables', fn (Blueprint $t) => $t->text('notes')->nullable()); // human notes, never sent to the AI
    }

    public function down(): void
    {
        $users = config('ai-db-modeler.users_table', 'users');
        $col = config('ai-db-modeler.access_column', 'adm_access');

        Schema::table('adm_tables', fn (Blueprint $t) => $t->dropColumn('notes'));
        if (Schema::hasTable($users) && Schema::hasColumn($users, $col)) {
            Schema::table($users, fn (Blueprint $t) => $t->dropColumn($col));
        }
    }
};
