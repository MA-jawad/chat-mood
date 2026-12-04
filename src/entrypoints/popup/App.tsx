import { useEffect, useState } from 'react';
import { getSettings, updateSettings, watchSettings, type Settings } from '@/lib/settings';

interface ToggleProps {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange(checked: boolean): void;
}

function Toggle({ label, description, checked, disabled, onChange }: ToggleProps) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 py-2">
      <span>
        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{label}</span>
        <span className="block text-xs text-gray-500 dark:text-gray-400">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ' +
          (checked ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-gray-600')
        }
      >
        <span
          className={
            'inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ' +
            (checked ? 'translate-x-4.5' : 'translate-x-0.5')
          }
        />
      </button>
    </label>
  );
}

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    void getSettings().then(setSettings);
    return watchSettings(setSettings);
  }, []);

  const set = (patch: Partial<Settings>) => {
    if (settings) setSettings({ ...settings, ...patch });
    void updateSettings(patch).then(setSettings);
  };

  return (
    <main className="w-72 bg-white p-4 font-sans dark:bg-gray-900">
      <h1 className="mb-1 text-base font-semibold text-gray-900 dark:text-gray-100">Chat Mood</h1>
      <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">Private and on-device. Nothing leaves this laptop.</p>
      <div className="divide-y divide-gray-200 dark:divide-gray-700">
        <Toggle
          label="Show badge"
          description="Show the mood badge at the top of open chats."
          checked={settings?.showBadge ?? true}
          disabled={!settings}
          onChange={(showBadge) => set({ showBadge })}
        />
        <Toggle
          label="Debug mode"
          description="For development. Does nothing yet."
          checked={settings?.debugMode ?? false}
          disabled={!settings}
          onChange={(debugMode) => set({ debugMode })}
        />
      </div>
    </main>
  );
}
