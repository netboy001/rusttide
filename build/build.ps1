# 构建单文件 HTML：把 three.js 与游戏代码内联进 shell.html
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$three = Get-Content -Raw -LiteralPath "$root\vendor\three.min.js"
$parts = @('p1_core.js', 'p2_world.js', 'p3_entities.js', 'p4_game.js') |
    ForEach-Object { Get-Content -Raw -LiteralPath "$root\src\$_" }
$game = "function bootGame(){`n" + ($parts -join "`n") + "`nboot();`n}`n"

$shell = Get-Content -Raw -LiteralPath "$root\src\shell.html"
if ($three -match '</script') { throw 'three.js 内含 </script，无法内联' }
$shell = $shell.Replace('/*__THREE__*/', $three).Replace('/*__GAME__*/', $game)
$out = "$root\锈潮.html"
Set-Content -LiteralPath $out -Value $shell -Encoding UTF8 -NoNewline
"{0}  {1:N0} bytes" -f $out, (Get-Item -LiteralPath $out).Length
