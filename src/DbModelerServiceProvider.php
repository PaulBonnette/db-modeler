<?php
// SPDX-License-Identifier: MIT

namespace DbModeler;

use Illuminate\Support\ServiceProvider;

class DbModelerServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config/db-modeler.php', 'db-modeler');
    }

    public function boot(): void
    {
        $this->loadMigrationsFrom(__DIR__.'/../database/migrations');
        $this->loadViewsFrom(__DIR__.'/../resources/views', 'db-modeler');
        $this->loadRoutesFrom(__DIR__.'/../routes/web.php');
        if ($this->app->runningInConsole()) {
            $this->commands([Console\AccessCommand::class]);
        }
        $this->publishes([__DIR__.'/../config/db-modeler.php' => config_path('db-modeler.php')], 'db-modeler-config');
    }
}
