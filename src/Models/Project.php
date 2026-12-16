<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Project extends Model
{
    protected $table = 'dbm_projects';
    protected $guarded = ['id'];

    public function tags(): HasMany { return $this->hasMany(Tag::class)->orderBy('sort')->orderBy('id'); }
    public function tables(): HasMany { return $this->hasMany(DesignTable::class)->orderBy('name'); }
    public function relationships(): HasMany { return $this->hasMany(Relationship::class); }
    public function scenarios(): HasMany { return $this->hasMany(Scenario::class)->orderBy('name'); }
}
