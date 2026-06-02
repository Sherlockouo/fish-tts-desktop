/**
 * SettingsStore — user-configured API keys and model preferences.
 */
import { makeAutoObservable, runInAction } from 'mobx';
import type { RootStore } from './index';

export class SettingsStore {
  deepSeekApiKeyInput = '';
  deepSeekModel = 'deepseek-v4-pro';
  savedHasDeepSeekKey = false;
  isLoading = false;
  isSaving = false;
  isTesting = false;
  testMessage: string | null = null;
  error: string | null = null;

  constructor(public rootStore: RootStore) {
    makeAutoObservable(this);
    void this.load();
  }

  get hasDeepSeekKey(): boolean {
    return this.savedHasDeepSeekKey;
  }

  async load(): Promise<void> {
    this.isLoading = true;
    this.error = null;
    try {
      const settings = await window.api.getSettings();
      runInAction(() => {
        this.deepSeekModel = settings.deepSeekModel || 'deepseek-v4-pro';
        this.savedHasDeepSeekKey = Boolean(settings.hasDeepSeekKey);
      });
    } catch (error) {
      runInAction(() => {
        this.error = error instanceof Error ? error.message : 'Failed to load settings';
      });
    } finally {
      runInAction(() => {
        this.isLoading = false;
      });
    }
  }

  async save(): Promise<void> {
    this.isSaving = true;
    this.error = null;
    try {
      await window.api.saveSettings({
        deepSeekApiKey: this.deepSeekApiKeyInput.trim() || undefined,
        deepSeekModel: this.deepSeekModel.trim() || 'deepseek-v4-pro',
      });
      runInAction(() => {
        this.savedHasDeepSeekKey = this.savedHasDeepSeekKey || this.deepSeekApiKeyInput.trim().length > 0;
        this.deepSeekApiKeyInput = '';
      });
      this.rootStore.showToast('Settings saved');
    } catch (error) {
      runInAction(() => {
        this.error = error instanceof Error ? error.message : 'Failed to save settings';
      });
    } finally {
      runInAction(() => {
        this.isSaving = false;
      });
    }
  }

  async testDeepSeek(): Promise<void> {
    this.isTesting = true;
    this.testMessage = null;
    this.error = null;
    try {
      await window.api.testDeepSeek({
        deepSeekApiKey: this.deepSeekApiKeyInput.trim() || undefined,
        deepSeekModel: this.deepSeekModel.trim() || 'deepseek-v4-pro',
      });
      runInAction(() => {
        this.testMessage = 'DeepSeek connection ok';
      });
    } catch (error) {
      runInAction(() => {
        this.error = error instanceof Error ? error.message : 'DeepSeek test failed';
      });
    } finally {
      runInAction(() => {
        this.isTesting = false;
      });
    }
  }
}
