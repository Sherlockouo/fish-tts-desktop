import { Check, CircleAlert, Gauge, LoaderCircle, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { useWorkbench } from '../../state/WorkbenchContext';
import { PageHeader } from '../shared';

export function QueueView() {
  const app = useWorkbench();
  const jobs = useMemo(
    () => app.snapshot.jobs.filter((job) => job.projectId === app.activeProject.id).slice().reverse(),
    [app.activeProject.id, app.snapshot.jobs],
  );
  const pending = jobs.filter((job) => ['queued', 'running'].includes(job.status)).length;
  const unready = app.projectSegments.filter((segment) => segment.status !== 'ready').map((segment) => segment.id);
  const retry = (job: typeof jobs[number], segmentId?: string) => {
    if (job.kind === 'generate' && segmentId) return app.generate([segmentId]);
    if (job.kind === 'export' || job.kind === 'process') return app.processSelected();
    return Promise.resolve();
  };

  return <div className="library-page">
    <PageHeader title="渲染队列" description="查看 Fish TTS 语音生成任务；失败任务可直接重试。" actions={<>
      <button className="secondary-button" type="button" onClick={() => app.update((draft) => { draft.jobs = draft.jobs.filter((job) => !['done', 'error'].includes(job.status)); })}><Trash2 size={15} /> 清理完成</button>
      <button className="primary-button" type="button" disabled={!unready.length} onClick={() => void app.generate(unready)}><Sparkles size={16} /> 全部生成</button>
    </>} />
    <section className="queue-summary">
      <article><LoaderCircle size={20} /><b>{pending}</b><span>进行中</span></article>
      <article><Check size={20} /><b>{jobs.filter((job) => job.status === 'done').length}</b><span>已完成</span></article>
      <article><CircleAlert size={20} /><b>{jobs.filter((job) => job.status === 'error').length}</b><span>失败</span></article>
    </section>
    <section className="jobs-list">{jobs.map((job) => {
      const segment = app.snapshot.segments.find((item) => item.id === job.segmentId);
      return <article key={job.id}>
        <div className={`job-icon ${job.status}`}>{job.status === 'done' ? <Check size={17} /> : job.status === 'error' ? <CircleAlert size={17} /> : <LoaderCircle size={17} />}</div>
        <div className="job-copy"><div><b>{job.kind === 'generate' ? '语音生成' : job.kind === 'process' ? 'FFmpeg 后期' : '音频导出'} · 片段 {String(segment?.index ?? 0).padStart(3, '0')}</b><span>{segment?.text || '片段已删除'}</span>{job.status === 'done' && segment?.audioUrl ? <audio className="queue-audio" src={segment.audioUrl} controls /> : null}</div><div className="progress"><i style={{ width: `${job.progress * 100}%` }} /></div><small>{job.error || `${Math.round(job.progress * 100)}%`}</small></div>
        {job.status === 'error' ? <button type="button" onClick={() => void retry(job, segment?.id)}><RotateCcw size={15} /> 重试</button> : null}
      </article>;
    })}{jobs.length === 0 ? <div className="empty-state"><Gauge size={28} /><h3>队列为空</h3><p>生成片段后任务会出现在这里。</p></div> : null}</section>
  </div>;
}
