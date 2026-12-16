<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Constraint extends Model
{
    protected $table = 'dbm_constraints';
    protected $guarded = ['id'];
    protected $casts = ['columns' => 'array'];

    public function table(): BelongsTo { return $this->belongsTo(DesignTable::class, 'table_id'); }

    public function scopeInProject(Builder $q, int $project): Builder
    {
        return $q->whereHas('table', fn ($t) => $t->where('project_id', $project));
    }
}
