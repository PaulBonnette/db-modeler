<?php

namespace AiDbModeler\Http\Controllers;

use Illuminate\Routing\Controller;

class PageController extends Controller
{
    public function index()
    {
        return view('ai-db-modeler::app', ['base' => url(config('ai-db-modeler.prefix'))]);
    }

    public function asset(string $file)
    {
        return response()->file(__DIR__.'/../../../resources/dist/'.$file, [
            'Content-Type' => str_ends_with($file, '.css') ? 'text/css' : 'application/javascript',
            'Cache-Control' => 'no-cache',
        ]);
    }
}
