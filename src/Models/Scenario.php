<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Scenario extends Model
{
    protected $table = 'dbm_scenarios';
    protected $guarded = ['id'];

    public function scopeInProject(Builder $q, int $project): Builder { return $q->where('project_id', $project); }
    public function steps(): HasMany { return $this->hasMany(ScenarioStep::class)->orderBy('position')->orderBy('id'); }
    public function tags(): BelongsToMany { return $this->belongsToMany(Tag::class, 'dbm_scenario_tag', 'scenario_id', 'tag_id'); }
}
