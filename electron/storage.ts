import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';

export type StorageKind = 'script' | 'audio' | 'effect' | 'voice';
export interface WorkspacePaths {
  root: string;
  scripts: string;
  media: string;
  effects: string;
  voices: string;
  cache: string;
  exports: string;
}

export function getWorkspacePaths(): WorkspacePaths {
  const root = path.join(app.getPath('userData'), 'workspace');
  return {
    root,
    scripts: path.join(root, 'scripts'),
    media: path.join(root, 'media'),
    effects: path.join(root, 'effects'),
    voices: path.join(root, 'voices'),
    cache: path.join(root, 'cache'),
    exports: path.join(root, 'exports'),
  };
}

export async function ensureWorkspaceDirectories(): Promise<WorkspacePaths> {
  const paths = getWorkspacePaths();
  await Promise.all(Object.values(paths).map((directory) => fs.mkdir(directory, { recursive: true })));
  return paths;
}

function destinationFor(kind: StorageKind, paths: WorkspacePaths): string {
  if (kind === 'script') return paths.scripts;
  if (kind === 'effect') return paths.effects;
  if (kind === 'voice') return paths.voices;
  return paths.media;
}

function resolveWithinBase(base: string, name: string): string {
  const safe = path.basename(name);
  if (!safe || safe === '.' || safe === '..') throw new Error('Invalid filename');
  const resolvedBase = path.resolve(base);
  const resolved = path.resolve(resolvedBase, safe);
  if (resolved !== resolvedBase && !resolved.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error('Path escapes workspace');
  }
  return resolved;
}

export async function archiveImportedFile(kind: StorageKind, sourcePath: string): Promise<string> {
  const paths = await ensureWorkspaceDirectories();
  const directory = destinationFor(kind, paths);
  const destination = await availablePath(directory, path.basename(sourcePath));
  await fs.copyFile(sourcePath, destination);
  return destination;
}

export function relativeWorkspacePath(filePath: string): string {
  const root = path.resolve(getWorkspacePaths().root);
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error('File is outside the workspace');
  return path.relative(root, resolved).split(path.sep).join('/');
}

function safeName(name: string, fallback: string): string {
  const value = path.basename(name.trim()).replace(/[\0]/g, '');
  return value && value !== '.' && value !== '..' ? value : fallback;
}

async function availablePath(directory: string, name: string, currentPath?: string): Promise<string> {
  const safe = path.basename(name);
  const ext = path.extname(safe);
  const stem = safe.slice(0, safe.length - ext.length);
  let index = 0;
  while (true) {
    const candidateName = index ? `${stem}-${index}${ext}` : safe;
    const candidate = resolveWithinBase(directory, candidateName);
    if (currentPath && path.resolve(candidate) === path.resolve(currentPath)) return candidate;
    if (!await fs.stat(candidate).then(() => true).catch(() => false)) return candidate;
    index += 1;
  }
}

export async function saveScriptFile(input: { path?: string; name: string; content: string }): Promise<{ path: string; name: string; size: number }> {
  const paths = await ensureWorkspaceDirectories();
  const current = input.path ? path.resolve(input.path) : undefined;
  if (current && relativeWorkspacePath(current).split('/')[0] !== 'scripts') throw new Error('Script file is outside the scripts directory');
  const name = safeName(input.name, 'untitled.md');
  const destination = await availablePath(paths.scripts, name, current);
  const temporary = `${destination}.${Date.now()}.tmp`;
  await fs.writeFile(temporary, input.content, 'utf8');
  await fs.rename(temporary, destination).catch(async (error) => { await fs.rm(temporary, { force: true }); throw error; });
  if (current && current !== destination) await fs.rm(current, { force: true });
  return { path: destination, name: path.basename(destination), size: (await fs.stat(destination)).size };
}

export async function deleteWorkspaceFile(filePath: string): Promise<void> {
  relativeWorkspacePath(filePath);
  await fs.rm(filePath, { force: true });
}

export async function moveWorkspaceFile(input: { path: string; to: 'media' | 'effects'; name?: string }): Promise<{ path: string }> {
  const paths = await ensureWorkspaceDirectories();
  relativeWorkspacePath(input.path);
  const destination = await availablePath(paths[input.to], safeName(input.name ?? path.basename(input.path), 'audio'), input.path);
  if (path.resolve(destination) !== path.resolve(input.path)) await fs.rename(input.path, destination);
  return { path: destination };
}

export async function saveVoiceRecording(input: { name: string; data: ArrayBuffer }): Promise<{ path: string; name: string; size: number }> {
  const paths = await ensureWorkspaceDirectories();
  const bytes = Buffer.from(new Uint8Array(input.data));
  if (!bytes.byteLength || bytes.byteLength > 100 * 1024 * 1024) throw new Error('Invalid recording size');
  const destination = await availablePath(paths.voices, safeName(input.name, 'voice-recording.webm'));
  await fs.writeFile(destination, bytes);
  return { path: destination, name: path.basename(destination), size: bytes.byteLength };
}
