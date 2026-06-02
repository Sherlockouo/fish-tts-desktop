/**
 * SettingsPage — API key and app preference configuration.
 */
import React from 'react';
import { observer } from 'mobx-react-lite';
import { Button, Card, Chip, Input } from '@heroui/react';
import { KeyRound, Moon, Save, Sun, TestTube2 } from 'lucide-react';
import { useStore } from '../store';

const SettingsPage: React.FC = observer(() => {
  const store = useStore();
  const { settingsStore } = store;

  return (
    <div className="flex h-full flex-col bg-background/70">
      <header className="border-b border-separator/70 bg-background/50 px-6 pb-4 pt-10 drag-region">
        <div className="no-drag-region">
          <h2 className="text-xl font-bold tracking-tight text-foreground">设置</h2>
          <p className="text-xs text-muted">配置 AI 剧本生成和应用偏好。</p>
        </div>
      </header>

      <div className="max-w-3xl space-y-5 overflow-y-auto p-6">
        <Card variant="secondary" className="gap-4 p-4 tts-soft-card">
          <Card.Header className="items-start gap-3 p-0">
            <div className="grid size-10 place-items-center rounded-2xl bg-accent-soft text-accent">
              <KeyRound size={18} />
            </div>
            <div>
              <Card.Title className="text-base">DeepSeek API</Card.Title>
              <Card.Description className="text-xs">
                API Key 保存在本地 SQLite 数据库中，renderer 只通过 IPC 触发测试和剧本生成。
              </Card.Description>
            </div>
          </Card.Header>
          <Card.Content className="gap-3 p-0">
            <div className="space-y-1">
              <label className="text-xs text-muted">API Key</label>
              <Input
                variant="secondary"
                type="password"
                placeholder={settingsStore.savedHasDeepSeekKey ? '已保存，留空则保持不变' : 'sk-...'}
                value={settingsStore.deepSeekApiKeyInput}
                onChange={(event) => { settingsStore.deepSeekApiKeyInput = event.target.value; }}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted">Model</label>
              <Input
                variant="secondary"
                value={settingsStore.deepSeekModel}
                onChange={(event) => { settingsStore.deepSeekModel = event.target.value; }}
              />
            </div>
          </Card.Content>
          <Card.Footer className="items-center gap-3 p-0">
            <Button
              variant="primary"
              onPress={() => settingsStore.save()}
              isDisabled={settingsStore.isSaving}
            >
              <Save size={15} />
              {settingsStore.isSaving ? '保存中...' : '保存设置'}
            </Button>
            <Button
              variant="secondary"
              onPress={() => settingsStore.testDeepSeek()}
              isDisabled={settingsStore.isTesting || (!settingsStore.deepSeekApiKeyInput.trim() && !settingsStore.hasDeepSeekKey)}
            >
              <TestTube2 size={15} />
              {settingsStore.isTesting ? '测试中...' : '测试连接'}
            </Button>
            {settingsStore.hasDeepSeekKey ? (
              <Chip size="sm" variant="soft" color="success">已配置</Chip>
            ) : (
              <Chip size="sm" variant="soft" color="warning">未配置</Chip>
            )}
            {settingsStore.testMessage && (
              <Chip size="sm" variant="soft" color="success">{settingsStore.testMessage}</Chip>
            )}
            {settingsStore.error && (
              <Chip size="sm" variant="soft" color="danger">{settingsStore.error}</Chip>
            )}
          </Card.Footer>
        </Card>

        <Card variant="secondary" className="gap-4 p-4 tts-soft-card">
          <Card.Header className="p-0">
            <Card.Title className="text-base">外观</Card.Title>
            <Card.Description className="text-xs">切换暖色浅色/暗色主题。</Card.Description>
          </Card.Header>
          <Card.Content className="flex-row items-center gap-3 p-0">
            <Button
              variant={store.theme === 'light' ? 'primary' : 'secondary'}
              onPress={() => store.setTheme('light')}
            >
              <Sun size={15} />
              Light
            </Button>
            <Button
              variant={store.theme === 'dark' ? 'primary' : 'secondary'}
              onPress={() => store.setTheme('dark')}
            >
              <Moon size={15} />
              Dark
            </Button>
          </Card.Content>
        </Card>
      </div>
    </div>
  );
});

export default SettingsPage;
