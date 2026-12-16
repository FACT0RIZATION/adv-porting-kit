# 给便携版 exe 自签名（消除「Windows 已保护你的电脑」SmartScreen 提示）
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File tools/sign-app.ps1 -AppDir "D:\...\CureGirl"
#   powershell -ExecutionPolicy Bypass -File tools/sign-app.ps1 -AppDir "..." -RecreateCert
#
# 做三件事：
#   1) 在本机 CurrentUser\My 里建（或复用）一张代码签名证书
#   2) 把它的公钥装进 CurrentUser\Root + CurrentUser\TrustedPublisher（无需管理员）
#   3) 用它对目录里的 *.exe 做 Authenticode 签名
#
# 注意：自签名只在本机（或装过同一张证书的机器）有效；发给别人仍需点一次「仍要运行」。
# 换机器时把导出的 .cer 双击安装到「受信任的根证书颁发机构」和「受信任的发布者」即可。
param(
  [Parameter(Mandatory = $true)][string]$AppDir,
  [switch]$RecreateCert
)

$ErrorActionPreference = 'Stop'
$AppDir = (Resolve-Path -LiteralPath $AppDir).Path
$subject = 'CN=Cure Girl Self-Signed Port, O=LocalBuild, C=CN'

function New-SigningCert {
  Write-Host '[sign] 创建自签名代码签名证书…'
  return New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $subject `
    -KeyUsage DigitalSignature `
    -KeyAlgorithm RSA -KeyLength 3072 `
    -HashAlgorithm SHA256 `
    -CertStoreLocation 'Cert:\CurrentUser\My' `
    -NotAfter (Get-Date).AddYears(10) `
    -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3')
}

$cert = $null
if (-not $RecreateCert) {
  $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert -ErrorAction SilentlyContinue |
    Where-Object { $_.Subject -eq $subject -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) } |
    Sort-Object NotAfter -Descending | Select-Object -First 1
  if ($cert) { Write-Host "[sign] 复用已有证书 $($cert.Thumbprint)" }
}
if (-not $cert) { $cert = New-SigningCert }

# 公钥装进本机受信任存储（避免每次弹「未知发布者」）
$cerPath = Join-Path $env:TEMP 'curegirl-codesign.cer'
Export-Certificate -Cert $cert -FilePath $cerPath -Force | Out-Null
foreach ($store in 'Root', 'TrustedPublisher') {
  $existing = Get-ChildItem "Cert:\CurrentUser\$store" -ErrorAction SilentlyContinue |
    Where-Object { $_.Thumbprint -eq $cert.Thumbprint }
  if (-not $existing) {
    Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\CurrentUser\$store" | Out-Null
    Write-Host "[sign] 证书已安装到 CurrentUser\$store"
  } else {
    Write-Host "[sign] CurrentUser\$store 已存在该证书"
  }
}

# 分发用的公钥留一份在包里
$cerOut = Join-Path $AppDir '安装本机证书.cer'
Copy-Item -LiteralPath $cerPath -Destination $cerOut -Force
Remove-Item -LiteralPath $cerPath -Force -ErrorAction SilentlyContinue

# 清除目录内可能残留的 MOTW（Zone.Identifier），避免即使签名后仍触发 SmartScreen
Get-ChildItem -LiteralPath $AppDir -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue

$targets = Get-ChildItem -LiteralPath $AppDir -Filter *.exe -File
if (-not $targets) { throw "目录里没有 exe：$AppDir" }
foreach ($f in $targets) {
  $sig = Set-AuthenticodeSignature -LiteralPath $f.FullName -Certificate $cert -HashAlgorithm SHA256
  $status = (Get-AuthenticodeSignature -LiteralPath $f.FullName).Status
  Write-Host ("[sign] {0}  ->  {1}" -f $f.Name, $status)
  if ($status -ne 'Valid') { Write-Warning ("签名状态异常：{0} / {1}" -f $status, $sig.StatusMessage) }
}
Write-Host "[sign] 完成。分发提示：把「安装本机证书.cer」装到受信任根 + 受信任发布者后即可免提示。"
