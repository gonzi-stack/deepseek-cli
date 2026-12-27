# Compila un ejecutable nativo ligero DeepSeekCLI.exe (pocos KB)
# usando csc.exe (incluido en Windows). Con /target:exe la propia ventana
# de consola hereda el título "DeepSeek Code CLI" y el ícono azul de DeepSeek.

$ErrorActionPreference = "Stop"
$projectDir = Split-Path -Parent $PSScriptRoot
$csFile     = Join-Path $PSScriptRoot "DeepSeekLauncher.cs"
$iconFile   = Join-Path $PSScriptRoot "deepseek.ico"
$outExe     = Join-Path $projectDir "DeepSeekCLI.exe"

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "No se encontró csc.exe en $csc"
}

$argsList = @(
    "/nologo",
    "/optimize+",
    "/target:exe",
    "/out:`"$outExe`""
)

if (Test-Path $iconFile) {
    Write-Host "Incrustando ícono: $iconFile" -ForegroundColor Cyan
    $argsList += "/win32icon:`"$iconFile`""
} else {
    Write-Host "Tip: coloca un archivo deepseek.ico en launcher\ para incrustar el logo." -ForegroundColor Yellow
}

$argsList += "`"$csFile`""

& $csc @argsList
if ($LASTEXITCODE -eq 0) {
    Write-Host "Compilado correctamente: $outExe" -ForegroundColor Green
} else {
    throw "Error al compilar DeepSeekCLI.exe (exit $LASTEXITCODE)"
}
