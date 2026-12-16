#!/usr/bin/env node
// flf2-prep.mjs — フリフレ２ (Noesis, igscript "-x") script prep:
//   1) IGA entry payload is XOR'd with (index+2)  → handled by unpack-iga.mjs
//   2) the .s payload itself is XOR'd with 0xFF    → handled here
//
// Usage:
//   node tools/flf2-prep.mjs --in build/frif2/script_jp --out build/frif2/plain/jp
//   node tools/flf2-prep.mjs --jp build/frif2/script_jp --cn build/frif2/script_cn --out build/frif2/plain
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = {};
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) {
    const k = argv[i].slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    opt[k] = v;
  }
}

function decodeDir(inDir, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const files = fs.readdirSync(inDir).filter((f) => /\.s$/i.test(f)).sort();
  let total = 0;
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(inDir, f));
    const out = Buffer.from(src);
    for (let i = 0; i < out.length; i++) out[i] ^= 0xff;
    // sanity: u16 opcode family 0x08xx / 0x04xx / 0x0Cxx / 0x10xx / 0x20xx
    const op = out.readUInt16LE(0);
    if (![(op >> 8) === 0x08, (op >> 8) === 0x04].some(Boolean)) bad.push(`${f}@0x${op.toString(16)}`);
    fs.writeFileSync(path.join(outDir, f), out);
    total += out.length;
  }
  console.log(`${inDir} -> ${outDir}: ${files.length} files, ${(total / 1048576).toFixed(2)} MiB`);
  if (bad.length) console.log(`  !! unexpected first opcode: ${bad.slice(0, 10).join(', ')}`);
}

if (opt.in) {
  decodeDir(path.resolve(opt.in), path.resolve(opt.out));
} else if (opt.jp || opt.cn) {
  const root = path.resolve(opt.out || 'build/frif2/plain');
  if (opt.jp) decodeDir(path.resolve(opt.jp), path.join(root, 'jp'));
  if (opt.cn) decodeDir(path.resolve(opt.cn), path.join(root, 'cn'));
} else {
  console.log('usage: node tools/flf2-prep.mjs --in <dir> --out <dir>  |  --jp <dir> --cn <dir> --out <root>');
  process.exit(1);
}
