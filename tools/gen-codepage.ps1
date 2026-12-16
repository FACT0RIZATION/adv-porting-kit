# gen-codepage.ps1 — 生成 CP932 / CP936 双字节映射表（供 Node 手动解码，绕过 small-icu 不支持 cp932 的限制）
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/gen-codepage.ps1 -Codepage 932 -Out tools/cp932.json
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools/gen-codepage.ps1 -Codepage 936 -Out tools/gbk.json
# 输出格式：{"8140":"　", "82a0":"あ", ...}  键 = 大端 4 位十六进制，值 = 单个 UTF-16 码元
param(
  [Parameter(Mandatory = $true)][int]$Codepage,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$LeadMin = 0x81,
  [int]$LeadMax = 0xFE
)
$ErrorActionPreference = 'Stop'
$enc = [System.Text.Encoding]::GetEncoding($Codepage)
$sb = [System.Text.StringBuilder]::new()
[void]$sb.Append('{')
$first = $true
$count = 0
$repl = [string][char]0xFFFD
for ($lead = $LeadMin; $lead -le $LeadMax; $lead++) {
  for ($trail = 0x40; $trail -le 0xFE; $trail++) {
    if ($trail -eq 0x7F) { continue }
    $s = $enc.GetString([byte[]]@([byte]$lead, [byte]$trail))
    if ($s.Length -ne 1) { continue }          # 非法组合在 .NET 下会回退成 2 个字符
    if ($s -ceq '?' -or $s -ceq $repl) { continue }
    $key = ('{0:x4}' -f (($lead -shl 8) -bor $trail))
    if (-not $first) { [void]$sb.Append(',') }
    [void]$sb.Append('"' + $key + '":"' + $s + '"')
    $first = $false
    $count++
  }
}
[void]$sb.Append('}')
$dir = Resolve-Path -LiteralPath (Split-Path -Parent $Out) -ErrorAction SilentlyContinue
if (-not $dir) { New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Out) | Out-Null; $dir = Get-Item (Split-Path -Parent $Out) }
$full = Join-Path $dir.Path (Split-Path -Leaf $Out)
[System.IO.File]::WriteAllText($full, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Write-Output ("codepage {0} -> {1} : {2} pairs, {3} KiB" -f $Codepage, $Out, $count, [math]::Round((Get-Item $full).Length / 1024))
