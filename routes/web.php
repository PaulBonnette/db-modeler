<?php
// SPDX-License-Identifier: MIT

use DbModeler\Http\Controllers\FileController;
use DbModeler\Http\Controllers\KeymapController;
use DbModeler\Http\Controllers\PageController;
use DbModeler\Http\Controllers\ProjectController;
use DbModeler\Http\Controllers\ResourceController;
use Illuminate\Support\Facades\Route;

Route::prefix(config('db-modeler.prefix'))
    ->middleware(config('db-modeler.middleware'))
    ->name('db-modeler.')
    ->group(function () {
        Route::get('/', [PageController::class, 'index'])->name('index');
        Route::get('assets/{file}', [PageController::class, 'asset'])
            ->where('file', 'alpine\.min\.js|app\.js|arrange\.js|app\.css')->name('asset');

        Route::prefix('api')->middleware(\DbModeler\Http\Middleware\CheckAccess::class)->group(function () {
            Route::get('keymap', [KeymapController::class, 'show']);
            Route::put('keymap', [KeymapController::class, 'update']);
            Route::delete('keymap', [KeymapController::class, 'destroy']);

            Route::get('export', [FileController::class, 'export']);
            Route::post('import', [FileController::class, 'import']);

            Route::get('projects', [ProjectController::class, 'index']);
            Route::post('projects', [ProjectController::class, 'store']);
            Route::put('projects/{project}', [ProjectController::class, 'update']);
            Route::delete('projects/{project}', [ProjectController::class, 'destroy']);
            Route::get('projects/{project}/state', [ProjectController::class, 'state']);
            Route::get('projects/{project}/normalized', [ProjectController::class, 'normalized']);
            Route::get('projects/{project}/instructions', [ProjectController::class, 'instructions']);

            Route::post('projects/{project}/positions', [ResourceController::class, 'positions']);
            Route::put('projects/{project}/tables/{table}/notes', [ResourceController::class, 'notes']);
            Route::post('projects/{project}/tables/{table}/records/import', [ResourceController::class, 'importRecords']);
            Route::get('projects/{project}/tables/{table}/instructions', [ProjectController::class, 'tableInstructions']);
            $res = 'tags|tables|fields|constraints|relationships|scenarios|steps|records';
            Route::post('projects/{project}/scenarios/{scenario}/reorder', [ResourceController::class, 'reorder']);
            Route::post('projects/{project}/{resource}', [ResourceController::class, 'store'])->where('resource', $res);
            Route::put('projects/{project}/{resource}/{id}', [ResourceController::class, 'update'])->where('resource', $res);
            Route::delete('projects/{project}/{resource}/{id}', [ResourceController::class, 'destroy'])->where('resource', $res);
        });
    });
