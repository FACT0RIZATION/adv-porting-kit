'use strict';

/**
 * ADV Porting Kit — Electron 主进程
 *
 * 打包后的便携目录结构：
 *   游戏.exe
 *   resources/app/main.cjs        ← 本文件
 *   resources/app/server.cjs      ← 静态服务（与自检脚本共用）
 *   resources/app/dist/**         ← vite 构建产物（含 assets/bg、chara、bgm、se、voice）
 *   resources/app/package.json
 *   data/**                       ← 首次运行时创建：存档 / 设置 / 已读 / boot.log
 *
 * 用本地 http 服务托管 dist 再让窗口加载：
 * `/assets/...` 绝对路径、ES module、音频 Range 请求（拖动进度）都能正常工作。
 *
 * 启动过程会写 data\boot.log（写不进去则退到 %TEMP%\furifure-boot.log），
 * 无窗口时先看这个日志定位卡在哪一步。
 */

const fs = require('node:fs');
const path = require('node:path');

// ---------- 启动日志（必须在 require('electron') 之前就可用） ----------
const EXE_DIR = path.dirname(process.execPath.replace(/\\/g, path.sep));
const LOG_CANDIDATES = [path.join(EXE_DIR, 'data', 'boot.log'), path.join(process.env.TEMP || '.', 'furifure-boot.log')];

function log(line) {
  const text = `[${new Date().toISOString()}] ${line}\r\n`;
  for (const target of LOG_CANDIDATES) {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.appendFileSync(target, text, 'utf8');
      return;
    } catch {
      /* 换下一个位置 */
    }
  }
}

process.on('uncaughtException', (err) => {
  log(`FATAL uncaughtException: ${err && err.stack ? err.stack : err}`);
  try {
    const { dialog } = require('electron');
    if (dialog) dialog.showErrorBox('游戏启动失败', String((err && err.stack) || err));
  } catch {
    /* ignore */
  }
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  log(`FATAL unhandledRejection: ${reason && reason.stack ? reason.stack : reason}`);
});

log(`--- boot ---`);
log(`execPath: ${process.execPath}`);
log(`exeDir: ${EXE_DIR}`);
log(`electron version: ${process.versions.electron}, chrome: ${process.versions.chrome}, node: ${process.versions.node}`);
log(`argv: ${process.argv.slice(1).join(' ')}`);

const electron = require('electron');
const { startServer } = require('./server.cjs');

const { app, BrowserWindow, Menu, shell, dialog } = electron;

// 用了 ELECTRON_RUN_AS_NODE=1 的环境（某些 Electron 宿主会把该变量透传给子进程）会退化成纯 node，
// 此时 require('electron') 返回的是可执行文件路径字符串，给出可读提示而不是静默退出。
if (!app) {
  log('FATAL 以 Node 模式运行：require("electron") 未返回 app（ELECTRON_RUN_AS_NODE 被设置？）');
  console.error(
    '[ADV Porting Kit] 当前以 Node 模式启动（环境变量 ELECTRON_RUN_AS_NODE 被设置）。\n' +
      '请清除该变量后再启动，例如：\n' +
      '  cmd:        set ELECTRON_RUN_AS_NODE= && 游戏.exe\n' +
      '  PowerShell: Remove-Item Env:ELECTRON_RUN_AS_NODE; .\\游戏.exe'
  );
  process.exit(1);
}

log(`app.isPackaged: ${app.isPackaged}`);

// 有些机器上 Chromium 的沙箱/GPU 子进程一创建就失败，进程带着 0x80000003 / 0xC0000409 直接退出，
// 表现就是「双击 exe 完全没反应」。默认在主进程里补上兼容开关（它们会传给子进程），
// 想强制常规模式：设 FURIFURE_COMPAT=0；想再关掉 GPU：设 FURIFURE_DISABLE_GPU=1。
const COMPAT = process.env.FURIFURE_COMPAT !== '0';
if (COMPAT) {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
  log('compat switches applied in-process (no-sandbox / disable-gpu-sandbox)');
}

if (process.env.FURIFURE_DISABLE_GPU === '1') {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  log('hardware acceleration disabled (FURIFURE_DISABLE_GPU=1)');
}

const APP_DIR = __dirname;
const ROOT = path.join(APP_DIR, 'dist');

// 便携存档：数据放在可执行文件旁边，整个文件夹拷走即可带走进度
if (app.isPackaged) {
  try {
    app.setPath('userData', path.join(EXE_DIR, 'data'));
    app.setPath('sessionData', path.join(EXE_DIR, 'data'));
    log(`userData: ${app.getPath('userData')}`);
  } catch (err) {
    log(`WARN 无法设置便携存档目录，回退系统默认位置: ${err.message}`);
  }
}

let mainWindow = null;
let httpServer = null;

async function createWindow() {
  log('createWindow: start');
  const indexFile = path.join(ROOT, 'index.html');
  if (!fs.existsSync(indexFile)) {
    log(`FATAL 缺少 ${indexFile}`);
    dialog.showErrorBox(
      '缺少游戏数据',
      `未找到：\n${indexFile}\n\n请确认整个文件夹被完整拷出（resources/app/dist 不能缺）。`
    );
    app.quit();
    return;
  }

  // 按目录名派生固定本地端口，保证每次重启都是同一个 http://127.0.0.1:<port> origin，
  // 从而持久化 localStorage（设置 / 存档 / 已读 / CG 解锁）；仅在端口被占用时退回随机端口。
  const baseName = path.basename(EXE_DIR) || 'adv-porting-kit';
  let h = 2166136261;
  for (let i = 0; i < baseName.length; i++) {
    h ^= baseName.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const preferredPort = 47100 + ((h >>> 0) % 800);

  const saveDir = path.join(EXE_DIR, 'save');
  let port;
  try {
    let started;
    try {
      started = await startServer(ROOT, { port: preferredPort, saveDir });
    } catch {
      started = await startServer(ROOT, { port: 0, saveDir });
    }
    httpServer = started.server;
    port = started.port;
    log(`http server: ${started.url} (saveDir: ${saveDir})`);
  } catch (err) {
    log(`FATAL 本地服务启动失败: ${err.stack || err}`);
    dialog.showErrorBox('启动失败', `本地服务启动失败：${err.message}`);
    app.quit();
    return;
  }

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#05060a',
    show: true,
    autoHideMenuBar: true,
    title: 'ADV Porting Kit',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  log('createWindow: BrowserWindow created (shown immediately)');

  mainWindow.once('ready-to-show', () => {
    log('event: ready-to-show');
    if (!mainWindow.isVisible()) mainWindow.show();
  });;

  mainWindow.once('ready-to-show', () => {
    log('event: ready-to-show → show()');
    mainWindow.show();
  });

  mainWindow.webContents.on('did-finish-load', () => log('event: did-finish-load'));
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => log(`event: did-fail-load ${code} ${desc} ${url}`));
  mainWindow.webContents.on('render-process-gone', (_e, details) => log(`event: render-process-gone ${JSON.stringify(details)}`));
  mainWindow.webContents.on('console-message', (_e, level, message) => {
    if (level >= 2) log(`renderer console(${level}): ${message}`);
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`).catch((err) => log(`WARN loadURL failed: ${err.message}`));
  log('createWindow: loadURL resolved');

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'Escape' && mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
      event.preventDefault();
    } else if (input.key === 'F12') {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // 外链走系统浏览器，避免把游戏窗口导航走
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    log('event: window closed');
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
log(`single instance lock: ${gotLock}`);

if (!gotLock) {
  log('另一个实例已持有单实例锁 → 本进程退出（若看不到窗口，请结束残留进程后重试）');
  try {
    dialog.showErrorBox(
      '游戏已经在运行',
      '检测到已有一个游戏进程在运行，本次启动已退出。\n\n' +
        '如果看不到它的窗口，请在「任务管理器 → 详细信息」里结束该进程后重试，\n' +
        '或者在 PowerShell 执行：\n' +
        'Get-Process | Where-Object { $_.Path -like "*游戏*" } | Stop-Process -Force'
    );
  } catch {
    /* ignore */
  }
  app.quit();
} else {
  app.on('second-instance', () => {
    log('event: second-instance');
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    log('event: app ready');
    return createWindow();
  }).catch((err) => {
    log(`FATAL whenReady/createWindow: ${err.stack || err}`);
  });

  app.on('window-all-closed', () => {
    log('event: window-all-closed → quit');
    app.quit();
  });

  app.on('will-quit', () => {
    log('event: will-quit');
    if (httpServer) httpServer.close();
  });
}
