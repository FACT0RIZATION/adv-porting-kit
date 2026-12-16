# 把原版 BMP 素材转成 PNG（PixiJS 不解析 BMP），先释放句柄再删除源文件
# 用法: powershell -ExecutionPolicy Bypass -File tools/convert-bmp.ps1
Add-Type -AssemblyName System.Drawing

$root = Join-Path $PSScriptRoot '..\public\assets'
$count = 0
$failed = 0
$savedBytes = 0

foreach ($d in @('bg', 'chara')) {
  $dir = Join-Path $root $d
  if (-not (Test-Path $dir)) { continue }
  foreach ($f in Get-ChildItem $dir -Filter *.bmp -File) {
    $png = [System.IO.Path]::ChangeExtension($f.FullName, '.png')
    try {
      $img = [System.Drawing.Image]::FromFile($f.FullName)
      try { $img.Save($png, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }
      $img = $null
      [System.GC]::Collect()
      [System.GC]::WaitForPendingFinalizers()
      if (Test-Path $png) {
        $savedBytes += ($f.Length - (Get-Item $png).Length)
        Remove-Item $f.FullName -Force
        $count++
      }
    } catch {
      $failed++
    }
  }
}

Write-Output ("converted={0} failed={1} savedMB={2:N1}" -f $count, $failed, ($savedBytes / 1MB))
