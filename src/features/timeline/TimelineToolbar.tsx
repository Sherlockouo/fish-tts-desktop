import { Expand, LocateFixed, MousePointer2, Plus, Redo2, Scissors, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';

interface Props {
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  onZoom: (zoom: number) => void;
  onLocate: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onInsert: () => void;
  onSplit: () => void;
  onRippleDelete: () => void;
  selectionCount: number;
  canSplit: boolean;
}

export function TimelineToolbar({ zoom, canUndo, canRedo, onZoom, onLocate, onUndo, onRedo, onInsert, onSplit, onRippleDelete, selectionCount, canSplit }: Props) {
  const setZoom = (value: number) => onZoom(Math.max(.65, Math.min(2.4, value)));
  return <div className="timeline-tools">
    <button className="tool-active" type="button" aria-label="选择工具"><MousePointer2 size={15} /></button>
    <button type="button" aria-label="定位播放头" onClick={onLocate}><LocateFixed size={15} /></button>
    <span />
    <button type="button" aria-label="撤销时间线编辑" onClick={onUndo} disabled={!canUndo}><Undo2 size={15} /></button>
    <button type="button" aria-label="重做时间线编辑" onClick={onRedo} disabled={!canRedo}><Redo2 size={15} /></button>
    <button type="button" aria-label="在播放头插入片段并推开后续片段" onClick={onInsert}><Plus size={15} /></button>
    <button type="button" aria-label="按播放头切割片段" onClick={onSplit} disabled={!canSplit}><Scissors size={15} /></button>
    <button type="button" aria-label="波纹删除所选" onClick={onRippleDelete} disabled={!selectionCount}><Trash2 size={15} /></button>
    <span className="tool-spacer" />
    <small className="timeline-hint">拖框多选 · 拖动不 ripple · 插入才推开 · B 切割</small>
    <button type="button" aria-label="缩小时间线" onClick={() => setZoom(zoom - .15)}><ZoomOut size={15} /></button>
    <input aria-label="时间线缩放" type="range" min=".65" max="2.4" step=".05" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} />
    <button type="button" aria-label="放大时间线" onClick={() => setZoom(zoom + .15)}><ZoomIn size={15} /></button>
    <button type="button" aria-label="适合窗口" onClick={() => setZoom(1)}><Expand size={15} /></button>
  </div>;
}
