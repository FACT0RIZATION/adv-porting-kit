import fs from 'node:fs';
import path from 'node:path';

/**
 * 《フリフレ》 (.s) script converter -> JSON SceneScript format.
 * Extracts asset cues (BGM, BMP, Voice) and CJK text strings, then aligns
 * them into bilingual SceneScript objects.
 *
 * Usage:
 *   node tools/parse-script.mjs --in ./unpacked/script --out ./src/data/converted [--encoding gbk]
 */

function parseArgs(argv) {
  const args = { inDir: './unpacked/script', outDir: './src/data/converted', encoding: 'gbk' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--in' && argv[i + 1]) args.inDir = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.outDir = argv[++i];
    else if (argv[i] === '--encoding' && argv[i + 1]) args.encoding = argv[++i];
  }
  return args;
}

/**
 * Scans decoded .s binary for null-terminated ASCII asset identifiers and
 * CJK dialogue strings, preserving execution order.
 */
export function parseScriptBinary(buf, sceneId, encoding = 'gbk') {
  const decoder = new TextDecoder(encoding, { fatal: false });
  const commands = [];
  let cmdIdx = 0;
  let pendingVoice = null;
  let pendingSpeaker = null;

  const nextId = (prefix) => `${sceneId}_${prefix}_${String(++cmdIdx).padStart(4, '0')}`;

  // Extract printable ASCII tokens & CJK chunks (>= 4 bytes)
  let i = 0;
  while (i < buf.length) {
    // Check for null-terminated ASCII identifier (voice / bgm / bmp / se)
    if (buf[i] >= 0x20 && buf[i] <= 0x7e) {
      let end = i;
      while (end < buf.length && buf[end] >= 0x20 && buf[end] <= 0x7e) end++;
      if (buf[end] === 0x00 && end - i >= 4) {
        const token = buf.subarray(i, end).toString('ascii');
        if (/^bgm\d+/i.test(token)) {
          commands.push({
            id: nextId('bgm'),
            type: 'bgm',
            asset: `bgm/${token.replace(/\.ogg$/i, '')}.ogg`,
            loop: true,
            fadeInMs: 600
          });
        } else if (/^se\d+/i.test(token)) {
          commands.push({
            id: nextId('se'),
            type: 'se',
            asset: `se/${token.replace(/\.ogg$/i, '')}.ogg`
          });
        } else if (/\.png$/i.test(token)) {
          const isBg = /^(bg|e\d)/i.test(token);
          if (isBg) {
            commands.push({
              id: nextId('bg'),
              type: 'bg',
              asset: `bg/${token}`,
              transition: 'fade',
              durationMs: 500
            });
          } else {
            commands.push({
              id: nextId('chara'),
              type: 'chara',
              charaId: token.slice(0, 3).toLowerCase(),
              sprite: `chara/${token}`,
              position: 'center',
              transition: 'fade',
              durationMs: 300
            });
          }
        } else if (/^[a-z]{3}\d{4}[a-z]?$/i.test(token)) {
          pendingVoice = `voice/${token}.ogg`;
        }
        i = end + 1;
        continue;
      }
    }

    // Check for CJK double-byte string terminated by 0x00
    if (buf[i] >= 0x81 && i + 1 < buf.length && buf[i + 1] >= 0x40) {
      let end = i;
      while (end + 1 < buf.length && buf[end] >= 0x81) {
        end += 2;
      }
      if (buf[end] === 0x00 && end - i >= 4) {
        const rawText = decoder.decode(buf.subarray(i, end)).replace(/\uFFFD/g, '').trim();
        if (rawText.startsWith('＃') && rawText.length > 1) {
          pendingSpeaker = rawText.slice(1).trim();
        } else if (rawText.length >= 2) {
          const isZh = encoding.toLowerCase() === 'gbk' || encoding.toLowerCase() === 'gb18030';
          commands.push({
            id: nextId('dlg'),
            type: 'dialogue',
            speaker_jp: pendingSpeaker ? (isZh ? `[JP待对齐] ${pendingSpeaker}` : pendingSpeaker) : '',
            speaker_zh: pendingSpeaker ? (isZh ? pendingSpeaker : `[ZH待翻译] ${pendingSpeaker}`) : '',
            text_jp: isZh ? `[JP待对齐] ${rawText}` : rawText,
            text_zh: isZh ? rawText : `[ZH待翻译] ${rawText}`,
            ...(pendingVoice ? { voice: pendingVoice } : {})
          });
          pendingVoice = null;
          pendingSpeaker = null;
        }
        i = end + 1;
        continue;
      }
    }

    i++;
  }

  return {
    id: sceneId,
    title_jp: sceneId,
    title_zh: sceneId,
    route: 'common',
    commands
  };
}

function main() {
  const args = parseArgs(process.argv);
  const inDir = path.resolve(args.inDir);
  const outDir = path.resolve(args.outDir);

  if (!fs.existsSync(inDir)) {
    console.error(`Unpacked script directory not found: ${inDir}`);
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const files = fs.readdirSync(inDir).filter((f) => f.endsWith('.s'));

  let totalCmds = 0;
  for (const file of files) {
    const sceneId = path.basename(file, '.s');
    const buf = fs.readFileSync(path.join(inDir, file));
    const scene = parseScriptBinary(buf, sceneId, args.encoding);
    totalCmds += scene.commands.length;
    fs.writeFileSync(path.join(outDir, `${sceneId}.json`), JSON.stringify(scene, null, 2), 'utf-8');
  }

  console.log(`[convert] Parsed ${files.length} .s scripts (${totalCmds} commands) -> ${outDir}`);
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('parse-script.mjs')) {
  main();
}
