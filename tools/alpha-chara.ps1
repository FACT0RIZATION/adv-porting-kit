# 原版立绘是黑底 BMP（原引擎按黑色做透明键），转 PNG 后需要把纯黑背景抠成透明
# 用法: powershell -ExecutionPolicy Bypass -File tools/alpha-chara.ps1
Add-Type -AssemblyName System.Drawing

$dir = Join-Path $PSScriptRoot '..\public\assets\chara'
$count = 0

foreach ($f in Get-ChildItem $dir -Filter *.png -File) {
  $bmp = [System.Drawing.Bitmap]::FromFile($f.FullName)
  $tmp = New-Object System.Drawing.Bitmap($bmp.Width, $bmp.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($tmp)
  $g.DrawImage($bmp, 0, 0, $bmp.Width, $bmp.Height)
  $g.Dispose()
  $bmp.Dispose()

  $tmp.MakeTransparent([System.Drawing.Color]::FromArgb(0, 0, 0))
  $tmp.Save($f.FullName, [System.Drawing.Imaging.ImageFormat]::Png)
  $tmp.Dispose()
  $count++
}

Write-Output "alpha-chara done: $count"
