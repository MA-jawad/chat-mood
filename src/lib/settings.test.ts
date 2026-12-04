import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DEFAULT_SETTINGS, getSettings, normalizeSettings, updateSettings, watchSettings } from './settings';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('settings', () => {
  it('defaults to badge on, debug off', async () => {
    expect(DEFAULT_SETTINGS).toEqual({ showBadge: true, debugMode: false });
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists updates in chrome.storage.local', async () => {
    await updateSettings({ showBadge: false });
    expect(await getSettings()).toEqual({ showBadge: false, debugMode: false });
    expect(await fakeBrowser.storage.local.get('settings')).toEqual({ settings: { showBadge: false, debugMode: false } });
  });

  it('notifies watchers', async () => {
    const cb = vi.fn();
    const unwatch = watchSettings(cb);
    await updateSettings({ debugMode: true });
    expect(cb).toHaveBeenCalledWith({ showBadge: true, debugMode: true });
    unwatch();
  });

  it('ignores invalid stored values', () => {
    expect(normalizeSettings({ showBadge: 'yes', debugMode: true, extra: 1 })).toEqual({ showBadge: true, debugMode: true });
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});
