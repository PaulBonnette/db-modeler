<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A table being designed (not an Eloquent model of a real table). */
class DesignTable extends Model
{
    protected $table = 'dbm_tables';
    protected $guarded = ['id'];
    protected $casts = ['auto_id' => 'boolean', 'has_timestamps' => 'boolean', 'soft_deletes' => 'boolean'];

    public function scopeInProject(Builder $q, int $project): Builder { return $q->where('project_id', $project); }
    public function fields(): HasMany { return $this->hasMany(Field::class, 'table_id')->orderBy('sort')->orderBy('id'); }
    public function records(): HasMany { return $this->hasMany(DefaultRecord::class, 'table_id')->orderBy('sort')->orderBy('id'); }
    public function constraints(): HasMany { return $this->hasMany(Constraint::class, 'table_id')->orderBy('id'); }
    public function tags(): BelongsToMany { return $this->belongsToMany(Tag::class, 'dbm_table_tag', 'table_id', 'tag_id'); }
}
