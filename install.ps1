# Instalador autónomo de DeepSeek Code CLI para Windows (listo para GitHub Releases).
# Instala Node.js LTS si falta (vía winget), copia todos los archivos del CLI a
# %LOCALAPPDATA%\DeepSeekCLI\app, registra `deepseek cli` / `deepseek` / `deepseek-cli` / `ds`
# en el PATH del usuario y compila DeepSeekCLI.exe (sin permisos de administrador).
#
# Uso local:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
#
# Uso con acceso directo en el Escritorio:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -DesktopShortcut

param(
    [string]$ZipUrl = "",
    [switch]$DesktopShortcut
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "=== Instalador de DeepSeek Code CLI ===" -ForegroundColor Cyan

# 1. Verificar o instalar Node.js >= 20
function Get-NodeMajor {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) { return 0 }
    try {
        $raw = (& node -v).Trim().TrimStart('v')
        return [int]($raw.Split('.')[0])
    } catch {
        return 0
    }
}

$nodeMajor = Get-NodeMajor
if ($nodeMajor -lt 20) {
    Write-Host "Node.js 20+ no encontrado (detectado: v$nodeMajor)." -ForegroundColor Yellow
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        Write-Host "Instalando Node.js LTS con winget..." -ForegroundColor Cyan
        & winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
        # Refrescar PATH de la sesión actual
        $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
        $userPathEnv = [Environment]::GetEnvironmentVariable("Path", "User")
        $env:Path = "$machinePath;$userPathEnv"
        $nodeMajor = Get-NodeMajor
    }
    if ($nodeMajor -lt 20) {
        Write-Host "Error: Instala Node.js >= 20 desde https://nodejs.org y vuelve a ejecutar este script." -ForegroundColor Red
        exit 1
    }
}
Write-Host "[OK] Node.js $(& node -v)" -ForegroundColor Green

# 2. Preparar directorios de instalación
$installRoot = Join-Path $env:LOCALAPPDATA "DeepSeekCLI"
$appDir      = Join-Path $installRoot "app"
$binDir      = Join-Path $installRoot "bin"
$tempDir     = $null

New-Item -ItemType Directory -Force -Path $appDir, $binDir | Out-Null

# 3. Obtener origen (carpeta local o ZIP remoto de GitHub Releases)
$sourceDir = $PSScriptRoot
if ($ZipUrl -or (-not $sourceDir) -or (-not (Test-Path (Join-Path $sourceDir "bin\ds.mjs")))) {
    if (-not $ZipUrl) {
        Write-Host "Error: No se encontraron los archivos locales del CLI ni se indicó -ZipUrl." -ForegroundColor Red
        exit 1
    }
    $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("deepseek-cli-" + [Guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
    $zipPath = Join-Path $tempDir "release.zip"
    Write-Host "Descargando paquete desde $ZipUrl..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $ZipUrl -OutFile $zipPath -UseBasicParsing
    Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force
    $found = Get-ChildItem -Path $tempDir -Filter "ds.mjs" -Recurse | Where-Object { $_.Directory.Name -eq "bin" } | Select-Object -First 1
    if (-not $found) {
        Write-Host "Error: El archivo ZIP no contiene bin\ds.mjs." -ForegroundColor Red
        exit 1
    }
    $sourceDir = Split-Path -Parent $found.Directory.FullName
}

# 4. Copiar archivos del CLI al directorio autónomo de instalación
Write-Host "Copiando archivos a $appDir..." -ForegroundColor Cyan
$itemsToCopy = @("bin", "src", "launcher", ".agents", "AGENTS.md", "package.json", "README.md", ".env.example")
foreach ($item in $itemsToCopy) {
    $src = Join-Path $sourceDir $item
    $dst = Join-Path $appDir $item
    if (Test-Path $src) {
        if (Test-Path $dst) {
            Remove-Item -Path $dst -Recurse -Force
        }
        Copy-Item -Path $src -Destination $dst -Recurse -Force
    }
}

$entryScript = Join-Path $appDir "bin\ds.mjs"
if (-not (Test-Path $entryScript)) {
    Write-Host "Error: Falta $entryScript después de copiar." -ForegroundColor Red
    exit 1
}

# 5. Crear wrappers globales en %LOCALAPPDATA%\DeepSeekCLI\bin
$wrapperContent = @"
@echo off
node "$entryScript" %*
"@

foreach ($cmd in @("deepseek", "deepseek-cli", "ds")) {
    $cmdPath = Join-Path $binDir "$cmd.cmd"
    Set-Content -Path $cmdPath -Value $wrapperContent -Encoding ASCII
}

# 6. Agregar al PATH del usuario si no está
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not $userPath) { $userPath = "" }
$parts = $userPath -split ';' | Where-Object { $_ -and $_.Trim() -ne '' }
if ($parts -notcontains $binDir) {
    $newPath = ($parts + $binDir) -join ';'
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    $env:Path = "$env:Path;$binDir"
    Write-Host "[OK] Agregado al PATH del usuario: $binDir" -ForegroundColor Green
} else {
    Write-Host "[OK] PATH del usuario ya configurado." -ForegroundColor Green
}

# 7. Compilar lanzador nativo DeepSeekCLI.exe (opcional)
$buildScript = Join-Path $appDir "launcher\build.ps1"
$exePath = Join-Path $appDir "DeepSeekCLI.exe"
if (Test-Path $buildScript) {
    try {
        & powershell -ExecutionPolicy Bypass -File $buildScript | Out-Null
        if (Test-Path $exePath) {
            Write-Host "[OK] Ejecutable nativo compilado: $exePath" -ForegroundColor Green
        }
    } catch {
        Write-Host "[!] No se pudo compilar DeepSeekCLI.exe (opcional). El CLI funcionará igual." -ForegroundColor Yellow
    }
}

# 8. Acceso directo opcional en el Escritorio
if ($DesktopShortcut -and (Test-Path $exePath)) {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $lnkPath = Join-Path $desktop "DeepSeek Code CLI.lnk"
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($lnkPath)
    $sc.TargetPath = $exePath
    $sc.WorkingDirectory = $env:USERPROFILE
    $sc.Description = "DeepSeek Code CLI"
    $ico = Join-Path $appDir "launcher\deepseek.ico"
    if (Test-Path $ico) { $sc.IconLocation = $ico }
    $sc.Save()
    Write-Host "[OK] Acceso directo creado en: $lnkPath" -ForegroundColor Green
}

# 9. Limpiar temporales si hubo descarga
if ($tempDir -and (Test-Path $tempDir)) {
    Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "Instalación completada correctamente." -ForegroundColor Green
Write-Host "Abre una nueva terminal y ejecuta:" -ForegroundColor White
Write-Host "  deepseek cli" -ForegroundColor Cyan
Write-Host "Comandos disponibles: deepseek | deepseek-cli | ds" -ForegroundColor DarkGray
Write-Host "Sin dependencias npm externas requeridas." -ForegroundColor DarkGray
Write-Host ""
