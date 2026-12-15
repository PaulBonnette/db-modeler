# ai-db-modeler

Local-only Laravel component (not on GitHub, no remote) for designing a database and generating the AI instructions to build it.

Tabs: **0 Tags** · **1 Tables & fields** (types, indexes/constraints, table + field AI instructions, tags) · **2 Relationships** · **3 Normalized view** (keys only, junction tables) · **4 AI instructions** (markdown, filter by tag, copy/download) · **5 Scenarios** (tagged, with steps that highlight tables and say how each is affected; generated as test specs).
**Graph** (full screen): 2D, or 3D with tags as layers; tag filter; normalized toggle; scenario/step highlighting.

## Use in a Laravel app
```bash
composer config repositories.local path ../ai-db-modeler
composer require local/ai-db-modeler:@dev
php artisan migrate
```
Open `/ai-db-modeler` (middleware `web`,`auth` by default; see `config/ai-db-modeler.php`).
Optional example data: `$this->call(\AiDbModeler\Database\Seeders\DemoSeeder::class);`

Tests: `composer install && vendor/bin/phpunit`.
