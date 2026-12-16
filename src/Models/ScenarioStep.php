<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class ScenarioStep extends Model
{
    protected $table = 'dbm_scenario_steps';
    protected $guarded = ['id'];

    public function scenario(): BelongsTo { return $this->belongsTo(Scenario::class); }
    public function tables(): BelongsToMany
    {
        return $this->belongsToMany(DesignTable::class, 'dbm_step_table', 'step_id', 'table_id')->withPivot('effect');
    }

    public function scopeInProject(Builder $q, int $project): Builder
    {
        return $q->whereHas('scenario', fn ($s) => $s->where('project_id', $project));
    }
}
