import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { buildFfmpegArgs, type ProcessingRequest } from './validation';

export function parseFfmpegDurationMs(output: string): number | undefined {
  const match = output.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return undefined;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : undefined;
}

export function probeAudioDurationMs(filePath: string): Promise<number | undefined> {
  if (!ffmpegPath) return Promise.resolve(undefined);
  const binaryPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');
  return new Promise((resolve) => {
    const child = spawn(binaryPath, ['-hide_banner', '-i', filePath], { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on('error', () => resolve(undefined));
    child.on('close', () => resolve(parseFfmpegDurationMs(stderr)));
  });
}

export function runFfmpeg(request: ProcessingRequest, onProgress: (value: number) => void): Promise<string> {
  if (!ffmpegPath) throw new Error('Bundled FFmpeg is unavailable');
  const binaryPath = ffmpegPath;
  const args = buildFfmpegArgs(request);
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath.replace('app.asar', 'app.asar.unpacked'), args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
      const match = stderr.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)?.at(-1)?.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      const durationMs = request.durationMs ?? (request.trim?.endMs != null ? request.trim.endMs - request.trim.startMs : undefined);
      if (match && durationMs) {
        const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
        onProgress(Math.min(0.99, seconds / (durationMs / 1000)));
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        onProgress(1);
        resolve(request.outputPath);
      } else {
        reject(new Error(stderr.trim().split('\n').at(-1) || `FFmpeg exited with ${code}`));
      }
    });
  });
}
