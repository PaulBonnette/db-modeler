<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class Tag extends Model
{
    protected $table = 'dbm_tags';
    protected $guarded = ['id'];

    public function scopeInProject(Builder $q, int $project): Builder { return $q->where('project_id', $project); }
}
