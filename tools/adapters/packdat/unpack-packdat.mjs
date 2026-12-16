import fs from 'node:fs';
import path from 'node:path';

/**
 * PACKDAT.2 archive unpacker for 《フリフレ》 (Noesis).
 * Usage:
 *   node tools/unpack-packdat.mjs --input ../free_friend_Chs --out ./unpacked [--only script.dat]
 */

function parseArgs(argv) {
  const args = { input: '../free_friend_Chs', out: './unpacked', only: null };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--input' && argv[i + 1]) args.input = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (argv[i] === '--only' && argv[i + 1]) args.only = argv[++i];
  }
  return args;
}

/**
 * 各归档的「加密」规则完全不同（flags 字段不可信，实测按归档名分派才正确）：
 *   bmp.dat    flags 0x30010000 → 32-bit ROL 密钥流
 *   script.dat flags 0x20000000 → 每字节 XOR 0xFF
 *   chara.dat / system.dat / bgm.dat / se.dat / voice.dat → 明文存储（不能 XOR！）
 * 例：bgm.dat 条目原始字节直接就是 "OggS"；chara.dat 条目原始字节直接是 "BM"。
 */
function decodeEntry(raw, flags, archiveName = '') {
  const f = flags >>> 0;
  const base = archiveName.toLowerCase();
  if (base === 'script') {
    const out = Buffer.allocUnsafe(raw.length);
    for (let i = 0; i < raw.length; i++) {
      out[i] = raw[i] ^ 0xff;
    }
    return { data: out, status: 'decoded' };
  }
  // 本作 chara.dat / system.dat 与 bmp.dat 用同一套 32-bit ROL 密钥流（flags 0x30010000），
  // 而 script 是 XOR 0xFF（flags 0x20000000），bgm/se/voice 是明文 OggS。
  // 因此先按归档名判 script，再按 flags 判 ROL，其余原样。
  if (base === 'bmp' || f === 0x30010000) {
    const data = Buffer.from(raw);
    const dwordCount = data.length >>> 2;
    let key = (((dwordCount << ((dwordCount & 7) + 8)) >>> 0) ^ dwordCount) >>> 0;
    for (let i = 0; i < dwordCount; i++) {
      const enc = data.readUInt32LE(i * 4);
      const dec = (enc ^ key) >>> 0;
      data.writeUInt32LE(dec, i * 4);
      const rot = dec % 24;
      key = rot === 0 ? key : (((key << rot) | (key >>> (32 - rot))) >>> 0);
    }
    return { data, status: 'decoded' };
  }
  return { data: raw, status: `raw(0x${f.toString(16)})` };
}

export function unpackArchive(datPath, outDir) {
  const buf = fs.readFileSync(datPath);
  const magic = buf.subarray(0, 8).toString('ascii');
  if (magic !== 'PACKDAT.') {
    throw new Error(`Unsupported archive magic in ${datPath}: ${magic}`);
  }

  const count = buf.readUInt32LE(12);
  const archiveName = path.basename(datPath, '.dat');
  fs.mkdirSync(outDir, { recursive: true });

  const manifest = [];
  for (let i = 0; i < count; i++) {
    const off = 16 + i * 48;
    const name = buf
      .subarray(off, off + 32)
      .toString('ascii')
      .replace(/\0.*$/, '');
    const dataOff = buf.readUInt32LE(off + 32);
    const flags = buf.readUInt32LE(off + 36);
    const uncompSize = buf.readUInt32LE(off + 40);
    const compSize = buf.readUInt32LE(off + 44);

    const raw = buf.subarray(dataOff, dataOff + compSize);
    const { data, status } = decodeEntry(raw, flags, archiveName);

    const dest = path.join(outDir, name);
    fs.writeFileSync(dest, data);
    manifest.push({ name, offset: dataOff, compSize, uncompSize, flags: `0x${(flags >>> 0).toString(16)}`, status });
  }

  return manifest;
}

function main() {
  const args = parseArgs(process.argv);
  const inputDir = path.resolve(args.input);
  const outRoot = path.resolve(args.out);

  if (!fs.existsSync(inputDir)) {
    console.error(`Input directory not found: ${inputDir}`);
    process.exit(1);
  }

  const files = fs
    .readdirSync(inputDir)
    .filter((f) => f.endsWith('.dat') && (!args.only || f === args.only));

  for (const file of files) {
    const datPath = path.join(inputDir, file);
    const subDir = path.join(outRoot, path.basename(file, '.dat'));
    const manifest = unpackArchive(datPath, subDir);
    const decodedCount = manifest.filter((m) => m.status === 'decoded').length;
    console.log(`[unpack] ${file}: ${manifest.length} entries (${decodedCount} decoded) -> ${subDir}`);
  }
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('unpack-packdat.mjs')) {
  main();
}
