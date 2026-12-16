#!/usr/bin/env node
// unpack-iga.mjs — Extract Innocent Grey Archive (*.iga) files.
//
// Format (verified against RikuKH3/igapack Delphi source and the Cure Girl
// archives shipped with the game):
//
//   0x00  u32   magic "IGA0" (0x30414749)
//   0x04  u32   header field (unused by the reader; varies per archive)
//   0x08  u32   2
//   0x0C  u32   2
//   0x10  vlq   entry-table byte length
//         blk   entry table: repeated triples (filenamePos, dataPos, dataSize)
//         vlq   filename-blob byte length
//         blk   filename blob: one vlq per character (byte = cp shl 1 or 1)
//         data  entry payloads, each byte XOR'd with (index + 2)
//
// vlq: 7 bits per byte, bit0 is the continuation flag (0 = more, 1 = last),
// accumulated as `acc = (acc << 7) | byte` then finally `acc >>> 1`.
//
// Usage:
//   node tools/unpack-iga.mjs <file.iga> [outDir] [--list] [--force]
//   node tools/unpack-iga.mjs <gameDir>  [outDir] [--list]   # all *.iga in dir

import fs from 'node:fs';
import path from 'node:path';

function getMultibyte(buf, pos, end) {
  let acc = 0;
  for (let guard = 0; guard < 8; guard++) {
    if (pos >= end) throw new Error(`vlq overrun at 0x${pos.toString(16)}`);
    const b = buf[pos++];
    acc = ((acc << 7) | b) >>> 0;
    if (acc & 1) return { value: acc >>> 1, next: pos };
  }
  throw new Error(`vlq too long at 0x${pos.toString(16)}`);
}

function readIndex(fd, fileSize) {
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const magic = head.readUInt32LE(0);
  if (magic !== 0x30414749) {
    throw new Error(`bad magic 0x${magic.toString(16)} (expected 0x30414749 "IGA0")`);
  }
  const fields = [head.readUInt32LE(4), head.readUInt32LE(8), head.readUInt32LE(12)];

  // Read a chunk large enough to cover table + filenames (retry doubling).
  let span = 1 << 16;
  let buf;
  let tableLen, filenamesLen, tableStart, filenamesStart, dataStart;
  for (;;) {
    const len = Math.min(span, fileSize);
    buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    try {
      let p = 0x10;
      tableLen = getMultibyte(buf, p, len);
      p = tableLen.next;
      tableStart = p;
      if (p + tableLen.value > len) throw new RangeError('table');
      p += tableLen.value;
      filenamesLen = getMultibyte(buf, p, len);
      p = filenamesLen.next;
      filenamesStart = p;
      if (p + filenamesLen.value > len) throw new RangeError('names');
      dataStart = p + filenamesLen.value;
      break;
    } catch (e) {
      if (len >= fileSize) throw e;
      span *= 4;
    }
  }

  const entries = [];
  const tableEnd = tableStart + tableLen.value;
  let p = tableStart;
  while (p < tableEnd) {
    const f = getMultibyte(buf, p, tableEnd); p = f.next;
    const d = getMultibyte(buf, p, tableEnd); p = d.next;
    const s = getMultibyte(buf, p, tableEnd); p = s.next;
    entries.push({ filenamePos: f.value, dataPos: d.value, dataSize: s.value });
  }

  const namesEnd = filenamesStart + filenamesLen.value;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const stop = i + 1 < entries.length ? entries[i + 1].filenamePos : filenamesLen.value;
    let q = filenamesStart + e.filenamePos;
    const chars = [];
    while (q < filenamesStart + stop) {
      const c = getMultibyte(buf, q, namesEnd);
      q = c.next;
      chars.push(String.fromCharCode(c.value));
    }
    e.name = chars.join('');
    if (e.dataPos + e.dataSize > dataStart + 0) {
      // bounds are checked against file size below; dataStart offsets are
      // relative to the data block
    }
  }

  return { fields, tableLen: tableLen.value, filenamesLen: filenamesLen.value, dataStart, entries };
}

function detectKind(buf) {
  const head = (n) => buf.subarray(0, n).toString('latin1');
  if (head(2) === 'BM') return 'bmp';
  if (head(4) === 'OggS') return 'ogg';
  if (head(4) === 'RIFF') return 'wav';
  if (head(4) === '\x89PNG') return 'png';
  if (head(4) === '%PDF') return 'pdf';
  if (head(3) === 'ID3') return 'mp3';
  if (head(4) === 'IGA0') return 'iga';
  const texty = buf.subarray(0, Math.min(buf.length, 256));
  let printable = 0;
  for (const b of texty) if (b === 9 || b === 10 || b === 13 || (b >= 0x20 && b < 0x7f)) printable++;
  if (texty.length && printable / texty.length > 0.95) return 'text';
  return 'bin';
}

function decryptInto(buf) {
  for (let i = 0; i < buf.length; i++) buf[i] = buf[i] ^ ((i + 2) & 0xff);
  return buf;
}

function extractOne(fd, fileSize, file, outDir, opts) {
  const idx = readIndex(fd, fileSize);
  const { entries, dataStart } = idx;
  const tag = path.basename(file);
  console.log(
    `\n== ${tag}  ${(fileSize / 1048576).toFixed(1)} MiB  entries=${entries.length}  ` +
      `header=[${idx.fields.map((v) => '0x' + v.toString(16)).join(', ')}]  ` +
      `table=${idx.tableLen}B names=${idx.filenamesLen}B data@0x${dataStart.toString(16)}`
  );

  const kinds = new Map();
  let written = 0;
  let bytes = 0;
  for (const e of entries) {
    const abs = dataStart + e.dataPos;
    if (abs + e.dataSize > fileSize) {
      console.warn(`  !! out of range: ${e.name} (${e.dataPos}+${e.dataSize})`);
      continue;
    }
    if (opts.list) {
      const sample = Buffer.alloc(Math.min(4, e.dataSize));
      if (sample.length) fs.readSync(fd, sample, 0, sample.length, abs);
      const kind = detectKind(decryptInto(Buffer.from(sample)));
      console.log(`  ${e.dataSize.toString().padStart(10)}  ${kind.padEnd(4)}  ${e.name}`);
      continue;
    }
    const target = path.join(outDir, e.name);
    if (!opts.force && fs.existsSync(target)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const CHUNK = 8 * 1024 * 1024;
    const out = fs.openSync(target, 'w');
    try {
      let done = 0;
      const buf = Buffer.allocUnsafe(Math.min(CHUNK, e.dataSize) || 1);
      let kindBuf = null;
      while (done < e.dataSize) {
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, e.dataSize - done), abs + done);
        if (n <= 0) break;
        for (let i = 0; i < n; i++) buf[i] = buf[i] ^ ((done + i + 2) & 0xff);
        if (!kindBuf) kindBuf = Buffer.from(buf.subarray(0, Math.min(n, 16)));
        fs.writeSync(out, buf, 0, n);
        done += n;
      }
      const kind = kindBuf ? detectKind(kindBuf) : 'bin';
      kinds.set(kind, (kinds.get(kind) || 0) + 1);
      written++;
      bytes += done;
    } finally {
      fs.closeSync(out);
    }
  }

  if (!opts.list) {
    const list = [...kinds.entries()].map(([k, v]) => `${k}=${v}`).join(' ');
    console.log(`  wrote ${written} files, ${(bytes / 1048576).toFixed(1)} MiB  [${list}]`);
  }
  return entries.length;
}

const argv = process.argv.slice(2);
const opts = { list: argv.includes('--list'), force: argv.includes('--force') };
const positional = argv.filter((a) => !a.startsWith('--'));
if (!positional.length) {
  console.log('usage: node tools/unpack-iga.mjs <file.iga|dir> [outDir] [--list] [--force]');
  process.exit(1);
}
const input = path.resolve(positional[0]);
const stat = fs.statSync(input);
const files = stat.isDirectory()
  ? fs.readdirSync(input).filter((f) => /\.iga$/i.test(f)).map((f) => path.join(input, f))
  : [input];

const outRoot = positional[1]
  ? path.resolve(positional[1])
  : path.join(path.dirname(files[0]), path.basename(files[0], path.extname(files[0])));

let total = 0;
for (const file of files) {
  const outDir = files.length > 1 ? path.join(outRoot, path.basename(file, '.iga')) : outRoot;
  if (!opts.list) fs.mkdirSync(outDir, { recursive: true });
  const fd = fs.openSync(file, 'r');
  try {
    total += extractOne(fd, fs.statSync(file).size, file, outDir, opts);
  } finally {
    fs.closeSync(fd);
  }
}
console.log(`\nDone. ${files.length} archive(s), ${total} entries.`);
