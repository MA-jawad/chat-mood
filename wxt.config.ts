import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  // Never auto-launch a browser. Load .output/<browser>-mv3 manually as an unpacked extension.
  webExt: {
    disabled: true,
  },
  vite: () => ({
    plugins: [tailwindcss()],
    // Chrome supports modulepreload natively; the polyfill would add a fetch() of our own chunks.
    // Without it the bundles contain no network APIs at all (easy to audit: no chat data can leave).
    build: { modulePreload: { polyfill: false } },
  }),
  manifest: {
    name: 'Chat Mood',
    description: 'Private, on-device mood badge for your chats. Nothing leaves your laptop.',
    // Permissions are added only when a phase needs them.
    // storage: settings (Phase 2), cards + session buffer (Phase 3).
    // alarms: idle / deferred analysis timers that survive service-worker restarts (Phase 3).
    // offscreen: hosts Chrome's on-device Prompt API, which service workers can't use (Phase 4).
    permissions: ['storage', 'alarms', 'offscreen'],
    action: {
      default_title: 'Chat Mood',
    },
  },
});
