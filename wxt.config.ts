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
  }),
  manifest: {
    name: 'Chat Mood',
    description: 'Private, on-device mood badge for your chats. Nothing leaves your laptop.',
    // Permissions are added only when a phase needs them.
    // storage: settings (Phase 2), cards + session buffer (Phase 3).
    // alarms: idle / deferred analysis timers that survive service-worker restarts (Phase 3).
    permissions: ['storage', 'alarms'],
    action: {
      default_title: 'Chat Mood',
    },
  },
});
