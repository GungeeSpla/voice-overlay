// 配布用の exe を dist/ に作る (Node.js の Single Executable Application)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { inject } from 'postject';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

const root = path.join(import.meta.dirname, '..');
const work = path.join(root, 'build');
const dist = path.join(root, 'dist');
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/main.js')],
  outfile: path.join(work, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs', // Node.js 24 の exe 化は CommonJS だけに対応
  logOverride: { 'empty-import-meta': 'silent' }, // import.meta は開発時にしか使わない
});

const config = path.join(work, 'sea.json');
const blob = path.join(work, 'sea.blob');
fs.writeFileSync(config, JSON.stringify({
  main: path.join(work, 'main.cjs'),
  output: blob,
  disableExperimentalSEAWarning: true,
  assets: Object.fromEntries(
    fs.readdirSync(path.join(root, 'public')).map((name) => [name, path.join(root, 'public', name)]),
  ),
}));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });

const exe = path.join(dist, 'voice-overlay.exe');
const binary = fs.readFileSync(process.execPath);
// 黒いコンソール画面が出ないように、Windows の GUI アプリとして扱わせる (PE ヘッダーの Subsystem: 3 -> 2)
const subsystem = binary.readUInt32LE(0x3c) + 24 + 68;
if (binary.readUInt16LE(subsystem) !== 3) throw new Error('node.exe の形式が想定と違います');
binary.writeUInt16LE(2, subsystem);
fs.writeFileSync(exe, binary);
await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(blob), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
});

// アイコンを差し替える。埋め込みより先に行うと、resedit が .rsrc の後ろの .reloc を壊す
const app = NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const resources = NtExecutableResource.from(app);
const { icons } = Data.IconFile.from(fs.readFileSync(path.join(root, 'tools/icon.ico')));
for (const { id, lang } of Resource.IconGroupEntry.fromEntries(resources.entries)) {
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, id, lang, icons.map((icon) => icon.data));
}
resources.outputResource(app);
fs.writeFileSync(exe, Buffer.from(app.generate()));

// exe に Node.js を含めて配るので、そのライセンスも一緒に配る
const license = await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`);
if (!license.ok) throw new Error(`Node.js のライセンスを取得できません: ${license.status}`);
fs.writeFileSync(path.join(dist, 'NODE_LICENSE.txt'), await license.text());

console.log(`${exe} (${(fs.statSync(exe).size / 1024 / 1024).toFixed(0)} MB)`);
