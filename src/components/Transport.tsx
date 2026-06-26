import { Pause, Play, Redo2, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import { formatTime, useWorkbench } from '../state/WorkbenchContext';

export function Transport() {
  const app = useWorkbench();
  return (
    <footer className="transport">
      <div className="transport-controls">
        <button type="button" aria-label="跳到开头" onClick={() => app.setPlayheadMs(0)}><SkipBack size={18} /></button>
        <button className="play-button" type="button" aria-label={app.playing ? '暂停' : '播放'} onClick={app.togglePlayback} data-testid="play-button">{app.playing ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}</button>
        <button type="button" aria-label="下一个片段" onClick={() => {
          const next = app.projectSegments.find((segment) => segment.index === (app.activeSegment?.index ?? 0) + 1);
          if (next) app.update((draft) => { draft.activeSegmentId = next.id; });
        }}><SkipForward size={18} /></button>
        <button className={app.looping ? 'active' : ''} type="button" aria-label="循环播放" aria-pressed={app.looping} onClick={() => app.setLooping((value: boolean) => !value)}><Redo2 size={18} /></button>
      </div>
      <div className="time-display"><strong>{formatTime(app.playheadMs, true)}</strong><span>{formatTime(app.timelineDuration, true)}</span></div>
      <div className="format-display"><b>{app.activeProject.sampleRate / 1000}kHz</b><b>{app.activeProject.bitDepth}bit</b><span>实时播放</span></div>
      <div className="volume-control"><Volume2 size={17} /><input type="range" min="0" max="1" step="0.01" value={app.volume} onChange={(event) => app.setVolume(Number(event.target.value))} aria-label="音量" /></div>
    </footer>
  );
}
