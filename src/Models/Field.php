<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Field extends Model
{
    protected $table = 'dbm_fields';
    protected $guarded = ['id'];
    protected $casts = [
        'nullable' => 'boolean', 'is_unsigned' => 'boolean', 'is_primary' => 'boolean',
        'is_unique' => 'boolean', 'is_indexed' => 'boolean', 'auto_increment' => 'boolean', 'is_hidden' => 'boolean',
        'is_fillable' => 'boolean', 'is_searchable' => 'boolean', 'is_title' => 'boolean',
    ];

    public function table(): BelongsTo { return $this->belongsTo(DesignTable::class, 'table_id'); }

    public function scopeInProject(Builder $q, int $project): Builder
    {
        return $q->whereHas('table', fn ($t) => $t->where('project_id', $project));
    }
}
