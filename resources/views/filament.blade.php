{{-- DB Modeler. SPDX-License-Identifier: MIT --}}
<x-filament-panels::page>
    {{-- The tool has its own scripts and styles; a frame keeps them and the panel's from colliding. --}}
    <iframe src="{{ route('db-modeler.index') }}" title="DB Modeler" allow="fullscreen; gamepad" allowfullscreen
            style="width:100%;height:calc(100vh - 12rem);min-height:480px;border:0;border-radius:12px;background:#fff"></iframe>
</x-filament-panels::page>
