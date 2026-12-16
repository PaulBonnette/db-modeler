<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class Relationship extends Model
{
    protected $table = 'dbm_relationships';
    protected $guarded = ['id'];
    protected $casts = ['nullable' => 'boolean'];

    public function scopeInProject(Builder $q, int $project): Builder { return $q->where('project_id', $project); }
}
