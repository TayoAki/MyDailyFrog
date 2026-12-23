import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** Bundles the server into dist/. Only resvg stays outside, because it is a native module. */
const here = import.meta.dirname;
const require = createRequire(import.meta.url);
const out = path.join(here, 'dist');
const from = (pkg, file) => path.join(path.dirname(require.resolve(`${pkg}/package.json`)), file);

fs.rmSync(out, { recursive: true, force: true });
await build({
  entryPoints: ['index', 'token', 'seed'].map((f) => path.join(here, 'src', `${f}.ts`)),
  outdir: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external: ['@resvg/resvg-js', 'bufferutil', 'utf-8-validate'],
  // A few dependencies are CommonJS and call require().
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});

const fonts = path.join(out, 'fonts');
fs.mkdirSync(fonts);
for (const [pkg, file] of [
  ['@expo-google-fonts/caveat', '400Regular/Caveat_400Regular.ttf'],
  ['@expo-google-fonts/caveat', '700Bold/Caveat_700Bold.ttf'],
  ['@expo-google-fonts/dm-sans', '400Regular/DMSans_400Regular.ttf'],
  ['@expo-google-fonts/dm-sans', '700Bold/DMSans_700Bold.ttf'],
  ['@expo-google-fonts/fraunces', '700Bold/Fraunces_700Bold.ttf'],
  ['dejavu-fonts-ttf', 'ttf/DejaVuSans.ttf'],
  ['dejavu-fonts-ttf', 'ttf/DejaVuSans-Bold.ttf'],
]) {
  fs.copyFileSync(from(pkg, file), path.join(fonts, path.basename(file)));
}
fs.cpSync(from('@discordapp/twemoji', 'dist/svg'), path.join(fonts, 'emoji'), { recursive: true });
// HarfBuzz looks for this file next to the code that uses it.
fs.copyFileSync(path.join(path.dirname(fileURLToPath(import.meta.resolve('harfbuzzjs'))), 'harfbuzz.wasm'), path.join(out, 'harfbuzz.wasm'));
console.log(`Server built in ${path.relative(process.cwd(), out)}`);
