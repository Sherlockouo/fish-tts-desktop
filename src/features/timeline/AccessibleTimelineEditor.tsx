import type { MediaAsset, Role, Segment } from '../../types';
import { DEFAULT_MEDIA_DURATION_MS } from '../library-utils';
import { segmentTrackId } from './engine';

interface Props {
  roles: Role[];
  segments: Segment[];
  media: MediaAsset[];
  selected: { kind: 'segment' | 'media'; id: string } | null;
  onSelect: (kind: 'segment' | 'media', id: string) => void;
  onSegmentChange: (id: string, values: Partial<Pick<Segment, 'startMs' | 'durationMs' | 'roleId'>>) => void;
  onMediaChange: (id: string, values: Partial<Pick<MediaAsset, 'startMs' | 'durationMs'>>) => void;
  onDelete: (kind: 'segment' | 'media', id: string) => void;
}

export function AccessibleTimelineEditor({ roles, segments, media, selected, onSelect, onSegmentChange, onMediaChange, onDelete }: Props) {
  return <details className="timeline-accessible">
    <summary>无障碍时间线编辑器</summary>
    <div className="timeline-accessible-list">
      {segments.map((segment) => {
        const roleLocked = roles.find((role) => role.id === segmentTrackId(segment))?.locked;
        return <fieldset key={segment.id} disabled={segment.locked || roleLocked} className={selected?.id === segment.id ? 'selected' : ''} onFocus={() => onSelect('segment', segment.id)}>
        <legend>片段 {segment.index}{segment.locked || roleLocked ? '（已锁定）' : ''}</legend>
        <label>开始（毫秒）<input type="number" min="0" step="50" value={segment.startMs} onChange={(event) => onSegmentChange(segment.id, { startMs: Math.max(0, Number(event.target.value)) })} /></label>
        <label>时长（毫秒）<input type="number" min="500" step="50" value={segment.durationMs} onChange={(event) => onSegmentChange(segment.id, { durationMs: Math.max(500, Number(event.target.value)) })} /></label>
        <label>角色<select value={segment.roleId} onChange={(event) => onSegmentChange(segment.id, { roleId: event.target.value })}>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
        <button type="button" onClick={() => onDelete('segment', segment.id)}>删除片段</button>
      </fieldset>;
      })}
      {media.map((asset) => <fieldset key={asset.id} disabled={asset.locked} className={selected?.id === asset.id ? 'selected' : ''} onFocus={() => onSelect('media', asset.id)}>
        <legend>{asset.name}{asset.locked ? '（已锁定）' : ''}</legend>
        <label>开始（毫秒）<input type="number" min="0" step="50" value={asset.startMs} onChange={(event) => onMediaChange(asset.id, { startMs: Math.max(0, Number(event.target.value)) })} /></label>
        <label>时长（毫秒）<input type="number" min="500" step="50" value={asset.durationMs ?? DEFAULT_MEDIA_DURATION_MS} onChange={(event) => onMediaChange(asset.id, { durationMs: Math.max(500, Number(event.target.value)) })} /></label>
        <button type="button" onClick={() => onDelete('media', asset.id)}>删除素材</button>
      </fieldset>)}
    </div>
  </details>;
}
