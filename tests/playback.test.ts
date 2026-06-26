import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlaybackClips, playbackSourceTimeSeconds } from '../src/features/playback/useTimelinePlayback';
import { createSeedWorkspace } from '../src/data/seed';

test('playback model respects source offsets, gain, mute and solo', () => {
  const snapshot = createSeedWorkspace();
  snapshot.segments[0].audioUrl = 'voice.wav'; snapshot.segments[0].sourceOffsetMs = 400;
  snapshot.segments[3].audioUrl = 'other.wav';
  snapshot.roles[0].solo = true;
  snapshot.media[1].audioUrl = 'music.wav'; snapshot.media[1].gain = 0.25;
  snapshot.media[3].audioUrl = 'effect.wav'; snapshot.media[3].muted = true;
  const clips = buildPlaybackClips({ segments: snapshot.segments, roles: snapshot.roles, media: snapshot.media, durationMs: 60_000 });
  assert.deepEqual(clips.map((clip) => clip.id), ['seg-001', 'media-music-clip']);
  assert.equal(clips[0].sourceOffsetMs, 400);
  assert.equal(clips[1].gain, 0.25);
});

test('playback source time waits for future clips before applying trim offset', () => {
  const clip = { startMs: 5000, sourceOffsetMs: 1000 };
  assert.equal(playbackSourceTimeSeconds(clip, 1000), 1);
  assert.equal(playbackSourceTimeSeconds(clip, 5500), 1.5);
});
