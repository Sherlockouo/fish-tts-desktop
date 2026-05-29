/**
 * HistoryPanel — Right sidebar showing generation history
 */
import React, { useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Chip, Tooltip } from '@heroui/react';
import { Play, RotateCcw, ExternalLink, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import type { HistoryEntry } from '../store/HistoryStore';

const HistoryPanel: React.FC = observer(() => {
  const store = useStore();
  const { historyStore, playgroundStore } = store;
  const [playingId, setPlayingId] = useState<string | null>(null);

  const handlePlay = (entry: HistoryEntry): void => {
    if (!entry.audioPath) return;
    setPlayingId(entry.id);
  };

  const handleReuse = (entry: HistoryEntry): void => {
    playgroundStore.loadFromHistory(entry);
    playgroundStore.setActiveTab('single');
    store.showToast('Parameters loaded from history');
  };

  const handleDelete = (id: string): void => {
    historyStore.removeEntry(id);
  };

  const handleExport = async (entry: HistoryEntry): Promise<void> => {
    if (!entry.audioPath) return;
    const dir = await window.api.pickExportDir();
    if (dir) {
      await window.api.exportAudio(entry.audioPath, dir);
      store.showToast('Audio exported');
    }
  };

  const formatTime = (ts: number): string => {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' +
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 pt-12 pb-3 border-b border-separator drag-region">
        <div className="flex items-center gap-2 no-drag-region">
          <h2 className="text-sm font-semibold text-foreground">History</h2>
          <Chip size="sm" variant="soft" color="default">
            {historyStore.entries.length}
          </Chip>
        </div>
      </div>

      {/* History list */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {historyStore.entries.map((entry) => (
          <div
            key={entry.id}
            className="p-3 rounded-xl bg-surface-secondary border border-border hover:border-border-secondary transition-colors"
          >
            {/* Entry header */}
            <div className="flex items-center gap-2 mb-1">
              <span
                className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  entry.status === 'completed'
                    ? 'bg-success'
                    : entry.status === 'failed'
                    ? 'bg-danger'
                    : 'bg-warning animate-pulse'
                }`}
              />
              <span className="text-xs text-muted">{formatTime(entry.createdAt)}</span>
              {entry.voiceId && (
                <Chip size="sm" variant="soft" className="text-[10px] h-4">
                  {entry.voiceId}
                </Chip>
              )}
            </div>

            {/* Text preview */}
            <p className="text-xs text-foreground/70 line-clamp-2 mb-2">{entry.text}</p>

            {/* Inline audio player */}
            {playingId === entry.id && entry.audioPath && (
              <audio
                className="w-full mb-2"
                controls
                autoPlay
                src={`app-audio://${entry.audioPath}`}
                onEnded={() => setPlayingId(null)}
              />
            )}

            {/* Error display */}
            {entry.error && (
              <p className="text-xs text-danger mb-2">{entry.error}</p>
            )}

            {/* Actions */}
            <div className="flex items-center gap-1">
              {entry.status === 'completed' && entry.audioPath && (
                <Tooltip>
                  <Tooltip.Trigger>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="w-7 h-7 min-w-7"
                      onPress={() => handlePlay(entry)}
                    >
                      <Play size={12} />
                    </Button>
                  </Tooltip.Trigger>
                  <Tooltip.Content>Play</Tooltip.Content>
                </Tooltip>
              )}
              <Tooltip>
                <Tooltip.Trigger>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    className="w-7 h-7 min-w-7"
                    onPress={() => handleReuse(entry)}
                  >
                    <RotateCcw size={12} />
                  </Button>
                </Tooltip.Trigger>
                <Tooltip.Content>Reuse params</Tooltip.Content>
              </Tooltip>
              {entry.status === 'completed' && entry.audioPath && (
                <Tooltip>
                  <Tooltip.Trigger>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      className="w-7 h-7 min-w-7"
                      onPress={() => handleExport(entry)}
                    >
                      <ExternalLink size={12} />
                    </Button>
                  </Tooltip.Trigger>
                  <Tooltip.Content>Export</Tooltip.Content>
                </Tooltip>
              )}
              <Tooltip>
                <Tooltip.Trigger>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    className="w-7 h-7 min-w-7 text-danger"
                    onPress={() => handleDelete(entry.id)}
                  >
                    <Trash2 size={12} />
                  </Button>
                </Tooltip.Trigger>
                <Tooltip.Content>Delete</Tooltip.Content>
              </Tooltip>
            </div>
          </div>
        ))}
        {historyStore.entries.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-sm text-muted">No history yet.</p>
            <p className="text-xs text-muted/60 mt-1">Generate some audio!</p>
          </div>
        )}
      </div>
    </div>
  );
});

export default HistoryPanel;
