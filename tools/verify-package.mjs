import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/**
 * 打包自检：用打包目录里的 resources/app/dist 起同一个静态服务，
 * 校验 index.html、main bundle、图片、OGG Range 请求与 SPA 兜底。
 *
 * Usage:
 *   node tools/verify-package.mjs --app "D:/.../フリフレ/resources/app"
 */

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const args = { app: path.resolve('..', 'フリフレ', 'resources', 'app') };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--app' && argv[i + 1]) args.app = path.resolve(argv[++i]);
  }
  return args;
}

const args = parseArgs(process.argv);
const DIST = path.join(args.app, 'dist');
const { startServer } = require(path.join(args.app, 'server.cjs'));

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('[verify] 找不到 dist/index.html:', DIST);
  process.exit(1);
}

const { server, url } = await startServer(DIST);
console.log('[verify] serving', DIST, '->', url);

const checks = [];
const ok = (name, cond, detail = '') => {
  checks.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
};

// 1) 首页
const indexRes = await fetch(url);
const indexText = await indexRes.text();
ok('index.html 200', indexRes.status === 200, `${indexRes.status}, ${indexText.length} bytes`);
const jsMatch = /src="([^"]*assets\/[^"]+\.js)"/.exec(indexText);
ok('index 引用了打包后的 js', !!jsMatch, jsMatch?.[1] ?? '');

// 2) 主 bundle
if (jsMatch) {
  const jsUrl = new URL(jsMatch[1].replace(/^\//, ''), url);
  const jsRes = await fetch(jsUrl);
  const jsBuf = Buffer.from(await jsRes.arrayBuffer());
  ok('main bundle 可加载', jsRes.status === 200 && jsBuf.length > 100000, `${jsRes.status}, ${(jsBuf.length / 1024).toFixed(0)} KB`);
  // 本作数据是外部 JSON 导入进 bundle 的，用界面上稳定出现的中文文案当探针
  ok('bundle 内含中文脚本', jsBuf.includes(Buffer.from('开始游戏')), '');
}

// 3) 素材：不写死文件名，按打包目录里实际存在的文件取样（不同作品素材命名不同）
function firstAsset(dir, re) {
  const abs = path.join(DIST, 'assets', dir);
  if (!fs.existsSync(abs)) return null;
  const f = fs.readdirSync(abs).filter((n) => re.test(n)).sort()[0];
  return f ? `assets/${dir}/${f}` : null;
}
const samples = [
  ['背景', firstAsset('bg', /\.png$/i)],
  ['立绘', firstAsset('chara', /\.png$/i)],
  ['BGM', firstAsset('bgm', /\.ogg$/i)],
  ['语音', firstAsset('voice', /\.ogg$/i)]
].filter(([, rel]) => rel);

for (const [label, rel] of samples) {
  const r = await fetch(new URL(rel, url));
  const buf = Buffer.from(await r.arrayBuffer());
  ok(`${label} ${path.basename(rel)}`, r.status === 200 && buf.length > 1000, `${r.status}, ${(buf.length / 1024).toFixed(0)} KB`);
}

// 4) 音频 Range 请求（进度拖动依赖）
const bgmRel = samples.find(([label]) => label === 'BGM')?.[1];
const rangeRes = bgmRel ? await fetch(new URL(bgmRel, url), { headers: { Range: 'bytes=0-1023' } }) : null;
const rangeBuf = rangeRes ? Buffer.from(await rangeRes.arrayBuffer()) : Buffer.alloc(0);
ok(
  'OGG Range 206',
  !!rangeRes && rangeRes.status === 206 && rangeBuf.length === 1024 && /bytes 0-1023\//.test(rangeRes.headers.get('content-range') ?? ''),
  rangeRes ? `${rangeRes.status}, ${rangeRes.headers.get('content-range')}` : 'no bgm'
);

// 5) SPA 兜底
const spaRes = await fetch(new URL('flowchart/deep/link', url));
ok('未知路径回 index.html', spaRes.status === 200 && (await spaRes.text()).includes('<div id="root">'), String(spaRes.status));

server.close();

const failed = checks.filter((c) => !c.pass);
console.log(`\n[verify] ${checks.length - failed.length}/${checks.length} 通过`);
process.exit(failed.length ? 1 : 0);
