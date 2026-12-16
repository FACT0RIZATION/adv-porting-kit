import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

/**
 * 把 vite 构建产物 + Electron 运行时打成一个可整体挪走的便携目录。
 *
 * 产出：
 *   <out>/雨恋.exe              ← C# 启动器（补兼容开关后拉起 amekoi-runtime.exe）
 *   <out>/amekoi-runtime.exe     ← Electron 运行时本体（Chromium 要求 resources 与它同级）
 *   <out>/resources/app/{main.cjs, server.cjs, package.json, dist/**}
 *   <out>/data/                    ← 首次运行时创建：localStorage 存档 / 设置 / 已读 / boot.log
 *   <out>/play-compat.bat          ← 兼容模式启动（禁 GPU + 关沙箱）
 *   <out>/diagnose.bat             ← 常规 + 兼容两轮启动并打印日志
 *
 * 为什么运行时不能叫 electron.exe：Electron 靠可执行文件名判断自己是不是「默认 app」，
 * 叫 electron.exe 时 process.defaultApp=true → app.isPackaged=false，随后 Chromium 在自己
 * 的初始化里直接 abort（实测 exit -36861 / 0xFFFF7003），表现为双击毫无反应。
 *
 * 为什么要有启动器：某些机器上 Chromium 子进程沙箱一创建就失败，运行时会在加载 main.cjs
 * 之前直接退出（exit 0x80000003），而兼容开关必须出现在进程命令行上，只能由外层补。
 *
 * Usage:
 *   node tools/package-win.mjs [--out "D:/.../雨恋"] [--name "雨恋"]
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..', '..');

/** PowerShell 参数里的路径要包成单引号，内部单引号翻倍 */
function pshellQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function parseArgs(argv) {
  const args = {
    out: path.resolve(PROJECT, '..', '雨恋'),
    name: '雨恋'
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) args.out = path.resolve(argv[++i]);
    else if (argv[i] === '--name' && argv[i + 1]) args.name = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv);
const DIST = path.join(PROJECT, 'dist');
const ELECTRON_DIST = path.join(PROJECT, 'node_modules', 'electron', 'dist');

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('[package] 缺少 dist/index.html，先跑 npm run build');
  process.exit(1);
}
if (!fs.existsSync(path.join(ELECTRON_DIST, 'electron.exe'))) {
  console.error('[package] 缺少 node_modules/electron/dist，先跑 npm i -D electron');
  process.exit(1);
}

const OUT = args.out;
const APP_RES = path.join(OUT, 'resources', 'app');
const DATA = path.join(OUT, 'data');
const runtimeExe = path.join(OUT, 'amekoi-runtime.exe');
const launcherExe = path.join(OUT, `${args.name}.exe`);

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

const mb = (p) => {
  let total = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else total += fs.statSync(f).size;
    }
  };
  walk(p);
  return (total / 1024 / 1024).toFixed(1);
};

console.log(`[package] 输出目录 ${OUT}`);
fs.mkdirSync(OUT, { recursive: true });

// 0) 清掉上一次的产物，但保留 data/（存档）
console.log('[package] 清理旧产物（保留 data\\）…');
for (const entry of fs.readdirSync(OUT, { withFileTypes: true })) {
  if (entry.name === 'data') continue;
  fs.rmSync(path.join(OUT, entry.name), { recursive: true, force: true });
}

// 1) Electron 运行时：复制后必须改名，否则 Electron 会把自己当成「默认 app」并在初始化里 abort
console.log('[package] 复制 Electron 运行时…');
copyDir(ELECTRON_DIST, OUT);
const copiedExe = path.join(OUT, 'electron.exe');
if (fs.existsSync(copiedExe)) fs.renameSync(copiedExe, runtimeExe);

const defaultApp = path.join(OUT, 'resources', 'default_app.asar');
if (fs.existsSync(defaultApp)) fs.rmSync(defaultApp, { force: true });

// 2) C# 启动器：补兼容开关再拉起运行时
const LAUNCHER_SRC = `using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Launcher
{
    private static string logPath;

    private static void Log(string message)
    {
        try { File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine); }
        catch { }
    }

    [STAThread]
    private static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        logPath = Path.Combine(dir, "launcher.log");
        Log("--- launcher start, dir=" + dir + " args=" + string.Join(" ", args));
        string exe = Path.Combine(dir, "amekoi-runtime.exe");
        if (!File.Exists(exe))
        {
            Log("FATAL runtime missing: " + exe);
            MessageBox.Show("找不到 amekoi-runtime.exe，请确认整个文件夹被完整拷出。", "${args.name}", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        string compat = Environment.GetEnvironmentVariable("AMEKOI_COMPAT");
        StringBuilder sb = new StringBuilder(compat == "0" ? "" : "--no-sandbox --disable-gpu-sandbox ");
        if (Environment.GetEnvironmentVariable("AMEKOI_DISABLE_GPU") == "1")
            sb.Append("--disable-gpu ");
        foreach (string a in args) sb.Append('"').Append(a.Replace("\\"", "\\\\\\"")).Append("\\" ");
        ProcessStartInfo psi = new ProcessStartInfo(exe, sb.ToString());
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        // 某些开发环境（VS Code / 各类 Electron 宿主）会全局导出 ELECTRON_RUN_AS_NODE=1，
        // 那样运行时只会当 Node 解释器跑一遍就退出，表现又是「双击没反应」——这里必须清掉。
        try { psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE"); } catch { }
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        Log("starting: " + exe + " " + sb.ToString().Trim());
        try
        {
            Process p = new Process();
            p.StartInfo = psi;
            string runtimeLog = Path.Combine(dir, "runtime.log");
            p.OutputDataReceived += delegate (object s, DataReceivedEventArgs e) { if (e.Data != null) try { File.AppendAllText(runtimeLog, e.Data + Environment.NewLine); } catch { } };
            p.ErrorDataReceived += delegate (object s, DataReceivedEventArgs e) { if (e.Data != null) try { File.AppendAllText(runtimeLog, e.Data + Environment.NewLine); } catch { } };
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            Log("started pid=" + p.Id);
        }
        catch (Exception e)
        {
            Log("FATAL start failed: " + e);
            MessageBox.Show(e.Message, "${args.name} 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
`;

function compileLauncher() {
  const cscCandidates = [
    path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ];
  const csc = cscCandidates.find((p) => fs.existsSync(p));
  if (!csc) {
    console.warn('[package] 找不到 csc.exe，跳过启动器（exe 直接由 electron.exe 改名，需手动加兼容参数）');
    if (fs.existsSync(runtimeExe) && !fs.existsSync(launcherExe)) fs.renameSync(runtimeExe, launcherExe);
    return false;
  }
  const src = path.join(OUT, '_launcher.cs');
  // 带 BOM：csc 默认按系统 ANSI 读源码，日文/非 GBK 字符（如「フリフレ２」）不加 BOM 会编译失败
  fs.writeFileSync(src, '\ufeff' + LAUNCHER_SRC, 'utf8');
  try {
    execFileSync(csc, ['/nologo', '/target:winexe', '/optimize+', `/out:${launcherExe}`, src], { stdio: 'inherit' });
    console.log(`[package] 启动器已编译 ${launcherExe}`);
    return true;
  } catch (err) {
    console.warn('[package] 启动器编译失败，回退到 electron 本体改名：', err.message);
    if (fs.existsSync(runtimeExe) && !fs.existsSync(launcherExe)) fs.renameSync(runtimeExe, launcherExe);
    return false;
  } finally {
    fs.rmSync(src, { force: true });
  }
}

compileLauncher();

// 3) 应用本体
console.log('[package] 复制应用与素材…');
copyDir(path.join(PROJECT, 'electron'), APP_RES);
fs.mkdirSync(path.join(APP_RES, 'dist'), { recursive: true });
copyDir(DIST, path.join(APP_RES, 'dist'));

fs.writeFileSync(
  path.join(APP_RES, 'package.json'),
  `${JSON.stringify(
    {
      name: 'adv-portable',
      productName: args.name,
      version: '0.1.0',
      description: `${args.name} — bilingual ADV engine (Electron shell)`,
      main: 'main.cjs',
      private: true
    },
    null,
    2
  )}\n`,
  'utf8'
);

// 4) 便携说明（带 BOM，避免记事本/PowerShell 5.1 按 ANSI 读成乱码）
fs.writeFileSync(
  path.join(OUT, '说明.txt'),
  '\ufeff' +
    [
      `${args.name} — 便携版`,
      '',
      `双击 ${args.name}.exe 启动（启动器，实际运行 amekoi-runtime.exe）。`,
      '',
      '· 存档 / 设置 / 已读记录保存在同目录 data\\ 下；',
      '  整个文件夹拷走即可带走全部进度。',
      '· 操作：左键 / 空格 / 回车 / 滚轮下 = 下一句；滚轮上 = 对话历史；',
      '  Ctrl 或 S = 快进，A = 自动，H/Tab = 隐藏对话框，右键/Esc = 设置。',
      '· 历史对话里：向上滚翻历史；滚到最底部后继续向下滚 = 关闭历史、回到正文。',
      '· F11 全屏，Esc 退出全屏，F12 开发者工具。',
      '· 启动器默认带 --no-sandbox --disable-gpu-sandbox（部分机器不加会直接退出）；',
      '  想让 Electron 走常规模式：设环境变量 AMEKOI_COMPAT=0；',
      '  想强制软件渲染：设 AMEKOI_DISABLE_GPU=1。',
      '· 若仍然没窗口：双击 play-compat.bat，再不行跑 diagnose.bat 把日志发我。',
      '· resources\\app\\dist\\assets\\ 下是背景、立绘、CG、BGM、SE、语音；',
      '  要换素材直接替换同名文件即可，无需重打包。',
      '· 若提示「缺少游戏数据」，说明 dist 目录没拷全，重新解压整个文件夹。',
      '',
      '关于「Windows 已保护你的电脑」：',
      '· 本包已用自签名证书签过名，打包这台机器上不会再弹提示。',
      '· 换到别的电脑第一次打开若仍弹窗：点「更多信息 → 仍要运行」一次即可；',
      '  想彻底消除，双击随包的「安装本机证书.cer」，装到',
      '  「受信任的根证书颁发机构」和「受信任的发布者」，再重开即可。',
      ''
    ].join('\r\n'),
  'utf8'
);

// 5) 兼容模式启动（禁 GPU + 关沙箱）
fs.writeFileSync(
  path.join(OUT, 'play-compat.bat'),
  [
    '@echo off',
    'cd /d "%~dp0"',
    'set "ELECTRON_RUN_AS_NODE="',
    'set "AMEKOI_DISABLE_GPU=1"',
    'start "" "%~dp0amekoi-runtime.exe" --disable-gpu --disable-gpu-sandbox --no-sandbox',
    ''
  ].join('\r\n'),
  'utf8'
);

// 6) 诊断：常规 + 兼容两轮，打印 boot.log 与 stderr
fs.writeFileSync(
  path.join(OUT, 'diagnose.bat'),
  [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'set "ELECTRON_RUN_AS_NODE="',
    'echo [diag] stop leftovers launched from this folder...',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Process | Where-Object { $_.Path -like \'%CD%*\' } | Stop-Process -Force -ErrorAction SilentlyContinue" >nul 2>&1',
    'del /q "data\\boot.log" 2>nul',
    'del /q "stderr1.log" "stderr2.log" 2>nul',
    'echo.',
    'echo ================ RUN 1: launcher (default switches) ================',
    'start /wait "" "%~dp0%s" 2>"%CD%\\stderr1.log"',
    'echo [diag] run1 exit = %errorlevel%',
    'if exist "data\\boot.log" copy /y "data\\boot.log" "boot1.log" >nul 2>&1',
    'echo.',
    'echo ================ RUN 2: raw electron, no switches ================',
    'start /wait "" "%~dp0amekoi-runtime.exe" --enable-logging 2>"%CD%\\stderr2.log"',
    'echo [diag] run2 exit = %errorlevel%',
    'echo.',
    'echo ===== boot1.log (launcher run main-process log) =====',
    'if exist "boot1.log" (type "boot1.log") else (echo ^(missing: electron never executed main.cjs^))',
    'echo.',
    'echo ===== stderr1.log =====',
    'if exist "stderr1.log" (type "stderr1.log") else (echo ^(missing^))',
    'echo.',
    'echo ===== stderr2.log =====',
    'if exist "stderr2.log" (type "stderr2.log") else (echo ^(missing^))',
    'echo.',
    'echo ===== data\\boot.log (latest) =====',
    'if exist "data\\boot.log" (type "data\\boot.log") else (echo ^(missing^))',
    'echo.',
    'pause',
    ''
  ]
    .join('\r\n')
    .replace('%~dp0%s', `%~dp0${args.name}.exe`),
  'utf8'
);

// 7) 清掉 data\ 下的 Chromium 缓存与日志（保留 Local Storage = 存档/设置/已读）
for (const sub of [
  'GPUCache',
  'Code Cache',
  'Cache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'blob_storage',
  'Crashpad',
  'logs'
]) {
  fs.rmSync(path.join(DATA, sub), { recursive: true, force: true });
}
for (const f of ['boot.log', 'stderr1.log', 'stderr2.log', 'boot-stderr.log', 'boot1.log', 'DevToolsActivePort']) {
  fs.rmSync(path.join(OUT, f), { force: true });
  fs.rmSync(path.join(DATA, f), { force: true });
}

// 8) 自签名（消除 SmartScreen「Windows 已保护你的电脑」）
//    证书由 tools/sign-app.ps1 创建/复用，并装进 CurrentUser\Root + TrustedPublisher。
//    失败不致命：未签名的包仍能跑，只是首次启动会弹提示。
try {
  const ps = path.join(HERE, 'sign-app.ps1');
  if (fs.existsSync(ps)) {
    // spawnSync 直接传 argv，不需要再包引号（包了反而变成带引号的字面路径）
    const r = spawnSync(
      'powershell',
      ['-ExecutionPolicy', 'Bypass', '-File', ps, '-AppDir', OUT],
      { stdio: 'inherit' }
    );
    if (r.status !== 0) console.warn('[package] 自签名失败（不影响运行），可稍后手动跑 tools/sign-app.ps1');
  }
} catch (e) {
  console.warn('[package] 自签名步骤跳过：' + e.message);
}

console.log('[package] 完成');
console.log(`  exe      ${launcherExe}`);
console.log(`  体积     ${mb(OUT)} MB`);
console.log(`  素材     ${mb(path.join(APP_RES, 'dist', 'assets'))} MB`);
