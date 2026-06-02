/**
 * MobX RootStore — Central store orchestration for TTS Workshop
 * §3: Granular reactive state with per-property observability
 */
import { makeAutoObservable, action } from 'mobx';
import { createContext, useContext } from 'react';
import { VoiceStore } from './VoiceStore';
import { HistoryStore } from './HistoryStore';
import { PlaygroundStore } from './PlaygroundStore';
import { TimelineStore } from './TimelineStore';
import { SettingsStore } from './SettingsStore';
import { ScriptStore } from './ScriptStore';

export type AppPage = 'studio' | 'voices' | 'history' | 'settings';

export class RootStore {
  voiceStore: VoiceStore;
  historyStore: HistoryStore;
  playgroundStore: PlaygroundStore;
  timelineStore: TimelineStore;
  settingsStore: SettingsStore;
  scriptStore: ScriptStore;
  commandPaletteOpen = false;
  activePage: AppPage = 'studio';
  theme: 'dark' | 'light' = 'light';
  toast: string | null = null;

  constructor() {
    this.voiceStore = new VoiceStore(this);
    this.historyStore = new HistoryStore(this);
    this.playgroundStore = new PlaygroundStore(this);
    this.timelineStore = new TimelineStore(this);
    this.settingsStore = new SettingsStore(this);
    this.scriptStore = new ScriptStore(this);
    this.theme = (localStorage.getItem('theme') as 'dark' | 'light') || 'light';
    this.applyTheme(this.theme);
    makeAutoObservable(this, {
      setActivePage: action,
      setTheme: action,
      toggleTheme: action,
      openCommandPalette: action,
      closeCommandPalette: action,
      showToast: action,
      clearToast: action,
    });
  }

  setActivePage(page: AppPage): void {
    this.activePage = page;
  }

  openCommandPalette(): void {
    this.commandPaletteOpen = true;
  }

  closeCommandPalette(): void {
    this.commandPaletteOpen = false;
  }

  setTheme(theme: 'dark' | 'light'): void {
    this.theme = theme;
    this.applyTheme(theme);
  }

  toggleTheme(): void {
    this.setTheme(this.theme === 'dark' ? 'light' : 'dark');
  }

  private applyTheme(theme: 'dark' | 'light'): void {
    localStorage.setItem('theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.classList.toggle('light', theme === 'light');
  }

  showToast(message: string): void {
    this.toast = message;
    setTimeout(() => {
      this.clearToast();
    }, 4000);
  }

  clearToast(): void {
    this.toast = null;
  }

  /**
   * §9: Apply delta from sync engine to stores
   */
  applyDelta(_delta: SyncDelta): void {
    // TTS Workshop is local-only, no sync deltas expected
  }
}

export const StoreContext = createContext<RootStore>(null!);

export function useStore(): RootStore {
  const store = useContext(StoreContext);
  if (!store) {
    throw new Error('useStore must be used within StoreContext.Provider');
  }
  return store;
}
