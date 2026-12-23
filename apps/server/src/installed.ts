import fs, { type FileHandle } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Weight } from '@frog/core';
import { INVISIBLE } from './fonts';

export interface FontAt {
  file: string;
  /** Its place in a file with several fonts. */
  index: number;
}

export interface Installed extends FontAt {
  family: string;
  weight: number;
  /** First and last code point of every stretch of letters the font has, one after the other. */
  letters: Uint32Array;
}

const FOLDERS: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ['/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library/Fonts')],
  win32: ['C:\\Windows\\Fonts'],
};
const LINUX = ['/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.local/share/fonts')];

/** Fonts for Chinese have 20 MB and more. To know what a file has, a few kilobytes are enough. */
async function read(file: FileHandle, at: number, length: number): Promise<Buffer> {
  const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, at);
  return buffer.subarray(0, bytesRead);
}

/** Where the fonts of a file start. Most files have one, collections have several. */
async function startsOf(file: FileHandle): Promise<number[]> {
  const head = await read(file, 0, 12);
  if (head.toString('latin1', 0, 4) !== 'ttcf') return [0];
  const starts = await read(file, 12, head.readUInt32BE(8) * 4);
  return Array.from({ length: starts.length / 4 }, (_, i) => starts.readUInt32BE(i * 4));
}

async function tablesOf(file: FileHandle, start: number): Promise<(tag: string) => Promise<Buffer>> {
  const directory = await read(file, start + 12, (await read(file, start, 6)).readUInt16BE(4) * 16);
  return async (tag) => {
    for (let at = 0; at < directory.length; at += 16) {
      if (directory.toString('latin1', at, at + 4) === tag) return read(file, directory.readUInt32BE(at + 8), directory.readUInt32BE(at + 12));
    }
    throw new Error(`No ${tag} table`);
  };
}

function lettersIn(cmap: Buffer): Uint32Array {
  // Format 12 knows all characters, format 4 the first 65,536.
  let map = -1;
  let format = 0;
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const kind = cmap.readUInt32BE(4 + i * 8);
    const at = cmap.readUInt32BE(8 + i * 8);
    const f = cmap.readUInt16BE(at);
    const unicode = kind >> 16 === 0 || kind === 0x30001 || kind === 0x3000a;
    if (unicode && (f === 4 || f === 12) && f > format) [map, format] = [at, f];
  }
  const out: number[] = [];
  const add = (from: number, to: number) => {
    if (out.at(-1) === from - 1) out[out.length - 1] = to;
    else out.push(from, to);
  };
  if (format === 12) {
    for (let i = 0; i < cmap.readUInt32BE(map + 12); i++) add(cmap.readUInt32BE(map + 16 + i * 12), cmap.readUInt32BE(map + 20 + i * 12));
  } else if (format === 4) {
    const size = cmap.readUInt16BE(map + 6);
    for (let at = map + 14; at < map + 14 + size; at += 2) {
      const [end, start, delta] = [cmap.readUInt16BE(at), cmap.readUInt16BE(at + 2 + size), cmap.readUInt16BE(at + 2 + size * 2)];
      const glyphs = at + 2 + size * 3;
      const offset = cmap.readUInt16BE(glyphs);
      for (let c = start; c <= end && c < 0xffff; c++) {
        if (offset ? cmap.readUInt16BE(glyphs + offset + (c - start) * 2) : (c + delta) & 0xffff) add(c, c);
      }
    }
  }
  return Uint32Array.from(out);
}

const utf16 = new TextDecoder('utf-16be');

function familyIn(names: Buffer): string {
  const strings = names.readUInt16BE(4);
  const found: Record<number, string> = {};
  for (let at = 6; at < 6 + names.readUInt16BE(2) * 12; at += 12) {
    // Names for Windows in American English, which practically all fonts have.
    if (names.readUInt16BE(at) !== 3 || names.readUInt16BE(at + 4) !== 0x409) continue;
    const from = strings + names.readUInt16BE(at + 10);
    found[names.readUInt16BE(at + 6)] = utf16.decode(names.subarray(from, from + names.readUInt16BE(at + 8)));
  }
  // 16 is the family without its weight, where it differs from 1.
  return found[16] ?? found[1] ?? '';
}

export async function fontsIn(folders: string[]): Promise<Installed[]> {
  const out: Installed[] = [];
  for (const folder of folders) {
    const entries = await fs.readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !/\.(ttf|otf|ttc|otc)$/i.test(entry.name) || /emoji/i.test(entry.name)) continue;
      const file = path.join(entry.parentPath, entry.name);
      const handle = await fs.open(file).catch(() => null);
      try {
        for (const [index, start] of handle ? (await startsOf(handle)).entries() : []) {
          const table = await tablesOf(handle!, start);
          const about = await table('OS/2');
          // Slanted letters are never what we look for.
          if (about.readUInt16BE(62) & 0x201) continue;
          out.push({ file, index, family: familyIn(await table('name')), weight: about.readUInt16BE(4), letters: lettersIn(await table('cmap')) });
        }
      } catch {
        // Not every file with such a name is a font we can read.
      } finally {
        await handle?.close();
      }
    }
  }
  return out;
}

function has(letters: Uint32Array, c: number): boolean {
  let low = 0;
  let high = letters.length / 2 - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (c < letters[mid * 2]!) high = mid - 1;
    else if (c > letters[mid * 2 + 1]!) low = mid + 1;
    else return true;
  }
  return false;
}

/** The font that suits these words best, or null when none has all of their letters. */
export function bestFont(fonts: Installed[], text: string, weight: Weight): Installed | null {
  const codes = [...text].filter((ch) => !INVISIBLE.test(ch)).map((ch) => ch.codePointAt(0)!);
  // Chinese, Japanese and Korean share many characters, but write some of them differently.
  const region = /[\u3040-\u30ff]/.test(text) ? 'JP' : /[\u1100-\u11ff\uac00-\ud7a3]/.test(text) ? 'KR' : 'SC';
  const distance = ({ family, weight: w }: Installed) =>
    (/mono/i.test(family) ? 4000 : 0) +
    (/sans|gothic|hei/i.test(family) ? 0 : 2000) +
    (/ (JP|KR|SC|TC|HK)$/.test(family) && !family.endsWith(region) ? 1000 : 0) +
    Math.abs(w - weight);
  return fonts
    .filter((f) => codes.every((c) => has(f.letters, c)))
    .reduce<Installed | null>((best, f) => (!best || distance(f) < distance(best) ? f : best), null);
}

let installed: Promise<Installed[]> | null = null;

/** The best font on this computer. It is only searched when somebody needs one. */
export async function installedFont(text: string, weight: Weight): Promise<FontAt | null> {
  return bestFont(await (installed ??= fontsIn(FOLDERS[process.platform] ?? LINUX)), text, weight);
}
