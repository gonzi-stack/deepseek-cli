# Convierte el ícono oficial de DeepSeek proporcionado por el usuario a azul (#4D6BFE)
# y lo guarda como launcher\deepseek.ico (256x256 PNG-in-ICO).

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$srcPng = "C:\Users\pulpo\.gemini\antigravity\brain\ef195d05-ba40-4ded-b995-c52e5f0d46a9\.user_uploaded\media_1798235161276_25e1c5ee.png"
$outIco = Join-Path $PSScriptRoot "deepseek.ico"
$size = 256

$src = New-Object System.Drawing.Bitmap($srcPng)
$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

# Dibujar el ícono centrado con un pequeño margen
$margin = 20
$drawSize = $size - ($margin * 2)
$g.DrawImage($src, $margin, $margin, $drawSize, $drawSize)

# Recolorear la silueta oscura a azul DeepSeek (#4D6BFE -> R:77, G:107, B:254)
for ($y = 0; $y -lt $size; $y++) {
    for ($x = 0; $x -lt $size; $x++) {
        $px = $bmp.GetPixel($x, $y)
        if ($px.A -lt 10) { continue }
        # Luminancia (0 = negro/silueta, 1 = blanco/fondo)
        $lum = (0.299 * $px.R + 0.587 * $px.G + 0.114 * $px.B) / 255.0
        $ink = [Math]::Max(0.0, [Math]::Min(1.0, (1.0 - $lum) * 1.35))
        $newAlpha = [int]([Math]::Min(255, $px.A * $ink))
        if ($newAlpha -lt 12) {
            $bmp.SetPixel($x, $y, [System.Drawing.Color]::Transparent)
        } else {
            # Gradiente sutil de #38BDF8 (arriba) a #4D6BFE (abajo)
            $t = $y / [double]($size - 1)
            $r = [int](56 + (77 - 56) * $t)
            $gr = [int](189 + (107 - 189) * $t)
            $b = [int](248 + (254 - 248) * $t)
            $bmp.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($newAlpha, $r, $gr, $b))
        }
    }
}

$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $ms.ToArray()

$fs = [System.IO.File]::Create($outIco)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]1)
$bw.Write([byte]0)
$bw.Write([byte]0)
$bw.Write([byte]0)
$bw.Write([byte]0)
$bw.Write([uint16]1)
$bw.Write([uint16]32)
$bw.Write([uint32]$pngBytes.Length)
$bw.Write([uint32]22)
$bw.Write($pngBytes)
$bw.Close()
$fs.Close()

$src.Dispose()
$g.Dispose()
$bmp.Dispose()
Write-Host "Ícono azul de DeepSeek creado en: $outIco ($($pngBytes.Length) bytes)" -ForegroundColor Cyan
