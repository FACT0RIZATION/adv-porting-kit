// NeXAS (GIGA / Minato Soft) PAC 解包器
// 格式来源：zbspac/PackageFormat.txt
//   0x00 "PAC?"  0x04 u32 条目数  0x08 u32 变体号
//   0x0c 起为数据区
//   文件尾部： [加密索引][u32 索引长度]
//   加密索引 = Huffman 编码后再逐字节 XOR 0xFF
//   Huffman 树在索引开头：bit1=内部节点(左子树,右子树)，bit0=叶子(后接 1 字节值)
//   条目结构： name[64] SJIS + u32 offset + u32 encodedLen + u32 decodedLen
//   encodedLen != decodedLen 时用 zlib(deflate) 解压
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

class BitReader {
  constructor(buf, bitPos = 0) { this.buf = buf; this.pos = bitPos; }
  bit() {
    const byte = this.buf[this.pos >> 3];
    if (byte === undefined) throw new Error('BitReader EOF');
    const b = (byte >> (7 - (this.pos & 7))) & 1;
    this.pos++;
    return b;
  }
  byte() {
    let v = 0;
    for (let i = 0; i < 8; i++) v = (v << 1) | this.bit();
    return v;
  }
}

function buildTree(br) {
  if (br.bit() === 1) {
    const left = buildTree(br);
    const right = buildTree(br);
    return { left, right };
  }
  return { value: br.byte() };
}

export function readIndex(buf) {
  const size = buf.length;
  const indexLen = buf.readUInt32LE(size - 4);
  const start = size - 4 - indexLen;
  if (start < 12) throw new Error(`索引长度异常 ${indexLen}`);
  const enc = buf.subarray(start, size - 4);
  const dec = Buffer.alloc(enc.length);
  for (let i = 0; i < enc.length; i++) dec[i] = enc[i] ^ 0xff;
  const br = new BitReader(dec);
  const tree = buildTree(br);
  const count = buf.readUInt32LE(4);
  const need = count * 76;
  const values = [];
  try {
    while (values.length < need) {
      let node = tree;
      while (node.left || node.right) node = br.bit() === 0 ? node.left : node.right;
      values.push(node.value);
    }
  } catch (e) {
    throw new Error(`Huffman 解码提前结束 ${values.length}/${need}: ${e.message}`);
  }
  const bytes = Buffer.from(values);
  const list = [];
  for (let i = 0; i < count; i++) {
    const o = i * 76;
    const rawName = bytes.subarray(o, o + 64);
    const z = rawName.indexOf(0);
    const name = rawName.subarray(0, z < 0 ? 64 : z).toString('latin1');
    list.push({
      name,
      offset: bytes.readUInt32LE(o + 64),
      encodedLen: bytes.readUInt32LE(o + 68),
      decodedLen: bytes.readUInt32LE(o + 72),
    });
  }
  return { indexStart: start, indexLen, entries: list, header: { count, variant: buf.readUInt32LE(8) } };
}

export function extract(pacPath, outDir, { only = null, verbose = true } = {}) {
  const buf = fs.readFileSync(pacPath);
  const idx = readIndex(buf);
  const dataBase = 12;
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = [];
  let done = 0;
  for (const e of idx.entries) {
    if (only && !only(e)) continue;
    const abs = dataBase + e.offset;
    const raw = buf.subarray(abs, abs + e.encodedLen);
    let data;
    if (e.encodedLen === e.decodedLen) data = raw;
    else data = zlib.inflateSync(raw);
    const safe = e.name.replace(/[\\/:*?"<>|]/g, '_');
    const target = path.join(outDir, safe);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    manifest.push({ ...e, abs, decoded: data.length });
    done++;
    if (verbose && done % 500 === 0) console.log('  ...', done);
  }
  fs.writeFileSync(path.join(outDir, '_manifest.json'), JSON.stringify(manifest, null, 1));
  return { header: idx.header, indexLen: idx.indexLen, total: idx.entries.length, extracted: manifest.length };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const [, , pac, out] = process.argv;
  if (!pac) { console.log('用法: node tools/nexas-pac.mjs <xxx.pac> [输出目录]'); process.exit(1); }
  const t = Date.now();
  const r = extract(pac, out || `${pac}_unpack`);
  console.log(JSON.stringify(r, null, 1), `${Date.now() - t}ms`);
}
