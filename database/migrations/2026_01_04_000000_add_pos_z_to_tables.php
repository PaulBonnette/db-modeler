<?php
// SPDX-License-Identifier: MIT

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Depth position of a table in the 3D arrangements. null = the table sits on its tag layer as before. */
    public function up(): void
    {
        Schema::table('dbm_tables', fn (Blueprint $t) => $t->float('pos_z')->nullable());
    }

    public function down(): void
    {
        Schema::table('dbm_tables', fn (Blueprint $t) => $t->dropColumn('pos_z'));
    }
};
