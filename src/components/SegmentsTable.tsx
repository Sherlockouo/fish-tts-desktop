import {
  ChevronDown, Combine, Ellipsis, FileInput, Filter, Plus, Scissors,
  Search, Sparkles, Trash2, Replace, VolumeX, Copy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useWorkbench } from '../state/WorkbenchContext';
import { invalidateSegmentGeneration } from '../features/library-utils';
import { duplicateSegmentAfter, insertSilenceAfter, isSelectionLocked, mergeSegmentWithNext, splitSegmentText } from '../features/timeline/operations';

const statusLabels = { draft: '待生成', queued: '排队中', generating: '生成中', ready: '已生成', error: '失败' } as const;

export function SegmentsTable() {
  const app = useWorkbench();
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'ready' | 'active'>('all');
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [moreMenu, setMoreMenu] = useState<'toolbar' | 'footer' | null>(null);
  const [findValue, setFindValue] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const rows = useMemo(() => {
    const keyword = app.search.trim().toLowerCase();
    const searched = keyword
      ? app.projectSegments.filter((segment) => segment.text.toLowerCase().includes(keyword))
      : app.projectSegments;
    if (statusFilter === 'draft') return searched.filter((segment) => segment.status === 'draft');
    if (statusFilter === 'ready') return searched.filter((segment) => segment.status === 'ready');
    if (statusFilter === 'active') return searched.filter((segment) => ['queued', 'generating'].includes(segment.status));
    return searched;
  }, [app.projectSegments, app.search, statusFilter]);

  const splitCurrent = () => {
    if (!app.activeSegment) return;
    if (isSelectionLocked(app.snapshot, { kind: 'segment', id: app.activeSegment.id })) { app.notify('片段或轨道已锁定'); return; }
    if (app.activeSegment.text.length < 4) { app.notify('当前片段无法拆分'); return; }
    app.update((draft) => {
      splitSegmentText(draft, app.activeSegment!.id, () => `segment-${crypto.randomUUID()}`);
    });
    app.notify('片段已拆分');
  };

  const mergeNext = () => {
    const current = app.activeSegment;
    if (!current) return;
    if (!app.projectSegments.some((segment) => segment.index === current.index + 1)) { app.notify('没有可合并的后续片段'); return; }
    if (isSelectionLocked(app.snapshot, { kind: 'segment', id: current.id })) { app.notify('片段或轨道已锁定'); return; }
    app.update((draft) => {
      mergeSegmentWithNext(draft, current.id);
    });
    app.notify('片段已合并');
  };

  const insertSilence = () => {
    const current = app.activeSegment;
    if (!current) return;
    if (isSelectionLocked(app.snapshot, { kind: 'segment', id: current.id })) { app.notify('片段或轨道已锁定'); return; }
    app.update((draft) => {
      insertSilenceAfter(draft, current.id, () => `segment-${crypto.randomUUID()}`);
    });
    app.notify('已插入 1 秒静音');
  };

  const duplicateCurrent = () => {
    const current = app.activeSegment;
    if (!current) return;
    if (isSelectionLocked(app.snapshot, { kind: 'segment', id: current.id })) { app.notify('片段或轨道已锁定'); return; }
    app.update((draft) => {
      duplicateSegmentAfter(draft, current.id, () => `segment-${crypto.randomUUID()}`);
    });
    setMoreMenu(null); app.notify('片段已复制');
  };

  const applyReplace = () => {
    if (!findValue) return;
    let count = 0;
    app.update((draft) => {
      draft.segments.filter((segment) => segment.projectId === draft.activeProjectId).forEach((segment) => {
        if (segment.text.includes(findValue)) { segment.text = segment.text.replaceAll(findValue, replaceValue); invalidateSegmentGeneration(segment); count += 1; }
      });
    });
    setReplaceOpen(false); app.notify(`已替换 ${count} 个片段`);
  };

  return (
    <section className="segments-pane" aria-label="剧本片段">
      <div className="segment-toolbar">
        <button className="toolbar-button strong" type="button" onClick={app.addSegment} data-testid="add-segment"><Plus size={16} /> 新建段落</button>
        <button className="toolbar-button" type="button" onClick={() => void app.importScript()}><FileInput size={16} /> 导入剧本</button>
        <button className="toolbar-button" type="button" onClick={splitCurrent}><Scissors size={15} /> 分割</button>
        <button className="toolbar-button" type="button" onClick={mergeNext}><Combine size={15} /> 合并</button>
        <button className="toolbar-button" type="button" onClick={() => setReplaceOpen((value) => !value)}><Replace size={15} /> 批量替换</button>
        <button className="toolbar-button" type="button" onClick={() => setMoreMenu((value) => value === 'toolbar' ? null : 'toolbar')}><Ellipsis size={15} /> 更多</button>
        <span className="toolbar-spacer" />
        <label className="search-field"><Search size={15} /><input value={app.search} onChange={(event) => app.setSearch(event.target.value)} placeholder="搜索段落" aria-label="搜索段落" /></label>
        <button className={`icon-button subtle ${statusFilter !== 'all' ? 'filter-active' : ''}`} type="button" aria-label={`筛选段落：${statusFilter}`} onClick={() => setStatusFilter((value) => value === 'all' ? 'draft' : value === 'draft' ? 'ready' : value === 'ready' ? 'active' : 'all')}><Filter size={15} /></button>
      </div>
      {replaceOpen ? <form className="replace-popover" onSubmit={(event) => { event.preventDefault(); applyReplace(); }}><label>查找<input autoFocus value={findValue} onChange={(event) => setFindValue(event.target.value)} /></label><label>替换为<input value={replaceValue} onChange={(event) => setReplaceValue(event.target.value)} /></label><button className="primary-button" type="submit">全部替换</button></form> : null}
      {moreMenu === 'toolbar' ? <div className="more-popover toolbar-more-popover"><button type="button" onClick={duplicateCurrent}><Copy size={14} /> 复制片段</button><button type="button" onClick={() => { if (app.activeSegment) app.deleteSegment(app.activeSegment.id); setMoreMenu(null); }}><Trash2 size={14} /> 删除片段</button></div> : null}

      <div className="segments-table" role="table">
        <div className="segment-head" role="row">
          <span>#</span><span>片段内容</span><span>轨道</span><span>生成</span><span />
        </div>
        <div className="segment-scroll">
          {rows.map((segment) => {
            const role = app.snapshot.roles.find((item) => item.id === segment.roleId);
            const voice = app.snapshot.voices.find((item) => item.id === segment.voiceId);
            const selected = segment.id === app.activeSegment?.id;
            return (
              <button
                className={`segment-row ${selected ? 'selected' : ''}`}
                role="row"
                type="button"
                key={segment.id}
                onClick={() => app.update((draft) => { draft.activeSegmentId = segment.id; })}
                data-testid={`segment-${segment.index}`}
              >
                <span className="segment-index">{String(segment.index).padStart(3, '0')}</span>
                <span className="segment-copy">{segment.text}</span>
                <span className="segment-track"><img src={role?.avatar} alt="" /><span><b>{role?.name}</b><small>{voice?.name}</small></span></span>
                <span className="segment-meta"><b>{(segment.durationMs / 1000).toFixed(2)}s</b><em className={`status ${segment.status}`}><i />{statusLabels[segment.status]}</em></span>
                <span className="row-menu"><Ellipsis size={16} /></span>
              </button>
            );
          })}
          {rows.length === 0 ? <div className="empty-row">没有匹配的片段</div> : null}
        </div>
      </div>
      <div className="segment-footer">
        <span>共计 {app.projectSegments.length} 段（已选 1 段）</span>
        <div>
          <button className="toolbar-button" type="button" onClick={() => void app.generate(app.projectSegments.filter((segment) => segment.status !== 'ready').map((segment) => segment.id))}><Sparkles size={15} /> 全部生成</button>
          <button className="toolbar-button" type="button" onClick={insertSilence}><VolumeX size={15} /> 插入静音</button>
          <span className="footer-more">
            <button className="toolbar-button" type="button" onClick={() => setMoreMenu((value) => value === 'footer' ? null : 'footer')}>更多 <ChevronDown size={14} /></button>
            {moreMenu === 'footer' ? <div className="more-popover footer-more-popover"><button type="button" onClick={duplicateCurrent}><Copy size={14} /> 复制片段</button><button type="button" onClick={() => { if (app.activeSegment) app.deleteSegment(app.activeSegment.id); setMoreMenu(null); }}><Trash2 size={14} /> 删除片段</button></div> : null}
          </span>
        </div>
      </div>
    </section>
  );
}
