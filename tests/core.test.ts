import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import { once } from 'node:events';
import { addReference, deleteReference, generateSpeech, listVoices, normalizeTtsPayload, renameReference, testConnection } from '../electron/fish';
import { parseFfmpegDurationMs } from '../electron/ffmpeg';
import { assertMediaPath, assertWorkspacePayload, buildFfmpegArgs, createTtsCacheKey, normalizeBaseUrl, safeJoinUrl } from '../electron/validation';
import { createSeedWorkspace } from '../src/data/seed';
import { hasAudioSignature as hasBrowserAudioSignature } from '../src/lib/audio-signature';

test('API URLs are normalized and reject non-HTTP protocols', () => {
  assert.equal(normalizeBaseUrl(' http://127.0.0.1:8080/api/ '), 'http://127.0.0.1:8080/api');
  assert.equal(safeJoinUrl('https://fish.example/v1/', '/tts'), 'https://fish.example/v1/tts');
  assert.throws(() => normalizeBaseUrl('file:///etc/passwd'), /HTTP or HTTPS/);
});

test('media paths cannot escape the allowed root', () => {
  const root = path.resolve('/tmp/fish-workshop');
  assert.equal(assertMediaPath(root, path.join(root, 'audio.wav')), path.join(root, 'audio.wav'));
  assert.throws(() => assertMediaPath(root, '/tmp/outside.wav'), /outside/);
});

test('FFmpeg arguments cover trim, denoise, loudness, fades and encoding', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/in.wav', outputPath: '/tmp/out.mp3', format: 'mp3', sampleRate: 48000, bitrate: 192,
    trim: { enabled: true, startMs: 500, endMs: 5500 },
    denoise: { enabled: true, strength: 12 },
    normalize: { enabled: true, targetLufs: -16 },
    fade: { enabled: true, inMs: 80, outMs: 120 },
  });
  assert.deepEqual(args.slice(0, 5), ['-y', '-ss', '0.500', '-to', '5.500']);
  assert.match(args[args.indexOf('-af') + 1], /afftdn=nr=12/);
  assert.match(args[args.indexOf('-af') + 1], /loudnorm=I=-16/);
  assert.match(args[args.indexOf('-af') + 1], /afade=t=out/);
  assert.deepEqual(args.slice(-5), ['-ar', '48000', '-b:a', '192k', '/tmp/out.mp3']);
});

test('FFmpeg mixing uses a bounded gain and first-input duration', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/voice.wav', outputPath: '/tmp/mix.wav', format: 'wav', sampleRate: 44100, bitrate: 192,
    mixInputs: ['/tmp/music.wav'], mixGain: 2,
  });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /volume=1/);
  assert.match(graph, /amix=inputs=2:duration=first/);
});

test('FFmpeg timeline export respects offsets, trims, gains and full duration', () => {
  const args = buildFfmpegArgs({
    outputPath: '/tmp/timeline.wav', format: 'wav', sampleRate: 48000, bitrate: 192, durationMs: 12000,
    timelineInputs: [
      { path: '/tmp/voice.wav', startMs: 1500, sourceOffsetMs: 500, durationMs: 3200, gain: 1 },
      { path: '/tmp/music.wav', startMs: 0, durationMs: 12000, gain: 0.25 },
    ],
    normalize: { enabled: true, targetLufs: -16 }, fade: { enabled: true, inMs: 100, outMs: 200 },
  });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /atrim=start=0.5:duration=3.2/);
  assert.match(graph, /adelay=1500:all=1,volume=1/);
  assert.match(graph, /volume=0.25/);
  assert.match(graph, /amix=inputs=2:duration=longest/);
  assert.match(graph, /apad=whole_dur=12.000/);
  assert.match(graph, /afade=t=out:st=11.8:d=0.200/);
  assert.deepEqual(args.slice(-5), ['-ar', '48000', '-t', '12.000', '/tmp/timeline.wav']);
});

test('FFmpeg duration parser extracts audio metadata duration', () => {
  assert.equal(parseFfmpegDurationMs('Duration: 00:01:02.35, bitrate: 768 kb/s'), 62350);
  assert.equal(parseFfmpegDurationMs('no duration'), undefined);
});

test('seed workspace is internally referential and timeline ordered', () => {
  const workspace = createSeedWorkspace();
  const projectIds = new Set(workspace.projects.map((project) => project.id));
  const roleIds = new Set(workspace.roles.map((role) => role.id));
  const voiceIds = new Set(workspace.voices.map((voice) => voice.id));
  assert.ok(projectIds.has(workspace.activeProjectId));
  assert.ok(workspace.segments.some((segment) => segment.id === workspace.activeSegmentId));
  for (const segment of workspace.segments) {
    assert.ok(projectIds.has(segment.projectId));
    assert.ok(roleIds.has(segment.roleId));
    assert.ok(roleIds.has(segment.trackId ?? segment.roleId));
    assert.ok(voiceIds.has(segment.voiceId));
    assert.ok(segment.durationMs > 0);
  }
  const activeIndexes = workspace.segments.filter((segment) => segment.projectId === workspace.activeProjectId).map((segment) => segment.index);
  assert.deepEqual(activeIndexes, [1, 2, 3, 4, 5]);
});

test('TTS cache keys are stable for the same voice and text and change with generation inputs', () => {
  const profile = { baseUrl: 'http://127.0.0.1:8080/', model: 'fish-speech-1.5' };
  const first = createTtsCacheKey(profile, { reference_id: 'narrator', text: '你好', temperature: 0.8, format: 'wav' });
  assert.equal(first, createTtsCacheKey(profile, { reference_id: 'narrator', text: '你好', temperature: 0.8, format: 'wav' }));
  assert.notEqual(first, createTtsCacheKey(profile, { reference_id: 'guest', text: '你好', temperature: 0.8, format: 'wav' }));
  assert.notEqual(first, createTtsCacheKey(profile, { reference_id: 'narrator', text: '你好！', temperature: 0.8, format: 'wav' }));
  assert.notEqual(first, createTtsCacheKey(profile, { reference_id: 'narrator', text: '你好', temperature: 0.8, format: 'wav', normalize: false }));
  assert.notEqual(first, createTtsCacheKey({ ...profile, ttsPath: '/v2/tts' }, { reference_id: 'narrator', text: '你好', temperature: 0.8, format: 'wav' }));
});

test('Fish API adapter performs health, voice CRUD and synthesis over real HTTP requests', async (t) => {
  const received: Array<{ method: string; url: string; body: string; contentType: string; accept: string }> = [];
  const server = http.createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    received.push({ method: request.method ?? '', url: request.url ?? '', body: body.toString('utf8'), contentType: String(request.headers['content-type'] ?? ''), accept: String(request.headers.accept ?? '') });
    if (request.url === '/health') { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ version: 'test-1.0' })); return; }
    if (request.url === '/voices') { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ reference_ids: ['voice-a', ' voice-a ', 'voice-b'] })); return; }
    if (request.url === '/tts') { response.setHeader('content-type', 'audio/wav'); response.end(Buffer.from('RIFF-test-audio')); return; }
    if (request.url === '/bad-audio') { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ error: 'not audio' })); return; }
    response.statusCode = 204;
    response.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const profile = {
    baseUrl: `http://127.0.0.1:${address.port}`, apiKey: 'secret', model: 'fish-test', timeoutMs: 2000,
    healthPath: '/health', voicesPath: '/voices', ttsPath: '/tts', addVoicePath: '/voices/add',
    deleteVoicePath: '/voices/delete', updateVoicePath: '/voices/update',
  };
  const audioPath = path.join(os.tmpdir(), `fish-reference-${Date.now()}.wav`);
  await fs.writeFile(audioPath, Buffer.from('reference-audio'));
  t.after(() => fs.rm(audioPath, { force: true }));

  assert.equal((await testConnection(profile)).version, 'test-1.0');
  assert.deepEqual(await listVoices(profile), ['voice-a', 'voice-b']);
  assert.equal((await generateSpeech(profile, { text: 'hello', reference_id: 'voice-a', format: 'wav', temperature: 0.7, speed: 1.5 })).bytes.toString(), 'RIFF-test-audio');
  await assert.rejects(generateSpeech({ ...profile, ttsPath: '/bad-audio' }, { text: 'hello', format: 'wav' }), /returned application\/json/);
  await addReference(profile, { id: 'voice-new', text: 'reference text', audioPath });
  await renameReference(profile, 'voice-new', 'voice-renamed');
  await deleteReference(profile, 'voice-renamed');

  const synthesis = received.find((item) => item.url === '/tts');
  assert.equal(JSON.parse(synthesis?.body ?? '{}').model, undefined);
  assert.equal(JSON.parse(synthesis?.body ?? '{}').speed, undefined);
  assert.equal(JSON.parse(synthesis?.body ?? '{}').temperature, 0.7);
  assert.equal(JSON.parse(synthesis?.body ?? '{}').use_memory_cache, 'on');
  assert.equal(received.find((item) => item.url === '/voices')?.accept, 'application/json');
  const upload = received.find((item) => item.url === '/voices/add');
  assert.match(upload?.contentType ?? '', /^multipart\/form-data; boundary=/);
  assert.match(upload?.body ?? '', /voice-new/);
  assert.deepEqual(JSON.parse(received.find((item) => item.url === '/voices/update')?.body ?? '{}'), { old_reference_id: 'voice-new', new_reference_id: 'voice-renamed' });
  assert.deepEqual(JSON.parse(received.find((item) => item.url === '/voices/delete')?.body ?? '{}'), { reference_id: 'voice-renamed' });
});

test('Fish TTS payload validation rejects empty text and unsafe formats', () => {
  assert.throws(() => normalizeTtsPayload({ text: '', format: 'wav' }), /text is required/);
  assert.throws(() => normalizeTtsPayload({ text: 'hello', format: '../json' }), /Unsupported/);
  assert.deepEqual(normalizeTtsPayload({ text: ' hello ', format: 'wav', speed: 2 }), { text: 'hello', format: 'wav', use_memory_cache: 'on' });
});

test('browser audio signature helper rejects text and accepts common audio containers', () => {
  assert.equal(hasBrowserAudioSignature(Buffer.from('RIFF-test'), 'wav'), true);
  assert.equal(hasBrowserAudioSignature(Buffer.from('OggS-test'), 'opus'), true);
  assert.equal(hasBrowserAudioSignature(Buffer.from('ID3-test'), 'mp3'), true);
  assert.equal(hasBrowserAudioSignature(new Uint8Array([0xff, 0xfb, 0, 0]), 'mp3'), true);
  assert.equal(hasBrowserAudioSignature(Buffer.from('{"error":true}'), 'wav'), false);
  assert.equal(hasBrowserAudioSignature(Buffer.from('text'), 'opus'), false);
});

test('workspace persistence rejects malformed snapshots', () => {
  assert.throws(() => assertWorkspacePayload(null), /must be an object/);
  assert.throws(() => assertWorkspacePayload({ schemaVersion: 2 }), /projects must be an array/);
  assert.doesNotThrow(() => assertWorkspacePayload(createSeedWorkspace()));
});
