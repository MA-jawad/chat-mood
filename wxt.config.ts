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
    build: {
      modulePreload: { polyfill: false },
      // ASCII-only output: non-ASCII characters in strings, templates and regexes become \u
      // escapes. Chrome rejects files containing Unicode noncharacters (e.g. U+FFFF, which the
      // minifier folded from Dexie's String.fromCharCode(65535)) as "not UTF-8 encoded".
      // Vite 8 minifies with Rolldown/oxc, so this is Rolldown's `charset` (esbuild isn't used).
      rolldownOptions: { output: { charset: 'ascii' } },
    },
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
