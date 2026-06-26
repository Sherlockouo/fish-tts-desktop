import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_CLIP_MS,
  hitTest,
  clipsInRect,
  layoutClip,
  moveStart,
  snapTime,
  timeToX,
  trimEnd,
  trimStart,
  xToTime,
  normalizeRect,
} from '../src/features/timeline/geometry';
import { beginTimelineGesture, cancelTimelineGesture, reduceTimelineGesture } from '../src/features/timeline/gesture';
import { applyTrackPlacement, resolveTrackPlacement, segmentTrackId, trackTailMs } from '../src/features/timeline/engine';
import {
  appendProjectSegmentsFromLines,
  cloneSelectionsAtPlayhead,
  deleteTimelineSelections,
  duplicateSegmentAfter,
  findSegmentOverlaps,
  insertSilenceAfter,
  isSelectionLocked,
  mergeSegmentWithNext,
  moveSelections,
  moveTrack,
  moveTrackTo,
  packSegmentsByIndex,
  placeMediaOnTimeline,
  replaceProjectSegmentsFromLines,
  rippleDelete,
  rippleInsertSegment,
  setSegmentDurationAndPushFollowers,
  splitSegmentAt,
  splitSegmentText,
  syncTimelineSelectionWithActiveSegment,
} from '../src/features/timeline/operations';
import { createSeedWorkspace } from '../src/data/seed';
import { extractPeaks } from '../src/features/timeline/waveform';

test('timeline coordinates round-trip and hit-test clip handles', () => {
  assert.equal(timeToX(2500, 10000, 1000), 250);
  assert.equal(xToTime(250, 10000, 1000), 2500);
  const clip = layoutClip({ id: 'a', kind: 'segment', trackId: 'role', startMs: 2000, durationMs: 3000 }, 1, 10000, 1000);
  assert.equal(hitTest([clip], clip.x + 2, clip.y + 10)?.part, 'start');
  assert.equal(hitTest([clip], clip.x + clip.width - 2, clip.y + 10)?.part, 'end');
  assert.equal(hitTest([clip], clip.x + 50, clip.y + 10)?.part, 'body');
  const media = layoutClip({ id: 'm', kind: 'media', trackId: 'media', startMs: 0, durationMs: 1000 }, 2, 10000, 1000);
  assert.equal(hitTest([media], media.x + media.width - 2, media.y + 10)?.part, 'end');
  assert.equal(hitTest([clip], 0, 0), null);
  assert.deepEqual(normalizeRect({ x: 10, y: 30 }, { x: 2, y: 5 }), { x: 2, y: 5, width: 8, height: 25 });
  assert.deepEqual(clipsInRect([clip, media], { x: 0, y: clip.y - 1, width: 400, height: 50 }).map((item) => item.id), ['a']);
});

test('timeline edits snap and retain valid clip bounds', () => {
  assert.equal(snapTime(997, [1000], .1), 1000);
  assert.equal(moveStart(100, 500, -1000, [], .1), 0);
  assert.equal(moveStart(900, 500, 92, [1000], .1), 1000);
  assert.deepEqual(trimStart(1000, 1000, 900), { startMs: 1500, durationMs: MIN_CLIP_MS });
  assert.deepEqual(trimStart(100, 1000, -500), { startMs: 0, durationMs: 1100 });
  assert.equal(trimEnd(1000, -900), MIN_CLIP_MS);
});

test('timeline engine appends, snaps and ripples within one track', () => {
  const workspace = createSeedWorkspace();
  const [first, second, third] = workspace.segments.filter((segment) => segment.roleId === 'role-me');
  first.startMs = 0; first.durationMs = 1000;
  second.startMs = 1200; second.durationMs = 1000;
  third.startMs = 5000; third.durationMs = 1000;

  assert.equal(trackTailMs(workspace, 'role-me'), 6200);
  assert.deepEqual(resolveTrackPlacement(workspace, { trackId: 'role-me', durationMs: 500, desiredStartMs: 500, mode: 'snap-forward' }).startMs, 2400);

  const inserted = { ...first, id: 'seg-engine', index: 99, startMs: 500, durationMs: 800, status: 'draft' as const };
  workspace.segments.push(inserted);
  const result = applyTrackPlacement(workspace, { kind: 'segment', id: inserted.id }, { trackId: 'role-me', desiredStartMs: 500, mode: 'ripple' });
  assert.equal(result.accepted, true);
  assert.equal(inserted.startMs, 1200, 'ripple drop inside a clip inserts after that clip instead of overlapping it');
  assert.ok(second.startMs >= inserted.startMs + inserted.durationMs);
  assert.equal(third.startMs, 5000, 'non-overlapping same-track clip should not be packed backward');
});

test('timeline placement changes track, not semantic role or clip voice', () => {
  const workspace = createSeedWorkspace();
  const segment = workspace.segments[0];
  const originalRoleId = segment.roleId;
  const originalVoiceId = segment.voiceId;
  const otherRole = workspace.roles.find((role) => role.id !== originalRoleId)!;
  workspace.segments.filter((item) => segmentTrackId(item) === otherRole.id).forEach((item) => { item.startMs += 200000; });
  const result = applyTrackPlacement(workspace, { kind: 'segment', id: segment.id }, { trackId: otherRole.id, desiredStartMs: segment.startMs, mode: 'snap-forward' });
  assert.equal(result.accepted, true);
  assert.equal(segment.roleId, originalRoleId);
  assert.equal(segment.voiceId, originalVoiceId);
  assert.equal(segmentTrackId(segment), otherRole.id);
});

test('timeline gesture freezes scale, changes track, records source trim and retains undo snapshot', () => {
  const before = createSeedWorkspace();
  const segment = before.segments[0];
  const otherRole = before.roles.find((role) => role.id !== segment.roleId);
  assert.ok(otherRole);
  before.segments.filter((item) => segmentTrackId(item) === otherRole.id).forEach((item) => { item.startMs += 200000; });
  const move = beginTimelineGesture(before, { id: segment.id, kind: 'segment', startMs: segment.startMs, durationMs: segment.durationMs }, 'body', 100, 60000, 1000);
  const first = reduceTimelineGesture(before, move, { x: 200, targetRoleId: otherRole.id, playheadMs: 0 });
  const second = reduceTimelineGesture({ ...first, segments: first.segments.map((item) => item.id === segment.id ? { ...item, durationMs: 120000 } : item) }, move, { x: 200, targetRoleId: otherRole.id, playheadMs: 0 });
  assert.equal(first.segments[0].startMs, second.segments[0].startMs, 'expanded content must not change gesture px↔ms scale');
  assert.equal(first.segments[0].roleId, segment.roleId);
  assert.equal(segmentTrackId(first.segments[0]), otherRole.id);
  assert.equal(first.segments[0].voiceId, segment.voiceId);
  assert.deepEqual(cancelTimelineGesture(move), before);
  assert.deepEqual(move.before, before, 'gesture keeps an immutable undo snapshot');

  const trim = beginTimelineGesture(before, { id: segment.id, kind: 'segment', startMs: segment.startMs, durationMs: segment.durationMs }, 'start', 0, 60000, 1000);
  const trimmed = reduceTimelineGesture(before, trim, { x: 10, playheadMs: 0 });
  assert.equal(trimmed.segments[0].startMs - segment.startMs, 600);
  assert.equal(trimmed.segments[0].sourceOffsetMs, 600);
  assert.equal(trimmed.segments[0].durationMs, segment.durationMs - 600);
});

test('active segment sync preserves marquee multi-selection when active is already included', () => {
  const selection = [{ kind: 'segment' as const, id: 'seg-001' }, { kind: 'segment' as const, id: 'seg-002' }];
  assert.equal(syncTimelineSelectionWithActiveSegment(selection, 'seg-001'), selection);
  assert.deepEqual(syncTimelineSelectionWithActiveSegment([{ kind: 'segment', id: 'seg-002' }], 'seg-001'), [{ kind: 'segment', id: 'seg-001' }]);
});

test('waveform peaks are calculated from decoded audio samples', () => {
  assert.deepEqual([...extractPeaks(new Float32Array([.1, -.8, .3, -.2]), 2)], [new Float32Array([.8])[0], new Float32Array([.3])[0]]);
});

test('locked segment rejects gesture edits', () => {
  const before = createSeedWorkspace();
  const segment = before.segments[0];
  segment.locked = true;
  const gesture = beginTimelineGesture(before, { id: segment.id, kind: 'segment', startMs: segment.startMs, durationMs: segment.durationMs }, 'body', 0, 60000, 1000);
  const next = reduceTimelineGesture(before, gesture, { x: 500, targetRoleId: before.roles[1].id, playheadMs: 0 });
  assert.deepEqual(next.segments.find((item) => item.id === segment.id), segment);
});

test('timeline operations split clips, ripple delete and move tracks safely', () => {
  const workspace = createSeedWorkspace();
  const segment = workspace.segments[0];
  segment.audioPath = '/tmp/voice.wav';
  segment.audioUrl = 'voice.wav';
  segment.generationKey = 'fresh';
  assert.equal(splitSegmentAt(workspace, segment.id, segment.startMs + 2000, () => 'seg-split'), true);
  const head = workspace.segments.find((item) => item.id === segment.id)!;
  const tail = workspace.segments.find((item) => item.id === 'seg-split')!;
  assert.equal(head.durationMs, 2000);
  assert.equal(tail.startMs, 2200);
  assert.equal(tail.sourceOffsetMs, 2000);
  assert.equal(tail.audioPath, '/tmp/voice.wav');

  const afterTail = workspace.segments.find((item) => item.roleId === tail.roleId && item.startMs > tail.startMs)!;
  const beforeStart = afterTail.startMs;
  assert.equal(rippleDelete(workspace, [{ kind: 'segment', id: tail.id }]), 1);
  assert.equal(workspace.segments.some((item) => item.id === tail.id), false);
  assert.equal(workspace.segments.find((item) => item.id === afterTail.id)?.startMs, beforeStart - tail.durationMs);

  assert.equal(moveTrack(workspace.roles, workspace.roles[1].id, -1), true);
  assert.equal(workspace.roles[0].id, 'role-sakura');
  workspace.roles[0].locked = true;
  assert.equal(isSelectionLocked(workspace, { kind: 'segment', id: workspace.segments.find((item) => item.roleId === workspace.roles[0].id)!.id }), true);

  const movable = workspace.segments.find((item) => item.roleId !== workspace.roles[0].id)!;
  assert.equal(moveSelections(workspace, [{ kind: 'segment', id: movable.id }], 1234), 1);
  const movedTrack = workspace.segments.filter((item) => item.roleId === movable.roleId).sort((a, b) => a.startMs - b.startMs || a.index - b.index);
  for (let index = 1; index < movedTrack.length; index += 1) assert.ok(movedTrack[index].startMs >= movedTrack[index - 1].startMs + movedTrack[index - 1].durationMs);

  const asset = workspace.media[0];
  const copyId = placeMediaOnTimeline(workspace, asset.id, 12345, () => 'media-copy');
  assert.equal(copyId, 'media-copy');
  assert.equal(workspace.media.find((item) => item.id === 'media-copy')?.path, asset.path);
  const ambience = workspace.media.find((item) => item.id === 'media-ambience')!;
  assert.equal(placeMediaOnTimeline(workspace, ambience.id, 5000, () => 'media-ambience-copy'), 'media-ambience-copy');
  assert.equal(workspace.media.find((item) => item.id === 'media-ambience-copy')?.sourceAssetId, ambience.id);
});

test('timeline normal delete respects locks and does not ripple followers', () => {
  const workspace = createSeedWorkspace();
  const [first, second] = workspace.segments.filter((item) => item.roleId === 'role-me');
  workspace.jobs.push({ id: 'delete-job', projectId: workspace.activeProjectId, segmentId: first.id, kind: 'generate', status: 'queued', progress: 0, createdAt: 'now' });
  const secondStart = second.startMs;
  assert.equal(deleteTimelineSelections(workspace, [{ kind: 'segment', id: first.id }]), 1);
  assert.equal(workspace.segments.some((item) => item.id === first.id), false);
  assert.equal(workspace.segments.find((item) => item.id === second.id)?.startMs, secondStart);
  assert.equal(workspace.jobs.some((job) => job.segmentId === first.id), false);

  second.locked = true;
  assert.equal(deleteTimelineSelections(workspace, [{ kind: 'segment', id: second.id }]), 0);
  assert.equal(workspace.segments.some((item) => item.id === second.id), true);
});

test('timeline clipboard pastes multi-selection at playhead and invalidates copied TTS', () => {
  const workspace = createSeedWorkspace();
  const first = workspace.segments[0];
  const second = workspace.segments[1];
  first.audioPath = '/tmp/voice.wav';
  first.audioUrl = 'voice.wav';
  first.generationKey = 'fresh';
  first.status = 'ready';
  const media = workspace.media.find((item) => item.id === 'media-music-clip')!;
  media.startMs = first.startMs + 2000;

  const created = cloneSelectionsAtPlayhead(workspace, [
    { kind: 'segment', id: first.id },
    { kind: 'media', id: media.id },
    { kind: 'segment', id: second.id },
  ], 30000, (kind) => kind === 'segment' ? `copy-seg-${crypto.randomUUID()}` : `copy-media-${crypto.randomUUID()}`);
  assert.equal(created.length, 3);
  const copiedSegments = created.filter((item) => item.kind === 'segment').map((item) => workspace.segments.find((segment) => segment.id === item.id)!);
  assert.equal(copiedSegments[0].startMs, 30000);
  assert.equal(copiedSegments[1].startMs, 39000);
  assert.equal(copiedSegments[0].status, 'draft');
  assert.equal(copiedSegments[0].audioUrl, undefined);
  assert.equal(copiedSegments[0].locked, false);
  const copiedMedia = workspace.media.find((item) => item.id === created.find((item) => item.kind === 'media')?.id)!;
  assert.equal(copiedMedia.startMs, 32000);
  assert.equal(copiedMedia.sourceAssetId, 'media-music');
  assert.equal(copiedMedia.visibleOnTimeline, true);
});

test('timeline drag previews float freely; drop ripple commits placement', () => {
  const workspace = createSeedWorkspace();
  const [first, second, third] = workspace.segments.filter((item) => item.roleId === 'role-me');
  second.startMs = first.startMs + first.durationMs + 1000;
  assert.equal(moveSelections(workspace, [{ kind: 'segment', id: second.id }], -9000), 1);
  assert.ok((workspace.segments.find((item) => item.id === second.id)?.startMs ?? 0) >= first.startMs + first.durationMs, 'move resolves same-track collision instead of overlapping');

  const gesture = beginTimelineGesture(workspace, { id: second.id, kind: 'segment', startMs: second.startMs, durationMs: second.durationMs }, 'body', 0, 60000, 1000);
  const next = reduceTimelineGesture(workspace, gesture, { x: -200, playheadMs: 0 });
  assert.ok((next.segments.find((item) => item.id === second.id)?.startMs ?? 0) < first.startMs + first.durationMs, 'drag preview may float over other clips before drop');
  const dropped = next.segments.find((item) => item.id === second.id)!;
  const firstStartBeforeDrop = first.startMs;
  applyTrackPlacement(next, { kind: 'segment', id: dropped.id }, { trackId: segmentTrackId(dropped), desiredStartMs: dropped.startMs, mode: 'ripple' });
  const orderedAfterDrop = next.segments.filter((item) => segmentTrackId(item) === segmentTrackId(dropped)).sort((a, b) => a.startMs - b.startMs || a.index - b.index);
  for (let index = 1; index < orderedAfterDrop.length; index += 1) assert.ok(orderedAfterDrop[index].startMs >= orderedAfterDrop[index - 1].startMs + orderedAfterDrop[index - 1].durationMs, 'drop ripple resolves same-track overlap');
  assert.ok((next.segments.find((item) => item.id === first.id)?.startMs ?? 0) > firstStartBeforeDrop, 'drop may insert before an existing clip and push it right');

  first.startMs = 1000;
  second.startMs = 2000;
  third.startMs = 8000;
  rippleInsertSegment(workspace, first.id);
  assert.ok(second.startMs >= first.startMs + first.durationMs);
  assert.ok(third.startMs >= second.startMs + second.durationMs);
});

test('generated dialogue can be packed by index and tracks can be drag-reordered', () => {
  const workspace = createSeedWorkspace();
  const segments = workspace.segments.filter((item) => item.projectId === workspace.activeProjectId);
  segments[0].durationMs = 12000;
  segments[1].startMs = 1000;
  packSegmentsByIndex(workspace, workspace.activeProjectId);
  for (const role of workspace.roles.filter((item) => item.projectId === workspace.activeProjectId)) {
    const ordered = workspace.segments.filter((item) => item.roleId === role.id).sort((a, b) => a.startMs - b.startMs || a.index - b.index);
    for (let index = 1; index < ordered.length; index += 1) assert.ok(ordered[index].startMs >= ordered[index - 1].startMs + ordered[index - 1].durationMs);
  }

  const [firstRole, secondRole] = workspace.roles;
  assert.equal(moveTrackTo(workspace.roles, firstRole.id, secondRole.id), true);
  assert.equal(workspace.roles[1].id, firstRole.id);
});

test('generated duration changes only push overlapping followers', () => {
  const workspace = createSeedWorkspace();
  const [first, second, third] = workspace.segments.filter((segment) => segment.roleId === 'role-me');
  first.startMs = 5000;
  second.startMs = 7000;
  third.startMs = 50000;
  assert.equal(setSegmentDurationAndPushFollowers(workspace, first.id, 6000), true);
  assert.equal(first.startMs, 5000);
  assert.equal(first.durationMs, 6000);
  assert.equal(second.startMs, 11200);
  assert.equal(third.startMs, 50000);

  second.startMs = 16000;
  assert.equal(setSegmentDurationAndPushFollowers(workspace, first.id, 1000), true);
  assert.equal(second.startMs, 16000, 'manual non-overlap should not be packed back to the index sequence');

  second.startMs = 5600;
  second.locked = true;
  assert.equal(setSegmentDurationAndPushFollowers(workspace, first.id, 4000), false);
  assert.equal(second.startMs, 5600, 'locked follower should preserve user timing and report unresolved overlap');
  assert.equal(findSegmentOverlaps(workspace).some((pair) => pair.rightId === second.id), true);
});

test('role-locked timeline clips are not pushed by ripple, pack or duration updates', () => {
  const workspace = createSeedWorkspace();
  const role = workspace.roles.find((item) => item.id === 'role-sakura')!;
  const [inserted] = workspace.segments.filter((segment) => segment.roleId === 'role-me');
  const locked = workspace.segments.find((segment) => segment.roleId === role.id)!;
  role.locked = true;
  inserted.startMs = 1000;
  inserted.durationMs = 6000;
  locked.startMs = 2000;
  const lockedStart = locked.startMs;

  rippleInsertSegment(workspace, inserted.id);
  assert.equal(locked.startMs, lockedStart);

  locked.startMs = 500;
  packSegmentsByIndex(workspace, workspace.activeProjectId);
  assert.equal(locked.startMs, 500);

  inserted.startMs = 0;
  locked.startMs = 1000;
  assert.equal(setSegmentDurationAndPushFollowers(workspace, inserted.id, 3000), true);
  assert.equal(locked.startMs, 1000);
});

test('segment operation layer keeps script, table and timeline edits consistent', () => {
  const workspace = createSeedWorkspace();
  workspace.jobs.push({ id: 'old-job', projectId: workspace.activeProjectId, segmentId: 'seg-001', kind: 'generate', status: 'queued', progress: 0, createdAt: 'now' });

  const replaced = replaceProjectSegmentsFromLines(workspace, workspace.activeProjectId, ['第一句台词', '第二句台词'], () => `new-${crypto.randomUUID()}`);
  assert.equal(replaced.length, 2);
  assert.equal(workspace.jobs.some((job) => job.id === 'old-job'), false);
  assert.deepEqual(replaced.map((segment) => segment.index), [1, 2]);
  assert.ok(replaced[1].startMs >= replaced[0].startMs + replaced[0].durationMs);

  assert.equal(splitSegmentText(workspace, replaced[0].id, () => 'split-tail'), true);
  const splitTail = workspace.segments.find((segment) => segment.id === 'split-tail')!;
  assert.equal(splitTail.index, 2);
  assert.equal(splitTail.status, 'draft');
  assert.equal(splitTail.audioUrl, undefined);
  assert.ok(replaced[1].startMs >= splitTail.startMs + splitTail.durationMs, 'text split should push later script clips when needed');

  const mergedEnd = replaced[1].startMs + replaced[1].durationMs;
  assert.equal(mergeSegmentWithNext(workspace, workspace.activeSegmentId), true);
  assert.equal(workspace.segments.find((segment) => segment.id === replaced[1].id), undefined);
  const merged = workspace.segments.find((segment) => segment.id === splitTail.id)!;
  assert.ok(merged.text.includes('第二句台词'));
  assert.equal(merged.startMs + merged.durationMs, mergedEnd, 'merge should preserve the covered timeline span');

  const duplicate = duplicateSegmentAfter(workspace, workspace.activeSegmentId, () => 'duplicate')!;
  assert.equal(duplicate.status, 'draft');
  assert.equal(duplicate.audioPath, undefined);
  const silence = insertSilenceAfter(workspace, duplicate.id, () => 'silence')!;
  assert.equal(silence.text, '（静音 1 秒）');
  assert.equal(silence.status, 'ready');

  const appended = appendProjectSegmentsFromLines(workspace, workspace.activeProjectId, ['追加'], () => 'append');
  assert.equal(appended[0].id, 'append');
  for (const role of workspace.roles.filter((item) => item.projectId === workspace.activeProjectId)) {
    const ordered = workspace.segments.filter((segment) => segment.roleId === role.id).sort((a, b) => a.startMs - b.startMs || a.index - b.index);
    for (let index = 1; index < ordered.length; index += 1) assert.ok(ordered[index].startMs >= ordered[index - 1].startMs + ordered[index - 1].durationMs);
  }
});
