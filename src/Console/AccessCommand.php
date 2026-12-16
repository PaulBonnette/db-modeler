<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Console;

use DbModeler\Access;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class AccessCommand extends Command
{
    protected $signature = 'db-modeler:access {user : the user\'s id or email} {level : edit, read_only or notes_only}';
    protected $description = 'Set what a user may do in the modeler: edit everything, read only, or read only plus table notes';

    public function handle(): int
    {
        $level = $this->argument('level');
        if (! in_array($level, Access::levels(), true)) {
            $this->error('The level must be one of: '.implode(', ', Access::levels()).". Example: php artisan db-modeler:access {$this->argument('user')} read_only");

            return self::FAILURE;
        }
        $q = DB::table(config('db-modeler.users_table', 'users'));
        $u = $q->where(is_numeric($this->argument('user')) ? 'id' : 'email', $this->argument('user'));
        if (! $u->exists()) {
            $this->error('No such user. Check the id or email.');

            return self::FAILURE;
        }
        $u->update([config('db-modeler.access_column', 'dbm_access') => $level]);
        $this->info("{$this->argument('user')} is now: $level");

        return self::SUCCESS;
    }
}
