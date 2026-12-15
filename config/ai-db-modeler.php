<?php

return [
    // URL prefix the tool lives under: /ai-db-modeler
    'prefix' => 'ai-db-modeler',

    // Who may use it. Add 'can:something' to restrict further.
    'middleware' => ['web', 'auth'],

    // Column types offered in the field editor.
    'types' => [
        'id', 'bigInteger', 'integer', 'smallInteger', 'tinyInteger', 'string', 'text', 'longText',
        'boolean', 'decimal', 'float', 'date', 'dateTime', 'timestamp', 'time', 'json',
        'uuid', 'ulid', 'enum', 'binary',
    ],

    // Lines added to every generated build document, under "Deliverables".
    'deliverables' => [
        'One Laravel migration per table, in the migration order below (junction tables included).',
        'One Eloquent model per table with `$fillable`, casts, and every relationship method (both directions).',
        'One model factory per table and a seeder that uses them.',
        'Foreign keys with the on-delete / on-update actions given below.',
    ],
];
