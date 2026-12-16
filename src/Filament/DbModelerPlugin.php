<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Filament;

use DbModeler\Filament\Pages\DbModelerPage;
use Filament\Contracts\Plugin;
use Filament\Panel;

/** Adds DB Modeler to a Filament panel: $panel->plugin(DbModelerPlugin::make()). Filament is optional. */
class DbModelerPlugin implements Plugin
{
    public static function make(): static
    {
        return new static;
    }

    public function getId(): string
    {
        return 'db-modeler';
    }

    public function register(Panel $panel): void
    {
        $panel->pages([DbModelerPage::class]);
    }

    public function boot(Panel $panel): void {}
}
