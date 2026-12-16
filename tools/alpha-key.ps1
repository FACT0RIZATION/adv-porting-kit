# 立绘黑底抠图：原版 BMP 以纯黑（含 ±12 级误差）作为透明键，转 PNG 后按阈值设为透明。
# 用法: powershell -ExecutionPolicy Bypass -File tools/alpha-key.ps1 [-Threshold 12]
param([int]$Threshold = 12)

Add-Type -AssemblyName System.Drawing

$csharp = @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class AlphaKey
{
    // 返回清掉的像素数，但以 void 暴露给 PowerShell：
    // PS 5.1 对静态方法的 int 返回值会抛 “动态绑定结果类型不兼容”，故拆成两个方法。
    public static void Process(string path, int threshold)
    {
        LastCleared = ProcessCore(path, threshold);
    }

    public static int LastCleared;

    private static int ProcessCore(string path, int threshold)
    {
        using (var bmp = new Bitmap(path))
        using (var dst = new Bitmap(bmp.Width, bmp.Height, PixelFormat.Format32bppArgb))
        {
            using (var g = Graphics.FromImage(dst)) { g.DrawImage(bmp, 0, 0, bmp.Width, bmp.Height); }
            var rect = new Rectangle(0, 0, dst.Width, dst.Height);
            var data = dst.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            int len = Math.Abs(data.Stride) * dst.Height;
            byte[] buf = new byte[len];
            Marshal.Copy(data.Scan0, buf, 0, len);
            int cleared = 0;
            for (int i = 0; i < len; i += 4)
            {
                if (buf[i] <= threshold && buf[i + 1] <= threshold && buf[i + 2] <= threshold)
                {
                    buf[i + 3] = 0;
                    cleared++;
                }
            }
            Marshal.Copy(buf, 0, data.Scan0, len);
            dst.UnlockBits(data);
            dst.Save(path, ImageFormat.Png);
            return cleared;
        }
    }
}
'@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing

$dir = Join-Path $PSScriptRoot '..\public\assets\chara'
$files = Get-ChildItem $dir -Filter *.png -File
$done = 0
foreach ($f in $files) {
  [AlphaKey]::Process($f.FullName, $Threshold)
  $done++
}
Write-Output "alpha-key threshold=$Threshold files_processed=$done"
