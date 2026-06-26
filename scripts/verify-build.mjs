import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const requiredFiles = [
  'dist/index.html', 'dist-electron/main.js', 'dist-electron/preload.js',
  'dist/assets/avatar-male.png', 'dist/assets/avatar-female.png', 'dist/assets/pastel-texture.png',
  'design/selected-concept.png', 'design/implementation-spec.md',
];
for (const file of requiredFiles) assert.ok(fs.existsSync(path.join(root, file)), `missing build artifact: ${file}`);

const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
assert.equal(packageJson.name, 'fish-tts-workshop');
assert.ok(packageJson.dependencies['ffmpeg-static'], 'FFmpeg dependency missing');
assert.ok(packageJson.dependencies['electron-updater'], 'auto-update dependency missing');

const main = fs.readFileSync(path.join(root, 'electron/ipc.ts'), 'utf8');
const ipcChannels = ['workspace:load', 'workspace:save', 'workspace:paths', 'fish:test', 'fish:generate', 'fish:add-reference', 'fish:delete-reference', 'fish:rename-reference', 'cache:stats', 'cache:clear', 'ffmpeg:process', 'updates:check'];
for (const channel of ipcChannels) {
  assert.ok(main.includes(channel), `missing IPC contract: ${channel}`);
}

const rendererFiles = fs.readdirSync(path.join(root, 'src'), { recursive: true })
  .filter((file) => typeof file === 'string' && /\.(ts|tsx)$/.test(file))
  .map((file) => fs.readFileSync(path.join(root, 'src', file), 'utf8'))
  .join('\n');
for (const removedDependency of ['@heroui/react', 'mobx-react-lite', "from 'mobx'"]) {
  assert.ok(!rendererFiles.includes(removedDependency), `legacy dependency still imported: ${removedDependency}`);
}
for (const proof of ['data-testid="workbench"', 'data-testid="segment-text"', 'data-testid="test-api"', 'data-testid="check-update"']) {
  assert.ok(rendererFiles.includes(proof), `missing browser verification hook: ${proof}`);
}

console.log(`verified ${requiredFiles.length} artifacts, ${ipcChannels.length} desktop IPC contracts, and browser QA hooks`);
