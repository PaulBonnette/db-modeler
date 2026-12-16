<?php
// SPDX-License-Identifier: MIT

namespace DbModeler;

use Illuminate\Http\Request;

/** What the signed-in user may do. Stored on the user: edit (default) | read_only | notes_only. */
class Access
{
    public const EDIT = 'edit', READ = 'read_only', NOTES = 'notes_only';

    public static function levels(): array { return [self::EDIT, self::READ, self::NOTES]; }

    public static function of(?object $user): string
    {
        $level = $user->{config('db-modeler.access_column', 'dbm_access')} ?? self::EDIT;

        return in_array($level, self::levels(), true) ? $level : self::EDIT;
    }

    public static function canEdit(Request $r): bool { return self::of($r->user()) === self::EDIT; }

    public static function canNotes(Request $r): bool { return self::of($r->user()) !== self::READ; }
}
