import {
  AudioLines, BookOpenText, Boxes, CheckCircle2, ChevronDown, CircleDot,
  FolderOpen, Library, ListMusic, Mic2, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Settings,
  Trash2, Upload, Waves,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useWorkbench } from '../state/WorkbenchContext';
import type { ViewId } from '../types';

const navItems: Array<{ id: ViewId; label: string; icon: typeof BookOpenText }> = [
  { id: 'studio', label: '时间线工作台', icon: BookOpenText },
  { id: 'scripts', label: '剧本库', icon: Library },
  { id: 'roles', label: '角色库', icon: Boxes },
  { id: 'voices', label: '音色库', icon: Mic2 },
  { id: 'media', label: '素材库', icon: FolderOpen },
  { id: 'effects', label: '音效库', icon: AudioLines },
  { id: 'queue', label: '渲染队列', icon: ListMusic },
];

export function AppHeader() {
  const app = useWorkbench();
  const exporting = app.snapshot.jobs.find((job) => job.projectId === app.activeProject.id && job.kind === 'export' && job.status === 'running');
  const exportLabel = exporting ? `导出中 ${Math.round(exporting.progress * 100)}%` : '导出';
  return (
    <header className="app-header drag-region">
      <div className="brand no-drag-region" aria-label="Fish TTS Workshop">
        <Waves size={25} strokeWidth={2.2} />
        <strong>Fish TTS</strong>
      </div>
      <div className="project-crumb no-drag-region">
        <span>项目</span><b>/</b>
        <select className="text-button project-select" aria-label="切换项目" value={app.activeProject.id} onChange={(event) => app.selectProject(event.target.value)}>
          {app.snapshot.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        {app.view === 'studio' ? <>
          <button className="icon-button" type="button" aria-label="重命名项目" onClick={() => { const name = window.prompt('项目名称', app.activeProject.name); if (name) app.renameProject(name); }}><Pencil size={14} /></button>
          <button className="icon-button" type="button" aria-label="删除项目" disabled={app.snapshot.projects.length <= 1} onClick={() => { if (window.confirm(`删除“${app.activeProject.name}”及其全部项目数据？`)) void app.deleteProject(app.activeProject.id); }}><Trash2 size={14} /></button>
        </> : null}
      </div>
      <div className="header-actions no-drag-region">
        <span className={`saved-state ${app.saveState.state}`} title={app.saveState.message}><CheckCircle2 size={15} /> {app.saveState.state === 'saving' ? '保存中' : app.saveState.state === 'error' ? '保存失败' : '已保存'}</span>
        <button
          className={`connection-pill ${app.apiState.state}`}
          type="button"
          onClick={() => void app.testApi()}
          data-testid="api-status"
          title={app.apiState.message}
        >
          <CircleDot size={14} />
          {app.apiState.state === 'testing' ? '连接中' : app.apiState.state === 'error' ? 'API 异常' : app.apiState.state === 'ok' ? 'API 连接正常' : 'API 未测试'}
        </button>
        <button className="icon-button" type="button" aria-label="打开设置" onClick={() => app.setView('settings', 'api')}><Settings size={17} /></button>
        {app.view === 'studio' ? <button className="primary-button export-button" type="button" disabled={Boolean(exporting)} onClick={() => void app.processSelected()} data-testid="export-button">
          <Upload size={16} /> {exportLabel} <ChevronDown size={14} />
        </button> : null}
      </div>
    </header>
  );
}

export function Sidebar({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const app = useWorkbench();
  const projectJobs = app.snapshot.jobs.filter((job) => job.projectId === app.activeProject.id && ['queued', 'running'].includes(job.status)).length;
  return (
    <aside className={`sidebar ${open ? '' : 'collapsed'}`}>
      <button className="sidebar-toggle" type="button" onClick={onToggle} aria-label={open ? '折叠左侧栏' : '展开左侧栏'}>{open ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</button>
      <button className="new-project-button" type="button" onClick={app.addProject} data-testid="new-project"><Plus size={17} /> <span>新建项目</span></button>
      <div className="nav-section">
        <div className="nav-heading"><span>工作区</span><ChevronDown size={13} /></div>
        <nav aria-label="项目工作区">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className={`nav-row ${app.view === item.id ? 'active' : ''}`} type="button" aria-label={item.label} onClick={() => app.setView(item.id)} data-testid={`nav-${item.id}`}>
                <Icon size={16} /><span>{item.label}</span>{item.id === 'queue' && projectJobs > 0 ? <em>{projectJobs}</em> : null}
              </button>
            );
          })}
        </nav>
      </div>
      <button className={`nav-row settings-row ${app.view === 'settings' ? 'active' : ''}`} type="button" onClick={() => app.setView('settings', 'api')}><Settings size={16} /><span>设置</span></button>
    </aside>
  );
}

export function PageFrame({ children }: { children: ReactNode }) {
  return <section className="page-frame">{children}</section>;
}
