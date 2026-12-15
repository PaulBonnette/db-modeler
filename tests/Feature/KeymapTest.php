<?php

namespace AiDbModeler\Tests\Feature;

use AiDbModeler\Tests\TestCase;
use Illuminate\Foundation\Auth\User;
use Illuminate\Support\Facades\Storage;

class KeymapTest extends TestCase
{
    private array $map = [
        'version' => 1, 'name' => 'Mine', 'settings' => ['deadzone' => 0.2],
        'keyboard' => ['move_left' => ['a', 'ArrowLeft'], 'view_reset' => ['r']],
        'gamepad' => ['move_left' => ['a0-'], 'tag_next' => ['b5']],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
    }

    private function as(int $id)
    {
        $u = new User(); $u->id = $id;

        return $this->actingAs($u);
    }

    public function test_a_user_saves_and_loads_their_key_map_from_disk(): void
    {
        $this->as(7)->getJson('/ai-db-modeler/api/keymap')->assertOk()->assertExactJson([]);   // null -> empty body for the json helper
        $this->as(7)->putJson('/ai-db-modeler/api/keymap', $this->map)->assertOk();
        Storage::disk('local')->assertExists('ai-db-modeler/keymaps/u7.json');
        $this->as(7)->getJson('/ai-db-modeler/api/keymap')->assertOk()->assertJsonPath('keyboard.move_left.1', 'ArrowLeft')->assertJsonPath('settings.deadzone', 0.2);
    }

    public function test_each_user_has_their_own_map(): void
    {
        $this->as(1)->putJson('/ai-db-modeler/api/keymap', $this->map)->assertOk();
        $this->as(2)->getJson('/ai-db-modeler/api/keymap')->assertExactJson([]);
        $other = $this->map; $other['keyboard']['view_reset'] = ['x'];
        $this->as(2)->putJson('/ai-db-modeler/api/keymap', $other)->assertOk();
        $this->as(1)->getJson('/ai-db-modeler/api/keymap')->assertJsonPath('keyboard.view_reset.0', 'r');
        $this->as(2)->deleteJson('/ai-db-modeler/api/keymap')->assertNoContent();
        $this->as(2)->getJson('/ai-db-modeler/api/keymap')->assertExactJson([]);
        Storage::disk('local')->assertExists('ai-db-modeler/keymaps/u1.json');
    }

    public function test_bad_key_maps_are_rejected(): void
    {
        $bad = $this->map; $bad['keyboard']['../evil path'] = ['a'];
        $this->as(1)->putJson('/ai-db-modeler/api/keymap', $bad)->assertJsonValidationErrors('keyboard');
        $bad = $this->map; $bad['gamepad']['move_left'] = array_fill(0, 9, 'b1');
        $this->as(1)->putJson('/ai-db-modeler/api/keymap', $bad)->assertJsonValidationErrors('gamepad.move_left');
        $bad = $this->map; $bad['settings']['deadzone'] = 5;
        $this->as(1)->putJson('/ai-db-modeler/api/keymap', $bad)->assertJsonValidationErrors('settings.deadzone');
        unset($this->map['keyboard']);
        $this->as(1)->putJson('/ai-db-modeler/api/keymap', $this->map)->assertJsonValidationErrors('keyboard');
    }
}
