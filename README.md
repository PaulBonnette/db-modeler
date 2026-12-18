# DB Modeler

**Thanks to AI, programming has changed forever.** DB Modeler is a Laravel package that helps you design your application's database inside your own app, then drafts the instructions an AI needs to build the finished application.

- **Tags, tables, fields**, indexes, constraints, default records and relationships, with AI instructions per table and field
- **Normalized view** and a full-screen **2D / 3D view** (tags are the third dimension), with table search
- **Arrange wizards** in the full-screen view: six flat layouts (Columns, Spread, Compact grid, Layers, Family tree with a minimum parent-child distance, Blocks by tag) and a 3D counterpart of each (every tag its own plane, stacked in depth, each laid out like the flat version). Flat layouts keep everything on one plane. 3D Spread puts up to 4 tables of a tag behind each other instead of making the tag tall. In a 3D layout, select a tag and press `<` / `>` to slide its plane left / right out of the stack, and `[` / `]` to move it up / down (50 units a press; with the Keyboard control scheme `[` `]` focus the previous / next tag instead). No overlaps, parents above children (inside a plane in 3D), fitted to the screen, one step back with *Undo arrange*. Needs `php artisan migrate` (new `pos_z` column)
- **Scenarios** whose steps highlight the tables they use and become test specs
- **AI instructions** export (markdown)
- **Save to file / Load from file** for one database or all of them (loading adds new ones, never overwrites)
- Per-user access: edit, read only, or notes only

## Install

Laravel 12 or 13, PHP 8.3+. The host app needs authentication (a `login` route).

```bash
composer config repositories.db-modeler vcs https://github.com/PaulBonnette/db-modeler
composer require paulbonnette/db-modeler:dev-main
php artisan migrate
```

Open `/db-modeler`. The middleware is `web`, `auth`: **every signed-in user can edit by default**. Restrict that in the config
(`php artisan vendor:publish --tag=db-modeler-config`) or per user:

```bash
php artisan db-modeler:access someone@example.com read_only
```

## Filament 5

Add the plugin to your panel and DB Modeler appears as a page:

```php
use DbModeler\Filament\DbModelerPlugin;

$panel->plugin(DbModelerPlugin::make());
```

The page frames the tool, so the panel must use the same auth guard as the `web` middleware.

## Example data

`$this->call(\DbModeler\Database\Seeders\DemoSeeder::class);`

## Tests

`composer install && vendor/bin/phpunit`, and the layout code: `node --test tests/js`

## License

[MIT](LICENSE)
