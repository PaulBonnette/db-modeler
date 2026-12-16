<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Tests\Feature;

use DbModeler\Tests\TestCase;
use Illuminate\Foundation\Auth\User;
use Illuminate\Support\Facades\Storage;

class AccessTest extends TestCase
{
    private function as(?string $level)
    {
        $u = new User(); $u->id = 7;
        if ($level) { $u->dbm_access = $level; }

        return $this->actingAs($u);
    }

    public function test_everyone_edits_by_default_and_profiles_can_be_limited(): void
    {
        Storage::fake('local');
        $this->as(null);                                    // no level stored = edit
        $p = $this->api('POST', 'projects', ['name' => 'Shop'])->assertCreated()->json('id');
        $tag = $this->api('POST', "projects/$p/tags", ['name' => 'a'])->assertCreated()->json('data.id');
        $t = $this->api('POST', "projects/$p/tables", ['name' => 'orders', 'tag_ids' => [$tag]])->assertCreated()->json('data.id');
        $this->api('PUT', "projects/$p/tables/$t/notes", ['notes' => 'by an editor'])->assertOk();
        $this->api('GET', "projects/$p/state")->assertJsonPath('access', 'edit');

        $this->as('read_only');
        $this->api('GET', "projects/$p/state")->assertOk()->assertJsonPath('access', 'read_only')->assertJsonPath('tables.0.notes', 'by an editor');
        $this->api('GET', "projects/$p/instructions")->assertOk();
        $this->api('POST', "projects/$p/tags", ['name' => 'b'])->assertForbidden()->assertJsonPath('message', fn ($m) => str_contains($m, 'read-only'));
        $this->api('PUT', "projects/$p/tables/$t", ['name' => 'x'])->assertForbidden();
        $this->api('DELETE', "projects/$p/tables/$t")->assertForbidden();
        $this->api('POST', "projects/$p", [])->assertStatus(405);   // no such route; nothing slips through
        $this->api('POST', 'projects', ['name' => 'New'])->assertForbidden();
        $this->api('PUT', "projects/$p/tables/$t/notes", ['notes' => 'nope'])->assertForbidden();
        $this->api('PUT', 'keymap', ['version' => 1, 'name' => 'mine', 'keyboard' => ['move_left' => ['a']], 'gamepad' => ['tag_next' => ['b5']]])->assertOk(); // personal setting

        $this->as('notes_only');
        $this->api('PUT', "projects/$p/tables/$t/notes", ['notes' => 'by a note writer'])->assertOk();
        $this->api('POST', "projects/$p/tags", ['name' => 'c'])->assertForbidden()->assertJsonPath('message', fn ($m) => str_contains($m, 'notes'));
        $this->api('PUT', "projects/$p/tables/$t", ['name' => 'x'])->assertForbidden();
        $this->api('GET', "projects/$p/state")->assertJsonPath('tables.0.notes', 'by a note writer');

        $this->as('edit');
        $this->api('PUT', "projects/$p/tables/$t", ['name' => 'invoices'])->assertOk();

        $md = $this->api('GET', "projects/$p/instructions")->json('markdown');
        $this->assertStringNotContainsString('by a note writer', $md);   // notes are for people, not the AI
    }
}
