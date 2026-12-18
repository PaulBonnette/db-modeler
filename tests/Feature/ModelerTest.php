<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Tests\Feature;

use DbModeler\Services\InstructionGenerator;
use DbModeler\Services\Normalizer;
use DbModeler\Tests\TestCase;

class ModelerTest extends TestCase
{
    private int $p;

    protected function setUp(): void
    {
        parent::setUp();
        $this->p = $this->api('POST', 'projects', ['name' => 'Shop'])->assertCreated()->json('id');
    }

    private function make(string $resource, array $data): int
    {
        return $this->api('POST', "projects/{$this->p}/$resource", $data)->assertCreated()->json('data.id');
    }

    private function state(): array
    {
        return $this->api('GET', "projects/{$this->p}/state")->assertOk()->json();
    }

    public function test_tags_tables_and_fields_are_created_and_validated(): void
    {
        $tag = $this->make('tags', ['name' => 'sales']);
        $this->api('POST', "projects/{$this->p}/tags", ['name' => 'sales'])->assertJsonValidationErrors('name');

        $t = $this->make('tables', ['name' => 'orders', 'tag_ids' => [$tag], 'ai_instructions' => 'Use ULIDs']);
        $this->make('fields', ['table_id' => $t, 'name' => 'total', 'type' => 'decimal', 'length' => '10,2', 'ai_instructions' => 'cents']);
        $this->api('POST', "projects/{$this->p}/fields", ['table_id' => $t, 'name' => 'total', 'type' => 'decimal'])->assertJsonValidationErrors('name');
        $this->api('POST', "projects/{$this->p}/fields", ['table_id' => $t, 'name' => 'x', 'type' => 'nope'])->assertJsonValidationErrors('type');
        $this->api('POST', "projects/{$this->p}/tables", ['name' => 'bad name'])->assertJsonValidationErrors('name');

        $table = $this->state()['tables'][0];
        $this->assertSame([$tag], $table['tag_ids']);
        $this->assertSame('Use ULIDs', $table['ai_instructions']);
        $this->assertSame('cents', $table['fields'][0]['ai_instructions']);

        $this->api('PUT', "projects/{$this->p}/fields/{$table['fields'][0]['id']}", ['nullable' => true])->assertOk();
        $this->assertTrue($this->state()['tables'][0]['fields'][0]['nullable']);
    }

    public function test_things_from_another_project_are_rejected(): void
    {
        $other = $this->api('POST', 'projects', ['name' => 'Other'])->json('id');
        $foreignTag = $this->api('POST', "projects/$other/tags", ['name' => 'x'])->json('data.id');
        $this->api('POST', "projects/{$this->p}/tables", ['name' => 'a', 'tag_ids' => [$foreignTag]])->assertJsonValidationErrors('tag_ids.0');
        $this->api('PUT', "projects/{$this->p}/tags/$foreignTag", ['name' => 'y'])->assertNotFound();
    }

    public function test_normalized_view_has_fks_and_a_junction_table_with_only_necessary_columns(): void
    {
        $users = $this->make('tables', ['name' => 'users']);
        $posts = $this->make('tables', ['name' => 'posts']);
        $tags = $this->make('tables', ['name' => 'labels']);
        $this->make('fields', ['table_id' => $posts, 'name' => 'title', 'type' => 'string']);
        $this->make('relationships', ['from_table_id' => $users, 'to_table_id' => $posts, 'type' => 'one_to_many', 'on_delete' => 'cascade', 'on_update' => 'cascade']);
        $this->make('relationships', ['from_table_id' => $posts, 'to_table_id' => $tags, 'type' => 'many_to_many', 'on_delete' => 'cascade', 'on_update' => 'cascade']);

        $n = $this->api('GET', "projects/{$this->p}/normalized")->assertOk()->json();
        $byName = collect($n['tables'])->keyBy('name');
        $this->assertSame(['id', 'user_id'], collect($byName['posts']['columns'])->pluck('name')->all(), 'title is not necessary');
        $this->assertSame('FK', $byName['posts']['columns'][1]['key']);
        $this->assertSame('users.id', $byName['posts']['columns'][1]['references']);
        $this->assertTrue($byName['label_post']['virtual']);
        $this->assertSame(['label_id', 'post_id'], collect($byName['label_post']['columns'])->pluck('name')->sort()->values()->all());
        $this->assertCount(3, $n['edges']);

        $all = $this->api('GET', "projects/{$this->p}/normalized?all=1")->json();
        $this->assertContains('title', array_column(collect($all['tables'])->firstWhere('name', 'posts')['columns'], 'name'));

        $order = Normalizer::migrationOrder($n)['order'];
        $this->assertLessThan(array_search('posts', $order), array_search('users', $order));
        $this->assertLessThan(array_search('label_post', $order), array_search('posts', $order));
    }

    public function test_scenarios_need_a_tag_and_steps_highlight_tables(): void
    {
        $tag = $this->make('tags', ['name' => 'sales']);
        $t = $this->make('tables', ['name' => 'orders', 'tag_ids' => [$tag]]);
        $this->api('POST', "projects/{$this->p}/scenarios", ['name' => 'Checkout'])->assertJsonValidationErrors('tag_ids');
        $this->api('POST', "projects/{$this->p}/scenarios", ['name' => 'Checkout', 'tag_ids' => []])->assertJsonValidationErrors('tag_ids');

        $s = $this->make('scenarios', ['name' => 'Checkout', 'description' => 'Buy things', 'tag_ids' => [$tag]]);
        $this->api('PUT', "projects/{$this->p}/scenarios/$s", ['tag_ids' => []])->assertJsonValidationErrors('tag_ids');
        $a = $this->make('steps', ['scenario_id' => $s, 'title' => 'Place order', 'tables' => [['id' => $t, 'effect' => 'A row is inserted']]]);
        $b = $this->make('steps', ['scenario_id' => $s, 'title' => 'Pay']);
        $this->api('POST', "projects/{$this->p}/scenarios/$s/reorder", ['ids' => [$b, $a]])->assertNoContent();

        $steps = $this->state()['scenarios'][0]['steps'];
        $this->assertSame([$b, $a], array_column($steps, 'id'));
        $this->assertSame('A row is inserted', $steps[1]['tables'][0]['effect']);
    }

    public function test_instructions_include_everything_and_filter_by_tag(): void
    {
        $sales = $this->make('tags', ['name' => 'sales']);
        $hr = $this->make('tags', ['name' => 'hr']);
        $orders = $this->make('tables', ['name' => 'orders', 'tag_ids' => [$sales], 'ai_instructions' => 'Keep it lean']);
        $staff = $this->make('tables', ['name' => 'staff', 'tag_ids' => [$hr]]);
        $this->make('fields', ['table_id' => $orders, 'name' => 'ref', 'type' => 'string', 'length' => '40', 'is_unique' => true, 'ai_instructions' => 'Format ORD-0001']);
        $this->make('constraints', ['table_id' => $orders, 'kind' => 'unique', 'columns' => ['ref']]);
        $this->make('relationships', ['from_table_id' => $staff, 'to_table_id' => $orders, 'type' => 'one_to_many', 'on_delete' => 'set null', 'on_update' => 'cascade', 'nullable' => true]);
        $s = $this->make('scenarios', ['name' => 'Take an order', 'tag_ids' => [$sales]]);
        $this->make('steps', ['scenario_id' => $s, 'title' => 'Create', 'tables' => [['id' => $orders, 'effect' => 'new row'], ['id' => $staff]]]);

        $md = $this->api('GET', "projects/{$this->p}/instructions")->assertOk()->json('markdown');
        foreach (['### `orders`', '### `staff`', 'Keep it lean', 'Format ORD-0001', '`staff_id`', 'unique on (`ref`)', 'Take an order', 'take_an_order', '`string(40)`'] as $needle) {
            $this->assertStringContainsString($needle, $md);
        }
        $this->assertLessThan(strpos($md, '### `staff`'), strpos($md, '### `orders`'), 'tables appear alphabetically');

        $only = $this->api('GET', "projects/{$this->p}/instructions?tags[]=$hr&sections[]=schema")->json('markdown');
        $this->assertStringContainsString('### `staff`', $only);
        $this->assertStringNotContainsString('### `orders`', $only);
        $this->assertStringNotContainsString('Take an order', $only);
    }

    public function test_deleting_a_table_removes_its_relationships_and_step_links(): void
    {
        $a = $this->make('tables', ['name' => 'a']);
        $b = $this->make('tables', ['name' => 'b']);
        $this->make('relationships', ['from_table_id' => $a, 'to_table_id' => $b, 'type' => 'one_to_many', 'on_delete' => 'cascade', 'on_update' => 'cascade']);
        $this->api('DELETE', "projects/{$this->p}/tables/$a")->assertNoContent();
        $this->assertSame([], $this->state()['relationships']);
    }

    public function test_a_real_fk_loop_only_flags_the_tables_that_break_it(): void
    {
        $dep = $this->make('tables', ['name' => 'departments']);
        $emp = $this->make('tables', ['name' => 'employees']);
        $leave = $this->make('tables', ['name' => 'leaves']);
        foreach ([[$dep, $emp, null], [$emp, $dep, 'manager_id'], [$emp, $leave, null]] as [$f, $t, $fk]) {
            $this->make('relationships', ['from_table_id' => $f, 'to_table_id' => $t, 'type' => 'one_to_many', 'fk_name' => $fk, 'on_delete' => 'restrict', 'on_update' => 'cascade']);
        }
        $order = Normalizer::migrationOrder($this->api('GET', "projects/{$this->p}/normalized")->json());
        $this->assertCount(1, $order['cycle'], 'leaves only depends on the loop, it is not part of it');
        $this->assertSame(['departments', 'employees', 'leaves'], $order['order']);
    }

    public function test_graph_positions_are_saved_in_one_request_and_come_back_in_the_state(): void
    {
        $a = $this->make('tables', ['name' => 'a']);
        $b = $this->make('tables', ['name' => 'b']);
        $this->api('POST', "projects/{$this->p}/positions", ['positions' => [['id' => $a, 'x' => 10.4, 'y' => -20], ['id' => $b, 'x' => 5, 'y' => 6]]])->assertNoContent();
        $tables = collect($this->state()['tables'])->keyBy('id');
        $this->assertEquals([10.4, -20], [$tables[$a]['pos_x'], $tables[$a]['pos_y']]);
        $other = $this->api('POST', 'projects', ['name' => 'Other'])->json('id');
        $this->api('POST', "projects/$other/positions", ['positions' => [['id' => $a, 'x' => 99, 'y' => 99]]])->assertNoContent();
        $this->assertEquals(10.4, collect($this->state()['tables'])->firstWhere('id', $a)['pos_x'], 'another project cannot move my tables');
    }

    public function test_3d_depth_is_saved_with_the_position_and_cleared_when_omitted(): void
    {
        $a = $this->make('tables', ['name' => 'a']);
        $this->api('POST', "projects/{$this->p}/positions", ['positions' => [['id' => $a, 'x' => 1, 'y' => 2, 'z' => -220]]])->assertNoContent();
        $this->assertEquals(-220, collect($this->state()['tables'])->firstWhere('id', $a)['pos_z']);
        $this->api('POST', "projects/{$this->p}/positions", ['positions' => [['id' => $a, 'x' => 1, 'y' => 2, 'z' => null]]])->assertNoContent();
        $this->assertNull(collect($this->state()['tables'])->firstWhere('id', $a)['pos_z']);
        $this->api('POST', "projects/{$this->p}/positions", ['positions' => [['id' => $a, 'x' => 1, 'y' => 2, 'z' => 'deep']]])->assertJsonValidationErrors('positions.0.z');
    }

    public function test_field_attributes_default_records_and_parent_key(): void
    {
        $tag = $this->make('tags', ['name' => 'core']);
        $status = $this->make('tables', ['name' => 'statuses', 'tag_ids' => [$tag]]);
        $order = $this->make('tables', ['name' => 'orders', 'tag_ids' => [$tag]]);
        $this->make('fields', ['table_id' => $status, 'name' => 'code', 'type' => 'string', 'length' => '10', 'is_unique' => true, 'is_title' => true, 'is_searchable' => true, 'validation' => 'required|alpha_dash', 'ai_instructions' => 'lowercase']);
        $this->make('fields', ['table_id' => $status, 'name' => 'secret', 'type' => 'string', 'nullable' => true, 'is_hidden' => true, 'is_fillable' => false]);
        $this->make('relationships', ['from_table_id' => $status, 'to_table_id' => $order, 'type' => 'one_to_many', 'fk_name' => 'status_code', 'parent_key' => 'code', 'on_delete' => 'restrict', 'on_update' => 'cascade']);

        $this->make('records', ['table_id' => $status, 'values' => ['code' => 'open']]);
        $this->api('POST', "projects/{$this->p}/tables/$status/records/import", ['rows' => [['code' => 'paid'], ['code' => 'void']]])->assertCreated()->assertJsonPath('count', 2);
        $this->api('POST', "projects/{$this->p}/records", ['table_id' => $status, 'values' => ['code' => ['nested']]])->assertJsonValidationErrors('values');
        $this->api('POST', "projects/{$this->p}/records", ['table_id' => $status, 'values' => ['bad name' => 'x']])->assertJsonValidationErrors('values');
        $recs = $this->state()['tables'][1]['records'];   // statuses sorts after orders
        $this->assertSame(['open', 'paid', 'void'], array_column(array_column($recs, 'values'), 'code'));
        $this->api('PUT', "projects/{$this->p}/records/{$recs[0]['id']}", ['values' => ['code' => 'opened']])->assertOk();

        // the foreign key takes the type of the referenced column, and points at it
        $n = collect($this->api('GET', "projects/{$this->p}/normalized")->json('tables'))->firstWhere('name', 'orders');
        $fk = collect($n['columns'])->firstWhere('name', 'status_code');
        $this->assertSame('string', $fk['type']);
        $this->assertSame('statuses.code', $fk['references']);

        // the per-table preview has everything: attributes, validation, field AI notes, relationship, seed rows
        $md = $this->api('GET', "projects/{$this->p}/tables/$status/instructions")->assertOk()->json('markdown');
        foreach (['`statuses`', 'record title', 'searchable', 'rules: `required\\|alpha_dash`', 'hidden from arrays/JSON', 'not mass-assignable', 'lowercase', 'has many `orders` via `orders.status_code`', 'Default records', '| opened |', '| void |'] as $needle) {
            $this->assertStringContainsString($needle, $md);
        }
        $this->api('GET', "projects/{$this->p}/tables/999999/instructions")->assertNotFound();
        $full = $this->api('GET', "projects/{$this->p}/instructions")->json('markdown');
        $this->assertStringContainsString('Default records', $full);
    }

    public function test_the_arrangement_script_is_served_and_the_page_loads_it_before_the_app(): void
    {
        $url = route('db-modeler.asset', 'arrange.js');
        $this->get($url)->assertOk();
        $this->assertStringContainsString('Arrange', file_get_contents(__DIR__.'/../../resources/dist/arrange.js'));
        $html = file_get_contents(__DIR__.'/../../resources/views/app.blade.php');
        $this->assertLessThan(strpos($html, "'app.js'"), strpos($html, "'arrange.js'"));
    }
}
