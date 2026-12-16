import fs from 'node:fs';
import path from 'node:path';

/**
 * 连到已经在跑的 Chromium/Electron 调试端口，截一张图。
 * Usage: node tools/cdp-attach.mjs <port> <out.png> [urlFilter] [jsToRun] [waitAfterJsMs]
 */

const port = process.argv[2] ?? '9333';
const out = process.argv[3] ?? 'shots/attach.png';
const filter = process.argv[4] ?? '';
const beforeJs = process.argv[5] ?? '';
const waitMs = Number(process.argv[6] ?? 2500);

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((t) => t.type === 'page' && t.url.includes(filter)) ?? list.find((t) => t.type === 'page');
if (!target) {
  console.error('[attach] 没找到页面，targets:', list.map((t) => `${t.type}:${t.url}`));
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();

function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((resolve) => pending.set(mid, resolve));
}

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result);
    pending.delete(msg.id);
  }
});

await new Promise((r) => ws.addEventListener('open', r));

const probe = await send('Runtime.evaluate', {
  expression: `(() => {
    const c = document.querySelector('canvas');
    return JSON.stringify({
      url: location.href,
      title: document.title,
      hasCanvas: !!c,
      canvas: c ? [c.width, c.height] : null,
      bodyLen: document.body.innerText.length,
      store: typeof window.__furifure !== 'undefined'
    });
  })()`,
  returnByValue: true
});
console.log('probe:', probe.result?.value ?? probe);

if (beforeJs) {
  const r = await send('Runtime.evaluate', { expression: beforeJs, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) console.error('[attach] js error:', r.exceptionDetails.text);
  else console.log('js ->', JSON.stringify(r.result?.value));
  await new Promise((res) => setTimeout(res, waitMs));
  const probe2 = await send('Runtime.evaluate', {
    expression: `(() => {
      const c = document.querySelector('canvas');
      const s = window.__furifure && window.__furifure.getState ? window.__furifure.getState() : null;
      return JSON.stringify({
        hasCanvas: !!c,
        canvas: c ? [c.width, c.height] : null,
        screen: s && s.screen,
        scene: s && s.currentSceneId,
        text: s && s.currentDialogue && s.currentDialogue.text_zh,
        bg: s && s.currentBg
      });
    })()`,
    returnByValue: true
  });
  console.log('state:', probe2.result?.value ?? probe2);
}

await send('Page.enable');
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('screenshot ->', out);
ws.close();
process.exit(0);
