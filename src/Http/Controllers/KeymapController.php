<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Storage;

/** Each signed-in user's own graph key map, kept as a small JSON file on disk. */
class KeymapController extends Controller
{
    public function show(Request $request)
    {
        $disk = $this->disk();
        $path = $this->path($request);

        return response()->json($disk->exists($path) ? json_decode($disk->get($path), true) : null);
    }

    public function update(Request $request)
    {
        // action ids are free-form (new actions can be added in the front end without touching PHP)
        $ids = fn ($attr, $value, $fail) => collect(array_keys((array) $value))->every(fn ($k) => is_string($k) && preg_match('/^[a-z][a-z0-9_]{0,39}$/', $k))
            ?: $fail("$attr has an invalid action name.");

        $data = $request->validate([
            'version' => ['required', 'integer', 'min:1'],
            'name' => ['nullable', 'string', 'max:60'],
            'settings' => ['nullable', 'array'],
            'settings.deadzone' => ['nullable', 'numeric', 'between:0,0.9'],
            'keyboard' => ['required', 'array', 'max:100', $ids],
            'keyboard.*' => ['array', 'max:8'],
            'keyboard.*.*' => ['string', 'max:40'],
            'gamepad' => ['required', 'array', 'max:100', $ids],
            'gamepad.*' => ['array', 'max:8'],
            'gamepad.*.*' => ['string', 'max:40'],
        ]);
        $this->disk()->put($this->path($request), json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return $data;
    }

    public function destroy(Request $request)
    {
        $this->disk()->delete($this->path($request));

        return response()->noContent();
    }

    private function disk()
    {
        return Storage::disk(config('db-modeler.keymap_disk'));
    }

    private function path(Request $request): string
    {
        $id = preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($request->user()?->getAuthIdentifier() ?? 'guest')) ?: 'guest';

        return "db-modeler/keymaps/u{$id}.json";
    }
}
