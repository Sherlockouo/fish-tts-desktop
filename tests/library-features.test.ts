import assert from 'node:assert/strict';
import test from 'node:test';
import { assetStorageTarget, generationFieldsChanged, projectAssets, remapDeletedRole, roleDeletionFallback, scriptLines, withoutSegmentJobs } from '../src/features/library-utils';
import { mergeServerVoices, remapDeletedVoice } from '../src/features/voices/voice-state';
import type { Job, MediaAsset, Role, Segment, Voice } from '../src/types';

test('library helpers preserve script, role and asset CRUD invariants', () => {
  assert.deepEqual(scriptLines('\n 第一行 \r\n\r\n第二行\n'), ['第一行', '第二行']);

  const roles = [
    { id: 'old', projectId: 'p1', voiceId: 'v1' },
    { id: 'fallback', projectId: 'p1', voiceId: 'v2' },
    { id: 'other', projectId: 'p2', voiceId: 'v3' },
  ] as Role[];
  const fallback = roleDeletionFallback(roles, 'p1', 'old');
  assert.equal(fallback?.id, 'fallback');
  const segments = [{ roleId: 'old', trackId: 'old', voiceId: 'v1' }, { roleId: 'other', trackId: 'old', voiceId: 'v3' }] as Segment[];
  remapDeletedRole(segments, 'old', fallback!);
  assert.deepEqual(segments.map(({ roleId, trackId, voiceId }) => [roleId, trackId, voiceId]), [['fallback', 'fallback', 'v1'], ['other', 'fallback', 'v3']]);
  assert.equal(generationFieldsChanged({ roleId: 'fallback' } as Segment), false);
  assert.equal(generationFieldsChanged({ voiceId: 'v2' } as Segment), true);

  const media = [{ projectId: 'p1', kind: 'music' }, { projectId: 'p1', kind: 'music', sourceAssetId: 'source' }, { projectId: 'p1', kind: 'effect' }, { projectId: 'p2', kind: 'effect' }] as MediaAsset[];
  assert.deepEqual(projectAssets(media, 'p1', false), [media[0]]);
  assert.deepEqual(projectAssets(media, 'p1', true), [media[2]]);
  assert.equal(assetStorageTarget('effect'), 'effects');
  assert.equal(assetStorageTarget('music'), 'media');
  assert.equal(assetStorageTarget('reference'), 'media');

  const jobs = [{ segmentId: 'old' }, { segmentId: 'keep' }] as Job[];
  assert.deepEqual(withoutSegmentJobs(jobs, new Set(['old'])), [jobs[1]]);
});

test('voice synchronization and deletion preserve every reference', () => {
  const existing = [
    { id: 'used', providerId: 'gone', tags: ['服务端'] },
    { id: 'local', providerId: 'local-ref', tags: ['自定义'] },
  ] as Voice[];
  const merged = mergeServerVoices(existing, [], () => 'unused');
  assert.deepEqual(merged.map((voice) => voice.id), ['used', 'local']);
  assert.deepEqual(merged[0].tags, ['本地']);

  const withServer = mergeServerVoices(merged, ['fresh'], () => 'fresh-id');
  assert.equal(withServer.find((voice) => voice.providerId === 'fresh')?.id, 'fresh-id');
  const roles = [{ voiceId: 'used' }] as Role[];
  const segments = [{ voiceId: 'used' }] as Segment[];
  remapDeletedVoice(roles, segments, 'used', 'local');
  assert.equal(roles[0].voiceId, 'local');
  assert.equal(segments[0].voiceId, 'local');
});
