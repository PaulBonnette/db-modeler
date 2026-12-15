<?php

namespace AiDbModeler\Services;

use Illuminate\Support\Str;

/** Builds the markdown an AI reads to build the real database (and its Laravel tests). */
class InstructionGenerator
{
    /**
     * @param  array  $tagIds  only what carries one of these tags (empty = everything)
     * @param  array  $sections  'schema' and/or 'tests'
     */
    public static function build(array $state, array $tagIds = [], array $sections = ['schema', 'tests']): string
    {
        $state = self::filter($state, array_map('intval', $tagIds));
        $norm = Normalizer::build($state, true);
        $tagNames = collect($state['tags'])->pluck('name', 'id');
        $out = ['# Database build instructions: '.$state['project']['name'], ''];

        if ($tagIds) {
            $out[] = '_Scope: only tables and scenarios tagged '.collect($tagIds)->map(fn ($i) => '`'.($tagNames[$i] ?? $i).'`')->implode(', ').'._';
            $out[] = '';
        }
        foreach ([$state['project']['description'] ?? null, $state['project']['ai_instructions'] ?? null] as $text) {
            if (filled($text)) {
                $out[] = trim($text);
                $out[] = '';
            }
        }

        if (in_array('schema', $sections, true)) {
            array_push($out, ...self::schema($state, $norm, $tagNames));
        }
        if (in_array('tests', $sections, true)) {
            array_push($out, ...self::tests($state, $tagNames));
        }

        return rtrim(implode("\n", $out))."\n";
    }

    private static function schema(array $state, array $norm, $tagNames): array
    {
        $o = ['## Deliverables', ''];
        foreach (config('ai-db-modeler.deliverables', []) as $d) {
            $o[] = '- '.$d;
        }
        $o[] = '';

        $order = Normalizer::migrationOrder($norm);
        $o[] = '## Migration order';
        $o[] = '';
        foreach ($order['order'] as $i => $n) {
            $o[] = ($i + 1).'. `'.$n.'`';
        }
        if ($order['cycle']) {
            $o[] = '';
            $o[] = '> Foreign keys form a loop. Create '.collect($order['cycle'])->map(fn ($n) => "`$n`")->implode(', ')
                .' without the foreign keys that point to tables listed after them, then add those keys in a later migration.';
        }
        $o[] = '';
        $o[] = '## Tables';
        $o[] = '';

        $byId = collect($norm['tables'])->keyBy('id');
        foreach ($state['tables'] as $t) {
            $node = $byId[$t['id']];
            $o[] = '### `'.$t['name'].'`';
            $o[] = '';
            if ($t['tag_ids']) {
                $o[] = '**Tags:** '.collect($t['tag_ids'])->map(fn ($i) => $tagNames[$i] ?? $i)->implode(', ');
                $o[] = '';
            }
            if (filled($t['description'])) {
                $o[] = trim($t['description']);
                $o[] = '';
            }
            if (filled($t['ai_instructions'])) {
                $o[] = '**AI instructions:** '.trim($t['ai_instructions']);
                $o[] = '';
            }
            $o[] = '| Column | Type | Null | Default | Keys | Notes |';
            $o[] = '|---|---|---|---|---|---|';
            $fieldsByName = collect($t['fields'])->keyBy('name');
            foreach ($node['columns'] as $c) {
                $f = $fieldsByName[$c['name']] ?? null;
                $keys = collect([$c['key'], ($c['unique'] && ! str_contains($c['key'], 'PK')) ? 'UNIQUE' : null, ($f['is_indexed'] ?? false) ? 'INDEX' : null])->filter()->implode(' ');
                $o[] = sprintf('| `%s` | %s | %s | %s | %s | %s |', $c['name'], self::type($c, $f), $c['nullable'] ? 'yes' : 'no',
                    filled($f['default'] ?? null) ? '`'.$f['default'].'`' : '', $keys,
                    self::cell(($f['description'] ?? '').($c['references'] ? ' → `'.$c['references'].'`' : '')));
            }
            $extras = [];
            if ($t['has_timestamps']) {
                $extras[] = '`created_at` / `updated_at` (`$table->timestamps()`)';
            }
            if ($t['soft_deletes']) {
                $extras[] = '`deleted_at` (`$table->softDeletes()`)';
            }
            if ($extras) {
                $o[] = '';
                $o[] = 'Also: '.implode(', ', $extras).'.';
            }
            $o[] = '';

            $notes = collect($t['fields'])->filter(fn ($f) => filled($f['ai_instructions']));
            if ($notes->isNotEmpty()) {
                $o[] = '**Column instructions:**';
                foreach ($notes as $f) {
                    $o[] = '- `'.$f['name'].'`: '.self::oneLine($f['ai_instructions']);
                }
                $o[] = '';
            }
            if ($t['constraints']) {
                $o[] = '**Indexes and constraints:**';
                foreach ($t['constraints'] as $c) {
                    $what = $c['kind'] === 'check'
                        ? 'check `'.$c['expression'].'`'
                        : $c['kind'].' on ('.collect($c['columns'] ?? [])->map(fn ($x) => "`$x`")->implode(', ').')';
                    $o[] = '- '.$what.(filled($c['name']) ? ' named `'.$c['name'].'`' : '')
                        .(filled($c['ai_instructions']) ? ' — '.self::oneLine($c['ai_instructions']) : '');
                }
                $o[] = '';
            }
            $rel = self::relationLines($t, $state);
            if ($rel) {
                $o[] = '**Relationships:**';
                array_push($o, ...$rel);
                $o[] = '';
            }
        }

        $m2m = collect($norm['tables'])->where('virtual', true);
        if ($m2m->isNotEmpty()) {
            $o[] = '## Junction tables (many-to-many)';
            $o[] = '';
            foreach ($m2m as $j) {
                $o[] = '- `'.$j['name'].'`: '.collect($j['columns'])->map(fn ($c) => '`'.$c['name'].'` → `'.$c['references'].'`')->implode(', ').'; composite primary key.';
            }
            $o[] = '';
        }

        return $o;
    }

    private static function relationLines(array $t, array $state): array
    {
        $names = collect($state['tables'])->pluck('name', 'id');
        $lines = [];
        foreach ($state['relationships'] as $r) {
            $from = $names[$r['from_table_id']];
            $to = $names[$r['to_table_id']];
            $fk = $r['fk_name'] ?: Str::singular($from).'_id';
            $actions = 'on delete '.$r['on_delete'].', on update '.$r['on_update'];
            $extra = (filled($r['label']) ? ' ('.$r['label'].')' : '').(filled($r['ai_instructions']) ? ' — '.self::oneLine($r['ai_instructions']) : '');
            $isM2m = $r['type'] === 'many_to_many';
            if ($r['from_table_id'] === $t['id']) {
                $lines[] = match ($r['type']) {
                    'one_to_one' => "- has one `$to` via `$to.$fk` ($actions)$extra",
                    'many_to_many' => "- belongs to many `$to`".(filled($r['pivot_table']) ? " through `{$r['pivot_table']}`" : '')." (junction table; $actions)$extra",
                    default => "- has many `$to` via `$to.$fk` ($actions)$extra",
                };
            }
            if ($r['to_table_id'] === $t['id'] && ! ($isM2m && $r['from_table_id'] === $t['id'])) {
                $lines[] = $isM2m
                    ? "- belongs to many `$from`".(filled($r['pivot_table']) ? " through `{$r['pivot_table']}`" : '')." (junction table)$extra"
                    : "- belongs to `$from` via `$fk`".($r['nullable'] ? ' (nullable)' : '')." ($actions)$extra";
            }
        }

        return $lines;
    }

    private static function tests(array $state, $tagNames): array
    {
        if (! $state['scenarios']) {
            return [];
        }
        $names = collect($state['tables'])->pluck('name', 'id');
        $o = [
            '## Scenarios (build each as a Laravel feature test)', '',
            'Each scenario is a realistic use of the finished database. Write one Laravel feature test per scenario '
            .'(Pest or PHPUnit, `RefreshDatabase`), using the model factories. Each step becomes a block of the test that '
            .'performs the action described and asserts what happened to the listed tables.', '',
        ];
        foreach ($state['scenarios'] as $s) {
            $o[] = '### '.$s['name'];
            $o[] = '';
            $o[] = '**Tags:** '.collect($s['tag_ids'])->map(fn ($i) => $tagNames[$i] ?? $i)->implode(', ');
            $o[] = '**Test name:** `'.Str::snake($s['name']).'`';
            $o[] = '';
            if (filled($s['description'])) {
                $o[] = trim($s['description']);
                $o[] = '';
            }
            if (filled($s['ai_instructions'])) {
                $o[] = '**Test instructions:** '.trim($s['ai_instructions']);
                $o[] = '';
            }
            foreach ($s['steps'] as $i => $st) {
                $o[] = ($i + 1).'. **'.$st['title'].'**'.(filled($st['description']) ? ' — '.self::oneLine($st['description']) : '');
                foreach ($st['tables'] as $tt) {
                    $o[] = '   - `'.($names[$tt['id']] ?? '?').'`'.(filled($tt['effect']) ? ': '.self::oneLine($tt['effect']) : '');
                }
            }
            $o[] = '';
        }

        return $o;
    }

    private static function filter(array $state, array $tagIds): array
    {
        if (! $tagIds) {
            return $state;
        }
        $hit = fn (array $ids) => (bool) array_intersect($ids, $tagIds);
        $state['tables'] = array_values(array_filter($state['tables'], fn ($t) => $hit($t['tag_ids'])));
        $keep = array_column($state['tables'], 'id');
        $state['relationships'] = array_values(array_filter($state['relationships'],
            fn ($r) => in_array($r['from_table_id'], $keep, true) && in_array($r['to_table_id'], $keep, true)));
        $state['scenarios'] = array_values(array_filter($state['scenarios'], fn ($s) => $hit($s['tag_ids'])));
        foreach ($state['scenarios'] as &$s) {
            foreach ($s['steps'] as &$st) {
                $st['tables'] = array_values(array_filter($st['tables'], fn ($x) => in_array($x['id'], $keep, true)));
            }
        }

        return $state;
    }

    private static function type(array $c, ?array $f): string
    {
        $type = $c['type'];
        if ($f) {
            if (filled($f['length'])) {
                $type .= '('.$f['length'].')';
            }
            if ($f['type'] === 'enum' && filled($f['options'])) {
                $type .= ' ['.$f['options'].']';
            }
            if ($f['is_unsigned']) {
                $type .= ' unsigned';
            }
        }

        return '`'.$type.'`';
    }

    private static function cell(string $s): string
    {
        return str_replace('|', '\\|', self::oneLine($s));
    }

    private static function oneLine(?string $s): string
    {
        return trim(preg_replace('/\s+/', ' ', (string) $s));
    }
}
