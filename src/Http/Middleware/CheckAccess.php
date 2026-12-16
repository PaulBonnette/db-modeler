<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Http\Middleware;

use DbModeler\Access;
use Closure;
use Illuminate\Http\Request;

/** Read-only users cannot change the design; notes-only users can change only table notes. Reading and the personal key map are always allowed. */
class CheckAccess
{
    public function handle(Request $request, Closure $next)
    {
        if ($request->isMethodSafe() || $request->is('*/api/keymap') || Access::canEdit($request)) {
            return $next($request);
        }
        if ($request->is('*/api/projects/*/tables/*/notes') && Access::canNotes($request)) {
            return $next($request);
        }

        $notes = Access::canNotes($request);

        return response()->json(['message' => $notes
            ? 'Your profile may only edit table notes. Ask an administrator to give you edit access: php artisan db-modeler:access <email> edit'
            : 'Your profile is read-only. Ask an administrator to change it: php artisan db-modeler:access <email> edit'], 403);
    }
}
