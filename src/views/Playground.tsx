/**
 * Playground — Main TTS generation panel with Single/Batch tabs
 */
import React from 'react';
import { observer } from 'mobx-react-lite';
import {
  Button,
  Input,
  TextArea,
  Switch,
  Kbd,
  Chip,
  Separator,
} from '@heroui/react';
import { Zap, Download } from 'lucide-react';
import { useStore } from '../store';

const Playground: React.FC = observer(() => {
  const store = useStore();
  const { playgroundStore, voiceStore } = store;

  return (
    <div className="flex flex-col h-full">
      {/* Header with tabs */}
      <header className="flex items-center gap-4 px-6 pt-12 pb-3 border-b border-separator drag-region">
        <h2 className="text-lg font-bold text-foreground no-drag-region">TTS Workshop</h2>
        <div className="flex items-center gap-1 no-drag-region">
          <Button
            size="sm"
            variant={playgroundStore.activeTab === 'single' ? 'primary' : 'ghost'}
            onPress={() => playgroundStore.setActiveTab('single')}
          >
            Single
          </Button>
          <Button
            size="sm"
            variant={playgroundStore.activeTab === 'batch' ? 'primary' : 'ghost'}
            onPress={() => playgroundStore.setActiveTab('batch')}
          >
            Batch
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-2 no-drag-region">
          <Kbd className="text-xs">
            <Kbd.Abbr keyValue="command" />K
          </Kbd>
          <span className="text-xs text-muted">Search</span>
        </div>
      </header>

      {/* Content area */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {playgroundStore.activeTab === 'single' ? (
          <SingleMode />
        ) : (
          <BatchMode />
        )}

        {/* Parameters panel */}
        <Separator className="my-4" />
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Parameters</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Voice Select */}
            <div className="space-y-1">
              <label className="text-xs text-muted">Voice</label>
              <select
                className="w-full text-sm bg-surface-secondary border border-border rounded-lg px-3 py-2 outline-none focus:border-accent transition-colors"
                value={playgroundStore.voiceId}
                onChange={(e) => { playgroundStore.voiceId = e.target.value; }}
              >
                <option value="">Default (no reference)</option>
                {voiceStore.voices.map((v) => (
                  <option key={v.id} value={v.id}>{v.id}</option>
                ))}
              </select>
            </div>

            {/* Format Select */}
            <div className="space-y-1">
              <label className="text-xs text-muted">Format</label>
              <select
                className="w-full text-sm bg-surface-secondary border border-border rounded-lg px-3 py-2 outline-none focus:border-accent transition-colors"
                value={playgroundStore.format}
                onChange={(e) => { playgroundStore.format = e.target.value as 'wav' | 'mp3' | 'pcm' | 'opus'; }}
              >
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
                <option value="opus">Opus</option>
                <option value="pcm">PCM</option>
              </select>
            </div>

            {/* Latency Select */}
            <div className="space-y-1">
              <label className="text-xs text-muted">Latency</label>
              <select
                className="w-full text-sm bg-surface-secondary border border-border rounded-lg px-3 py-2 outline-none focus:border-accent transition-colors"
                value={playgroundStore.latency}
                onChange={(e) => { playgroundStore.latency = e.target.value as 'normal' | 'balanced'; }}
              >
                <option value="normal">Normal</option>
                <option value="balanced">Balanced</option>
              </select>
            </div>

            {/* Chunk Length */}
            <div className="space-y-1">
              <label className="text-xs text-muted">Chunk Length</label>
              <Input
                variant="secondary"
                type="number"
                value={String(playgroundStore.chunkLength)}
                onChange={(e) => { playgroundStore.chunkLength = parseInt(e.target.value) || 200; }}
              />
            </div>

            {/* Seed */}
            <div className="space-y-1">
              <label className="text-xs text-muted">Seed</label>
              <Input
                variant="secondary"
                type="number"
                placeholder="Random"
                value={playgroundStore.seed != null ? String(playgroundStore.seed) : ''}
                onChange={(e) => {
                  const v = e.target.value;
                  playgroundStore.seed = v ? parseInt(v) : undefined;
                }}
              />
            </div>

            {/* Memory Cache */}
            <div className="space-y-1">
              <label className="text-xs text-muted">Memory Cache</label>
              <select
                className="w-full text-sm bg-surface-secondary border border-border rounded-lg px-3 py-2 outline-none focus:border-accent transition-colors"
                value={playgroundStore.useMemoryCache}
                onChange={(e) => { playgroundStore.useMemoryCache = e.target.value as 'on' | 'off'; }}
              >
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </div>

            {/* Normalize Switch */}
            <div className="flex items-center gap-2 pt-5">
              <Switch
                size="sm"
                isSelected={playgroundStore.normalize}
                onChange={(val) => { playgroundStore.normalize = val; }}
              >
                <span className="text-xs">Normalize</span>
              </Switch>
            </div>

            {/* Streaming Switch */}
            <div className="flex items-center gap-2 pt-5">
              <Switch
                size="sm"
                isSelected={playgroundStore.streaming}
                onChange={(val) => { playgroundStore.streaming = val; }}
              >
                <span className="text-xs">Streaming</span>
              </Switch>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

/** Single TTS generation mode */
const SingleMode: React.FC = observer(() => {
  const store = useStore();
  const { playgroundStore } = store;

  return (
    <div className="space-y-3">
      <TextArea
        variant="secondary"
        placeholder="Enter text to synthesize..."
        value={playgroundStore.text}
        onChange={(e) => { playgroundStore.text = e.target.value; }}
        rows={4}
        className="w-full"
      />

      <div className="flex items-center gap-3">
        <Button
          variant="primary"
          onPress={() => playgroundStore.generate()}
          isDisabled={playgroundStore.isGenerating || !playgroundStore.text.trim()}
        >
          <Zap size={16} />
          {playgroundStore.isGenerating ? 'Generating...' : 'Generate'}
        </Button>
        {playgroundStore.error && (
          <Chip color="danger" size="sm" variant="soft">
            {playgroundStore.error}
          </Chip>
        )}
      </div>

      {/* Audio player */}
      {playgroundStore.currentAudioUrl && (
        <div className="mt-3 p-3 bg-surface-secondary rounded-xl border border-border">
          <audio
            controls
            src={playgroundStore.currentAudioUrl}
            key={playgroundStore.currentAudioUrl}
            className="w-full"
          />
        </div>
      )}
    </div>
  );
});

/** Batch TTS generation mode */
const BatchMode: React.FC = observer(() => {
  const store = useStore();
  const { batchStore } = store;

  return (
    <div className="space-y-3">
      <TextArea
        variant="secondary"
        placeholder="Enter multiple lines (one per paragraph)..."
        value={batchStore.lines}
        onChange={(e) => { batchStore.lines = e.target.value; }}
        rows={6}
        className="w-full"
      />

      <div className="flex items-center gap-3">
        <Button
          variant="primary"
          onPress={() => batchStore.runBatch()}
          isDisabled={batchStore.isRunning || !batchStore.lines.trim()}
        >
          <Zap size={16} />
          {batchStore.isRunning ? `Running ${batchStore.progress}...` : 'Run Batch'}
        </Button>
        {!batchStore.isRunning && batchStore.results.length > 0 && (
          <Button variant="ghost" onPress={() => batchStore.exportAll()}>
            <Download size={16} />
            Export All
          </Button>
        )}
      </div>

      {/* Batch results */}
      {batchStore.results.length > 0 && (
        <div className="space-y-1 mt-3">
          {batchStore.results.map((r, i) => (
            <div
              key={i}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${
                r.status === 'completed'
                  ? 'bg-success/10 text-success'
                  : r.status === 'failed'
                  ? 'bg-danger/10 text-danger'
                  : 'bg-surface-secondary text-foreground'
              }`}
            >
              <span className="font-medium w-4">
                {r.status === 'completed' ? '✓' : r.status === 'failed' ? '✕' : '⋯'}
              </span>
              <span className="flex-1 truncate">{r.line}</span>
              {r.error && <span className="text-xs text-danger">{r.error}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

export default Playground;
