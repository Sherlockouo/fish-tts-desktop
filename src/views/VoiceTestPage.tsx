/**
 * VoiceTestPage — voice management plus single-line test generation.
 */
import React from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip, Input, Switch, TextArea } from '@heroui/react';
import { Zap } from 'lucide-react';
import { useStore } from '../store';
import VoicePanel from './VoicePanel';

const VoiceTestPage: React.FC = observer(() => (
  <div className="grid h-full min-w-0 bg-background/70 xl:grid-cols-[340px_minmax(0,1fr)]">
    <aside className="min-h-0 border-r border-separator/70 bg-surface/70">
      <VoicePanel />
    </aside>
    <main className="min-h-0 overflow-y-auto">
      <header className="border-b border-separator/70 bg-background/50 px-6 pb-4 pt-10 drag-region">
        <div className="no-drag-region">
          <h2 className="text-xl font-bold tracking-tight text-foreground">音色管理 + 单句测试</h2>
          <p className="text-xs text-muted">管理参考音色，并用单句快速测试当前音色和参数。</p>
        </div>
      </header>
      <div className="space-y-5 p-6">
        <SingleTestCard />
        <GenerationParametersCard />
      </div>
    </main>
  </div>
));

const SingleTestCard: React.FC = observer(() => {
  const store = useStore();
  const { playgroundStore } = store;

  return (
    <Card variant="secondary" className="gap-4 p-4 tts-soft-card">
      <Card.Header className="p-0">
        <Card.Title className="text-base">Single 测试</Card.Title>
        <Card.Description className="text-xs">输入一段短文本，快速试听当前音色。</Card.Description>
      </Card.Header>
      <Card.Content className="gap-3 p-0">
        <TextArea
          variant="secondary"
          placeholder="输入测试文本..."
          value={playgroundStore.text}
          onChange={(event) => { playgroundStore.text = event.target.value; }}
          rows={5}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            onPress={() => playgroundStore.generate()}
            isDisabled={playgroundStore.isGenerating || !playgroundStore.text.trim()}
          >
            <Zap size={16} />
            {playgroundStore.isGenerating ? 'Generating...' : 'Generate'}
          </Button>
          {playgroundStore.error && (
            <Chip color="danger" size="sm" variant="soft">{playgroundStore.error}</Chip>
          )}
        </div>
        {playgroundStore.currentAudioUrl && (
          <div className="rounded-xl border border-border bg-surface p-3">
            <audio controls src={playgroundStore.currentAudioUrl} key={playgroundStore.currentAudioUrl} />
          </div>
        )}
      </Card.Content>
    </Card>
  );
});

const GenerationParametersCard: React.FC = observer(() => {
  const store = useStore();
  const { playgroundStore, voiceStore } = store;

  return (
    <Card variant="secondary" className="gap-4 p-4 tts-soft-card">
      <Card.Header className="p-0">
        <Card.Title className="text-base">测试参数</Card.Title>
        <Card.Description className="text-xs">这些参数也会被 Timeline 的生成逻辑复用。</Card.Description>
      </Card.Header>
      <Card.Content className="grid gap-3 p-0 md:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-1">
          <label className="text-xs text-muted">Voice</label>
          <select
            className="w-full rounded-lg border border-border bg-surface-secondary px-3 py-2 text-sm outline-none focus:border-accent"
            value={playgroundStore.voiceId}
            onChange={(event) => { playgroundStore.voiceId = event.target.value; }}
          >
            <option value="">Default</option>
            {voiceStore.voices.map((voice) => (
              <option key={voice.id} value={voice.id}>{voice.id}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted">Format</label>
          <select
            className="w-full rounded-lg border border-border bg-surface-secondary px-3 py-2 text-sm outline-none focus:border-accent"
            value={playgroundStore.format}
            onChange={(event) => {
              playgroundStore.format = event.target.value as 'wav' | 'mp3' | 'pcm' | 'opus';
            }}
          >
            <option value="mp3">MP3</option>
            <option value="wav">WAV</option>
            <option value="opus">Opus</option>
            <option value="pcm">PCM</option>
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted">Latency</label>
          <select
            className="w-full rounded-lg border border-border bg-surface-secondary px-3 py-2 text-sm outline-none focus:border-accent"
            value={playgroundStore.latency}
            onChange={(event) => {
              playgroundStore.latency = event.target.value as 'normal' | 'balanced';
            }}
          >
            <option value="normal">Normal</option>
            <option value="balanced">Balanced</option>
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted">Chunk Length</label>
          <Input
            variant="secondary"
            type="number"
            value={String(playgroundStore.chunkLength)}
            onChange={(event) => {
              playgroundStore.chunkLength = parseInt(event.target.value) || 200;
            }}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted">Seed</label>
          <Input
            variant="secondary"
            type="number"
            placeholder="Random"
            value={playgroundStore.seed != null ? String(playgroundStore.seed) : ''}
            onChange={(event) => {
              playgroundStore.seed = event.target.value ? parseInt(event.target.value) : undefined;
            }}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted">Memory Cache</label>
          <select
            className="w-full rounded-lg border border-border bg-surface-secondary px-3 py-2 text-sm outline-none focus:border-accent"
            value={playgroundStore.useMemoryCache}
            onChange={(event) => {
              playgroundStore.useMemoryCache = event.target.value as 'on' | 'off';
            }}
          >
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </div>
        <div className="flex items-center gap-2 pt-5">
          <Switch
            size="sm"
            isSelected={playgroundStore.normalize}
            onChange={(value) => { playgroundStore.normalize = value; }}
          >
            <span className="text-xs">Normalize</span>
          </Switch>
        </div>
        <div className="flex items-center gap-2 pt-5">
          <Switch
            size="sm"
            isSelected={playgroundStore.streaming}
            onChange={(value) => { playgroundStore.streaming = value; }}
          >
            <span className="text-xs">Streaming</span>
          </Switch>
        </div>
      </Card.Content>
    </Card>
  );
});

export default VoiceTestPage;
