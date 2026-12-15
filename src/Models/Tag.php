<?php

namespace AiDbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class Tag extends Model
{
    protected $table = 'adm_tags';
    protected $guarded = ['id'];

    public function scopeInProject(Builder $q, int $project): Builder { return $q->where('project_id', $project); }
}
