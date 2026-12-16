# Install Free Friends 2 assets into public/assets (ASCII only for Windows PowerShell 5.1).
param(
  [string]$SrcRoot = (Join-Path $PSScriptRoot '..\..\build\frif2'),
  [string]$AssetsRoot = (Join-Path $PSScriptRoot '..\public\assets'),
  [string]$BackupRoot = (Join-Path $PSScriptRoot '..\..\build\amayoi-assets')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function Convert-BmpDir([string]$srcDir, [string]$dstDir) {
  if (-not (Test-Path $srcDir)) { return @{ ok = 0; fail = 0 } }
  New-Item -ItemType Directory -Force -Path $dstDir | Out-Null
  $ok = 0; $fail = 0
  foreach ($f in Get-ChildItem $srcDir -Filter *.bmp -File) {
    $png = Join-Path $dstDir ([System.IO.Path]::ChangeExtension($f.Name, '.png'))
    try {
      $img = [System.Drawing.Image]::FromFile($f.FullName)
      try { $img.Save($png, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }
      $img = $null
      [System.GC]::Collect()
      $ok++
    } catch { $fail++; Write-Warning ("bmp failed: {0} {1}" -f $f.Name, $_.Exception.Message) }
  }
  return @{ ok = $ok; fail = $fail }
}

if (Test-Path $AssetsRoot) {
  if (Test-Path $BackupRoot) { Remove-Item $BackupRoot -Recurse -Force }
  Move-Item $AssetsRoot $BackupRoot
  Write-Output ("backup old assets -> {0}" -f $BackupRoot)
}
New-Item -ItemType Directory -Force -Path $AssetsRoot | Out-Null
foreach ($d in @('bg', 'chara', 'voice', 'bgm', 'se', 'system')) {
  New-Item -ItemType Directory -Force -Path (Join-Path $AssetsRoot $d) | Out-Null
}

$pairs = @(
  @('voice', 'voice'),
  @('bgm', 'bgm'),
  @('se', 'se'),
  @('fgimage', 'chara')
)
foreach ($pair in $pairs) {
  $src = Join-Path $SrcRoot $pair[0]
  $dst = Join-Path $AssetsRoot $pair[1]
  if (Test-Path $src) {
    $n = 0
    foreach ($f in Get-ChildItem $src -File) {
      Copy-Item $f.FullName (Join-Path $dst $f.Name) -Force
      $n++
    }
    Write-Output ("{0} -> assets/{1}: {2} files" -f $pair[0], $pair[1], $n)
  }
}

$r = Convert-BmpDir (Join-Path $SrcRoot 'bgimage') (Join-Path $AssetsRoot 'bg')
Write-Output ("bgimage -> assets/bg: ok={0} fail={1}" -f $r.ok, $r.fail)

$titleSrc = Join-Path $SrcRoot 'system_jp\title_base.bmp'
if (Test-Path $titleSrc) {
  $img = [System.Drawing.Image]::FromFile($titleSrc)
  try { $img.Save((Join-Path $AssetsRoot 'system\title_logo.png'), [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }
  Write-Output 'title_base -> assets/system/title_logo.png'
}
$sysSrc = Join-Path $SrcRoot 'system_jp'
if (Test-Path $sysSrc) {
  foreach ($f in Get-ChildItem $sysSrc -Filter *.png -File) {
    Copy-Item $f.FullName (Join-Path $AssetsRoot 'system' $f.Name) -Force
  }
}

Write-Output 'done'
