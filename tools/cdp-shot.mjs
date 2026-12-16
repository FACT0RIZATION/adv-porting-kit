// 通过 CDP 驱动无头 Edge：抓控制台错误 + 截图，用于本地联调验证。
// 用法: node tools/cdp-shot.mjs <url> <out.png> [waitMs] [beforeJs|@file.js]
// beforeJs 以 @ 开头时从该文件读取（避免命令行引号转义地狱）
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const url = process.argv[2] ?? 'http://localhost:5199/';
const out = process.argv[3] ?? 'shots/out.png';
const waitMs = Number(process.argv[4] ?? 6000);
let beforeJs = process.argv[5] ?? '';
if (beforeJs.startsWith('@')) {
  beforeJs = await readFile(beforeJs.slice(1), 'utf8');
}
const PORT = 9411 + Math.floor(Math.random() * 400);

await mkdir(out.replace(/[\\/][^\\/]+$/, ''), { recursive: true });

const child = spawn(
  EDGE,
  [
    '--headless=new',
    '--hide-scrollbars',
    '--window-size=1280,960',
    '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${process.cwd()}\\tmp\\cdp-prof-${PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ],
  { stdio: 'ignore' }
);

const waitForTargets = async () => {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('DevTools endpoint did not come up');
};

const wsUrl = await waitForTargets();
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
    return;
  }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = (msg.params.args ?? [])
      .map((a) => (a.value !== undefined ? String(a.value) : a.description ?? a.type))
      .join(' ');
    logs.push(`[console.${msg.params.type}] ${text}`);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    logs.push(`[exception] ${d.exception?.description ?? d.text}`);
  }
  if (msg.method === 'Log.entryAdded') {
    logs.push(`[log.${msg.params.entry.level}] ${msg.params.entry.text}`);
  }
  if (msg.method === 'Network.responseReceived') {
    const r = msg.params.response;
    if (r.status >= 400) logs.push(`[net ${r.status}] ${r.url}`);
  }
  if (msg.method === 'Network.loadingFailed') {
    logs.push(`[net fail] ${msg.params.errorText} ${msg.params.requestId}`);
  }
});

const send = (method, params = {}) =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

await send('Runtime.enable');
await send('Log.enable');
await send('Network.enable');
await send('Page.enable');
await send('Page.navigate', { url });
await sleep(waitMs);

if (beforeJs) {
  const r = await send('Runtime.evaluate', { expression: beforeJs, awaitPromise: true, returnByValue: true });
  const value = r.result?.result?.value;
  if (value !== undefined) console.log('beforeJs ->', String(value).slice(0, 3000));
  if (r.result?.exceptionDetails) {
    console.log('beforeJs EXCEPTION:', r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  }
  await sleep(900);
}

const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
if (shot.result?.data) {
  await writeFile(out, Buffer.from(shot.result.data, 'base64'));
  console.log(`screenshot -> ${out}`);
}

const probe = await send('Runtime.evaluate', {
  expression: `JSON.stringify({
    canvases: [...document.querySelectorAll('canvas')].map(c => ({ w: c.width, h: c.height, cls: c.className })),
    webgl: (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })(),
    title: document.title,
    bodyLen: document.body.innerText.length
  })`,
  returnByValue: true
});
console.log('probe:', probe.result?.result?.value);
console.log('--- console ---');
for (const line of logs.slice(0, 40)) console.log(line);

ws.close();
child.kill();
process.exit(0);
