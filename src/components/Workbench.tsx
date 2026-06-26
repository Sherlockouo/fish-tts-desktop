import { Inspector } from './Inspector';
import { SegmentsTable } from './SegmentsTable';
import { Timeline } from './Timeline';
import { PanelRightOpen } from 'lucide-react';

export function Workbench({ inspectorOpen = true, onToggleInspector = () => undefined }: { inspectorOpen?: boolean; onToggleInspector?: () => void }) {
  return (
    <div className={`workbench ${inspectorOpen ? '' : 'inspector-collapsed'}`} data-testid="workbench">
      <main className="editor-column"><SegmentsTable /><Timeline /></main>
      {inspectorOpen ? <Inspector onCollapse={onToggleInspector} /> : <button className="inspector-reopen" type="button" onClick={onToggleInspector} aria-label="展开右侧编辑栏"><PanelRightOpen size={16} /></button>}
    </div>
  );
}
