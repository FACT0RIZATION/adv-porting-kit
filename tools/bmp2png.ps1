# 通用 BMP → PNG 转换（PixiJS 不解析 BMP）。
# 原版素材里的 BMP 是 24bit 无 alpha；立绘/背景直接转 PNG 即可，
# 立绘若为黑底（无 alpha 的 BMP 立绘）需要额外跑 alpha-key.ps1。
#
# 用法:
#   powershell -File tools/bmp2png.ps1 -In build/cure/asset/bgimage
#   powershell -File tools/bmp2png.ps1 -In build/cure/asset -Recurse
#   powershell -File tools/bmp2png.ps1 -In build/cure/asset -Recurse -Keep
param(
  [Parameter(Mandatory = $true)][string]$In,
  [switch]$Recurse,
  [switch]$Keep   # 保留源 BMP（默认删掉，省一半空间）
)
Add-Type -AssemblyName System.Drawing

$root = (Resolve-Path -LiteralPath $In).Path
if (-not (Test-Path $root)) { throw "not found: $root" }

$files = if ($Recurse) { Get-ChildItem $root -Filter *.bmp -File -Recurse } else { Get-ChildItem $root -Filter *.bmp -File }
$count = 0; $failed = 0; $saved = 0
foreach ($f in $files) {
  $png = [System.IO.Path]::ChangeExtension($f.FullName, '.png')
  try {
    $img = [System.Drawing.Image]::FromFile($f.FullName)
    try { $img.Save($png, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }
    $img = $null
    [System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers()
    if (Test-Path $png) {
      $saved += ($f.Length - (Get-Item $png).Length)
      if (-not $Keep) { Remove-Item $f.FullName -Force }
      $count++
    }
  } catch { $failed++ }
}
Write-Output ("converted={0} failed={1} savedMB={2:N1}" -f $count, $failed, ($saved / 1MB))
