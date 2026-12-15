<?php

namespace AiDbModeler;

use Illuminate\Support\ServiceProvider;

class AiDbModelerServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config/ai-db-modeler.php', 'ai-db-modeler');
    }

    public function boot(): void
    {
        $this->loadMigrationsFrom(__DIR__.'/../database/migrations');
        $this->loadViewsFrom(__DIR__.'/../resources/views', 'ai-db-modeler');
        $this->loadRoutesFrom(__DIR__.'/../routes/web.php');
        if ($this->app->runningInConsole()) {
            $this->commands([Console\AccessCommand::class]);
        }
        $this->publishes([__DIR__.'/../config/ai-db-modeler.php' => config_path('ai-db-modeler.php')], 'ai-db-modeler-config');
    }
}
