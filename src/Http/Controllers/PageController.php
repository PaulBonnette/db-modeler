<?php
// SPDX-License-Identifier: MIT

namespace DbModeler\Http\Controllers;

use Illuminate\Routing\Controller;

class PageController extends Controller
{
    public function index()
    {
        return view('db-modeler::app', ['base' => url(config('db-modeler.prefix'))]);
    }

    public function asset(string $file)
    {
        return response()->file(__DIR__.'/../../../resources/dist/'.$file, [
            'Content-Type' => str_ends_with($file, '.css') ? 'text/css' : 'application/javascript',
            'Cache-Control' => 'no-cache',
        ]);
    }
}
