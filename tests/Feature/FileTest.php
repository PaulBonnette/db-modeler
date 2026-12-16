<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Tests\Feature;

use DbModeler\Models\Project;
use DbModeler\Tests\TestCase;

class FileTest extends TestCase
{
    private function sample(): int
    {
        $p = $this->api('POST', 'projects', ['name' => 'Shop'])->json('id');
        $make = fn (string $r, array $d) => $this->api('POST', "projects/$p/$r", $d)->assertCreated()->json('data.id');
        $tag = $make('tags', ['name' => 'Sales']);
        $a = $make('tables', ['name' => 'customers', 'tag_ids' => [$tag]]);
        $b = $make('tables', ['name' => 'orders']);
        $this->api('PUT', "projects/$p/tables/$a/notes", ['notes' => 'hello'])->assertOk();
        $make('fields', ['table_id' => $a, 'name' => 'email', 'type' => 'string', 'is_unique' => true]);
        $make('records', ['table_id' => $a, 'values' => ['email' => 'a@example.test']]);
        $make('constraints', ['table_id' => $b, 'kind' => 'index', 'columns' => ['customer_id']]);
        $make('relationships', ['from_table_id' => $a, 'to_table_id' => $b, 'type' => 'one_to_many', 'on_delete' => 'cascade', 'on_update' => 'cascade']);
        $s = $make('scenarios', ['name' => 'Buy', 'tag_ids' => [$tag]]);
        $make('steps', ['scenario_id' => $s, 'title' => 'Order', 'tables' => [['id' => $b, 'effect' => 'new row']]]);

        return $p;
    }

    private static function withoutIds(array $a): array
    {
        foreach ($a as $k => $v) {
            if ($k === 'id' || str_ends_with((string) $k, '_id') || $k === 'tag_ids') {
                unset($a[$k]);
            } elseif (is_array($v)) {
                $a[$k] = self::withoutIds($v);
            }
        }

        return $a;
    }

    public function test_a_saved_database_loads_back_identical_and_does_not_overwrite(): void
    {
        $p = $this->sample();
        $file = $this->api('GET', "export?project=$p")->assertOk()->json();
        $new = $this->api('POST', 'import', $file)->assertCreated()->json('projects.0');

        $this->assertSame('Shop (2)', $new['name']);
        $copy = $this->api('GET', "export?project={$new['id']}")->json('projects.0');
        $copy['name'] = 'Shop';
        $this->assertEquals(self::withoutIds($file['projects'][0]), self::withoutIds($copy));
        $this->assertCount(2, $this->api('GET', 'export')->json('projects'));
    }

    public function test_a_bad_file_loads_nothing(): void
    {
        $p = $this->sample();
        $file = $this->api('GET', "export?project=$p")->json();
        $file['projects'][0]['tables'][1]['name'] = 'bad name!';

        $this->api('POST', 'import', $file)->assertStatus(422);
        $this->api('POST', 'import', ['hello' => 'world'])->assertStatus(422);
        $this->assertSame(1, Project::count());
    }
}
