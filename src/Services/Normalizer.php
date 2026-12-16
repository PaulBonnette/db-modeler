<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Services;

use Illuminate\Support\Str;

/**
 * Turns the designed tables + relationships into the normalized form a database really has:
 * foreign keys appear as columns on the child, many-to-many becomes a junction table.
 * By default only the necessary columns are kept (primary and foreign keys).
 */
class Normalizer
{
    public static function build(array $state, bool $allColumns = false): array
    {
        $tables = collect($state['tables'])->keyBy('id');
        $nodes = [];
        $edges = [];

        foreach ($tables as $t) {
            $cols = [];
            $hasPk = collect($t['fields'])->contains('is_primary', true);
            if ($t['auto_id'] && ! $hasPk) {
                $cols['id'] = self::col('id', 'bigInteger', 'PK', virtual: true);
            }
            foreach ($t['fields'] as $f) {
                if (! $f['is_primary'] && ! $allColumns) {
                    continue;
                }
                $cols[$f['name']] = self::col($f['name'], $f['type'], $f['is_primary'] ? 'PK' : '', $f['nullable'], unique: $f['is_unique']);
            }
            $nodes[$t['id']] = [
                'id' => $t['id'], 'name' => $t['name'], 'virtual' => false,
                'tag_ids' => $t['tag_ids'], 'columns' => $cols,
            ];
        }

        foreach ($state['relationships'] as $r) {
            $parent = $tables[$r['from_table_id']] ?? null;
            $child = $tables[$r['to_table_id']] ?? null;
            if (! $parent || ! $child) {
                continue;
            }
            [$pkName, $pkType] = self::primaryKey($nodes[$parent['id']]);
            if ($r['type'] !== 'many_to_many' && filled($r['parent_key'] ?? null)) {
                $pf = collect($parent['fields'])->firstWhere('name', $r['parent_key']);
                [$pkName, $pkType] = $pf ? [$pf['name'], $pf['type']] : [$r['parent_key'], $pkType];
            }
            $fkType = self::fkType($pkType);

            if ($r['type'] === 'many_to_many') {
                $a = Str::singular($parent['name']);
                $b = Str::singular($child['name']);
                $self = $parent['id'] === $child['id'];
                $name = $r['pivot_table'] ?: implode('_', collect([$a, $b])->sort()->values()->all());
                $colA = $a.'_id';
                $colB = $self ? 'related_'.$b.'_id' : $b.'_id';
                [$pkNameB] = self::primaryKey($nodes[$child['id']]);
                $jid = 'j'.$r['id'];
                $nodes[$jid] = [
                    'id' => $jid, 'name' => $name, 'virtual' => true, 'relationship_id' => $r['id'],
                    'tag_ids' => array_values(array_unique(array_merge($parent['tag_ids'], $child['tag_ids']))),
                    'columns' => [
                        $colA => self::col($colA, $fkType, 'PK,FK', references: $parent['name'].'.'.$pkName, virtual: true),
                        $colB => self::col($colB, $fkType, 'PK,FK', references: $child['name'].'.'.$pkNameB, virtual: true),
                    ],
                ];
                foreach ([[$colA, $parent, $pkName], [$colB, $child, $pkNameB]] as [$col, $target, $pk]) {
                    $edges[] = self::edge($jid, $target['id'], $col, $target['name'].'.'.$pk, $r);
                }

                continue;
            }

            $fk = $r['fk_name'] ?: Str::singular($parent['name']).'_id';
            $existing = collect($child['fields'])->firstWhere('name', $fk);
            $col = $nodes[$child['id']]['columns'][$fk] ?? null;
            $key = ($col['key'] ?? '') === 'PK' ? 'PK,FK' : 'FK';
            $nodes[$child['id']]['columns'][$fk] = self::col(
                $fk,
                $existing['type'] ?? $fkType,
                $key,
                $existing['nullable'] ?? $r['nullable'],
                unique: $r['type'] === 'one_to_one' || ($existing['is_unique'] ?? false),
                references: $parent['name'].'.'.$pkName,
                virtual: ! $existing,
            );
            $edges[] = self::edge($child['id'], $parent['id'], $fk, $parent['name'].'.'.$pkName, $r);
        }

        foreach ($nodes as &$n) {
            $n['columns'] = array_values($n['columns']);
        }

        return ['tables' => array_values($nodes), 'edges' => $edges];
    }

    /**
     * Parent tables first (what a migration order needs). When foreign keys form a real loop, the table with the
     * fewest unmet parents is created next and listed in `deferred`: its keys to not-yet-created tables are added later.
     */
    public static function migrationOrder(array $normalized): array
    {
        $names = collect($normalized['tables'])->pluck('name', 'id');
        $deps = [];
        foreach ($normalized['tables'] as $t) {
            $deps[$t['id']] = [];
        }
        foreach ($normalized['edges'] as $e) {
            if ($e['from'] !== $e['to']) {
                $deps[$e['from']][$e['to']] = true;
            }
        }
        $order = [];
        $deferred = [];
        $done = [];
        while ($deps) {
            $unmet = fn ($id) => count(array_diff_key($deps[$id], $done));
            $ready = collect(array_keys($deps))->filter(fn ($id) => $unmet($id) === 0)->sortBy(fn ($id) => $names[$id])->values();
            if ($ready->isEmpty()) {
                $pick = collect(array_keys($deps))->sortBy([fn ($a, $b) => $unmet($a) <=> $unmet($b), fn ($a, $b) => $names[$a] <=> $names[$b]])->first();
                $deferred[] = $pick;
                $ready = collect([$pick]);
            }
            foreach ($ready as $id) {
                $order[] = $id;
                $done[$id] = true;
                unset($deps[$id]);
            }
        }

        return [
            'order' => array_map(fn ($id) => $names[$id], $order),
            'cycle' => array_map(fn ($id) => $names[$id], $deferred),
        ];
    }

    private static function col(string $name, string $type, string $key = '', bool $nullable = false, bool $unique = false, ?string $references = null, bool $virtual = false): array
    {
        return compact('name', 'type', 'key', 'nullable', 'unique', 'references', 'virtual');
    }

    private static function edge(int|string $from, int|string $to, string $column, string $references, array $r): array
    {
        return [
            'from' => $from, 'to' => $to, 'column' => $column, 'references' => $references,
            'relationship_id' => $r['id'], 'type' => $r['type'], 'on_delete' => $r['on_delete'],
            'on_update' => $r['on_update'], 'label' => $r['label'],
        ];
    }

    private static function primaryKey(array $node): array
    {
        $pk = collect($node['columns'])->first(fn ($c) => str_contains($c['key'], 'PK'));

        return $pk ? [$pk['name'], $pk['type']] : ['id', 'bigInteger'];
    }

    private static function fkType(string $pkType): string
    {
        return in_array($pkType, ['id', 'bigInteger'], true) ? 'unsignedBigInteger' : $pkType;
    }
}
