import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_SETTINGS, getSettings, normalizeSettings, updateSettings, watchSettings } from './settings';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('settings', () => {
  it('defaults: badge on, read history on, groups on, no names, debug off', async () => {
    expect(DEFAULT_SETTINGS).toEqual({ showBadge: true, readHistory: true, includeGroups: true, myNames: '', myLids: [], saveConversations: false, debugMode: false });
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists updates in chrome.storage.local', async () => {
    await updateSettings({ showBadge: false });
    expect(await getSettings()).toEqual({ ...DEFAULT_SETTINGS, showBadge: false });
    expect(await fakeBrowser.storage.local.get('settings')).toEqual({ settings: { ...DEFAULT_SETTINGS, showBadge: false } });
  });

  it('notifies watchers', async () => {
    const cb = vi.fn();
    const unwatch = watchSettings(cb);
    await updateSettings({ debugMode: true });
    expect(cb).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, debugMode: true });
    unwatch();
  });

  it('ignores invalid stored values', () => {
    expect(normalizeSettings({ showBadge: 'yes', debugMode: true, extra: 1 })).toEqual({ ...DEFAULT_SETTINGS, debugMode: true });
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});
