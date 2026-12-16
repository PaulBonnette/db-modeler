<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Filament\Pages;

use Filament\Pages\Page;

class DbModelerPage extends Page
{
    protected string $view = 'db-modeler::filament';

    protected static ?string $slug = 'db-modeler';

    protected static ?string $title = 'DB Modeler';

    protected static string|\BackedEnum|null $navigationIcon = 'heroicon-o-circle-stack';
}
