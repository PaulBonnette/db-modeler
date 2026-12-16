<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Database\Seeders;

use DbModeler\Models\DesignTable;
use DbModeler\Models\Project;
use DbModeler\Models\Relationship;
use DbModeler\Models\Scenario;
use Illuminate\Database\Seeder;

/** A small example design (an online shop) so the tool is not empty on first look. */
class DemoSeeder extends Seeder
{
    public function run(): void
    {
        if (Project::where('name', 'Online shop (example)')->exists()) {
            return;
        }
        $p = Project::create([
            'name' => 'Online shop (example)',
            'description' => 'Customers browse a catalog, place orders, pay, and the warehouse keeps stock correct.',
            'ai_instructions' => "Laravel 12, MySQL 8, InnoDB. Use bigint auto-increment ids. Money is stored as integer cents.\nEvery model gets a factory. Prefer enum-backed status columns with a PHP backed enum.",
        ]);

        $tag = [];
        foreach ([['Catalog', '#16a34a'], ['Customers', '#2563eb'], ['Sales', '#ea580c'], ['Inventory', '#9333ea']] as $i => [$name, $color]) {
            $tag[$name] = $p->tags()->create(['name' => $name, 'color' => $color, 'sort' => $i + 1])->id;
        }

        $t = [];
        $table = function (string $name, array $tags, string $desc, array $fields, string $ai = '', array $opt = []) use ($p, &$t) {
            $row = DesignTable::create(['project_id' => $p->id, 'name' => $name, 'description' => $desc, 'ai_instructions' => $ai] + $opt);
            $row->tags()->sync($tags);
            foreach ($fields as $i => $f) {
                $row->fields()->create(array_merge(['name' => $f[0], 'type' => $f[1], 'sort' => $i + 1], $f[2] ?? []));
            }

            return $t[$name] = $row;
        };

        $table('customers', [$tag['Customers']], 'People who buy.', [
            ['email', 'string', ['length' => '190', 'is_unique' => true, 'ai_instructions' => 'Lowercase on save. Validate as email.']],
            ['name', 'string', ['length' => '120']],
            ['phone', 'string', ['length' => '30', 'nullable' => true]],
        ], 'Customers can log in; use Laravel Authenticatable.', ['soft_deletes' => true]);
        $table('addresses', [$tag['Customers']], 'Shipping and billing addresses.', [
            ['line1', 'string'], ['city', 'string', ['length' => '100']], ['postcode', 'string', ['length' => '20']],
            ['country', 'string', ['length' => '2', 'description' => 'ISO 3166-1 alpha-2']],
        ]);
        $table('categories', [$tag['Catalog']], 'Product categories.', [['name', 'string', ['is_unique' => true]], ['slug', 'string', ['is_unique' => true]]]);
        $table('products', [$tag['Catalog'], $tag['Inventory']], 'Things we sell.', [
            ['sku', 'string', ['length' => '40', 'is_unique' => true]],
            ['name', 'string'],
            ['price_cents', 'integer', ['is_unsigned' => true, 'ai_instructions' => 'Never store floats for money.']],
            ['active', 'boolean', ['default' => '1', 'is_indexed' => true]],
        ]);
        $table('orders', [$tag['Sales']], 'A purchase made by a customer.', [
            ['number', 'string', ['length' => '20', 'is_unique' => true, 'ai_instructions' => 'Format ORD-000001, generated from the id after insert.']],
            ['status', 'enum', ['options' => 'pending,paid,shipped,cancelled,refunded', 'default' => 'pending', 'is_indexed' => true]],
            ['total_cents', 'integer', ['is_unsigned' => true]],
        ], 'Status changes must go through a method on the model, never a raw update.');
        $table('order_items', [$tag['Sales']], 'One line of an order.', [
            ['quantity', 'integer', ['is_unsigned' => true]], ['unit_price_cents', 'integer', ['is_unsigned' => true, 'description' => 'Price at the time of purchase.']],
        ]);
        $table('payments', [$tag['Sales']], 'Money received (or returned) for an order.', [
            ['provider', 'string', ['length' => '30']], ['reference', 'string', ['length' => '80', 'is_unique' => true]],
            ['amount_cents', 'integer'], ['status', 'enum', ['options' => 'authorized,captured,refunded,failed']],
        ]);
        $table('warehouses', [$tag['Inventory']], 'Places stock is kept.', [['name', 'string', ['is_unique' => true]], ['city', 'string']]);
        $table('stock_movements', [$tag['Inventory']], 'Every change to stock, as a ledger. Stock on hand is the sum.', [
            ['change', 'integer', ['description' => 'Positive = in, negative = out.']],
            ['reason', 'enum', ['options' => 'purchase,sale,return,adjustment']],
        ], 'Never update or delete rows here: append only.', ['has_timestamps' => true]);

        $t['order_items']->constraints()->create(['kind' => 'check', 'name' => 'quantity_positive', 'expression' => 'quantity > 0']);
        $t['stock_movements']->constraints()->create(['kind' => 'index', 'columns' => ['product_id', 'warehouse_id']]);

        $rel = fn (string $from, string $to, string $type = 'one_to_many', array $x = []) => Relationship::create(array_merge([
            'project_id' => $p->id, 'from_table_id' => $t[$from]->id, 'to_table_id' => $t[$to]->id, 'type' => $type,
            'on_delete' => 'restrict', 'on_update' => 'cascade',
        ], $x));
        $rel('customers', 'addresses', 'one_to_many', ['on_delete' => 'cascade']);
        $rel('customers', 'orders', 'one_to_many', ['label' => 'places']);
        $rel('addresses', 'orders', 'one_to_many', ['fk_name' => 'shipping_address_id', 'nullable' => true, 'on_delete' => 'set null']);
        $rel('orders', 'order_items', 'one_to_many', ['on_delete' => 'cascade']);
        $rel('products', 'order_items');
        $rel('orders', 'payments');
        $rel('categories', 'products', 'many_to_many', ['pivot_table' => 'category_product']);
        $rel('products', 'stock_movements');
        $rel('warehouses', 'stock_movements');

        $scen = function (string $name, array $tags, string $desc, string $ai, array $steps) use ($p, $t) {
            $s = Scenario::create(['project_id' => $p->id, 'name' => $name, 'description' => $desc, 'ai_instructions' => $ai]);
            $s->tags()->sync($tags);
            foreach ($steps as $i => [$title, $text, $tables]) {
                $step = $s->steps()->create(['position' => $i + 1, 'title' => $title, 'description' => $text]);
                foreach ($tables as $tn => $effect) {
                    $step->tables()->attach($t[$tn]->id, ['effect' => $effect]);
                }
            }
        };

        $scen('Customer places an order', [$tag['Sales'], $tag['Customers']],
            'A returning customer picks two products, ships to a saved address and pays by card.',
            'Feature test with RefreshDatabase. Fake the payment provider.', [
                ['Find the customer and address', 'The shop looks up who is buying and where it ships.', ['customers' => 'Read by email.', 'addresses' => 'Read the saved shipping address.']],
                ['Create the order', 'An order with two lines is created in status pending.', ['orders' => 'One new row, status=pending, total computed from the lines.', 'order_items' => 'Two rows with the price copied from the product.', 'products' => 'Read for price and active flag.']],
                ['Take payment', 'The card is charged and the order is marked paid.', ['payments' => 'New row status=captured.', 'orders' => 'status changes pending → paid.']],
                ['Reserve stock', 'Stock leaves the warehouse.', ['stock_movements' => 'Two rows with negative change, reason=sale.', 'warehouses' => 'Read to choose where to ship from.']],
            ]);
        $scen('Warehouse restocks a product', [$tag['Inventory']],
            'A delivery arrives and stock on hand goes up.', 'Assert stock on hand equals the sum of the movements.', [
                ['Receive delivery', 'Staff books 50 units into the Leeds warehouse.', ['stock_movements' => 'One row, change=+50, reason=purchase.', 'warehouses' => 'Read.', 'products' => 'Read.']],
            ]);
        $scen('Refund a payment', [$tag['Sales']],
            'A customer returns an order and gets their money back.', 'The order total must equal the refunded amount.', [
                ['Refund the payment', 'The payment provider returns the money.', ['payments' => 'status captured → refunded.', 'orders' => 'status paid → refunded.']],
                ['Put stock back', 'Returned goods go back on the shelf.', ['stock_movements' => 'Rows with positive change, reason=return.']],
            ]);
    }
}
