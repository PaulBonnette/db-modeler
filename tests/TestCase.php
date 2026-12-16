<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Tests;

use DbModeler\DbModelerServiceProvider;
use Illuminate\Foundation\Auth\User;
use Orchestra\Testbench\TestCase as Base;

abstract class TestCase extends Base
{
    protected function getPackageProviders($app): array
    {
        return [DbModelerServiceProvider::class];
    }

    protected function defineEnvironment($app): void
    {
        $app['config']->set('database.default', 'testing');
        $app['config']->set('database.connections.testing.foreign_key_constraints', true);
        $app['config']->set('db-modeler.middleware', ['web']);
        $app['config']->set('app.key', 'base64:'.base64_encode(str_repeat('a', 32)));
    }

    protected function defineDatabaseMigrations(): void
    {
        $this->loadMigrationsFrom(__DIR__.'/../database/migrations');
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\PreventRequestForgery::class);
    }

    protected function api(string $method, string $path, array $data = [])
    {
        return $this->json($method, '/db-modeler/api/'.$path, $data);
    }
}
