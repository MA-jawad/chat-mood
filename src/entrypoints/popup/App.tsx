import { useEffect, useState } from 'react';
import { CardCache } from '@/lib/card-store';
import { buildDebugExport, exportFileName } from '@/lib/export';
import { formatDateTime } from '@/lib/format';
import type { ToBackground } from '@/lib/protocol';
import type { StoredCard } from '@/lib/schemas';
import { getSettings, updateSettings, watchSettings, type Settings } from '@/lib/settings';
import { AiSection } from './AiSection';
import { FeedbackSection } from './FeedbackSection';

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

/** "My names" for @mention detection in groups. Saved when the field loses focus or on Enter. */
function MyNamesField({
  value,
  lids,
  disabled,
  onSave,
  onForgetLids,
}: {
  value: string;
  lids: number;
  disabled: boolean;
  onSave(value: string): void;
  onForgetLids(): void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    if (draft.trim() !== value) onSave(draft.trim());
  };
  return (
    <label className="block py-2">
      <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">Your name in group @mentions</span>
      <span className="block text-xs text-gray-500 dark:text-gray-400">
        How others' @mentions of you appear, comma-separated (e.g. your name, your number). Stays on this device.
      </span>
      <input
        type="text"
        data-testid="my-names"
        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-xs dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        value={draft}
        maxLength={200}
        disabled={disabled}
        placeholder="e.g. Sam, +91 90000 00000"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
        }}
      />
      {lids > 0 && (
        <span className="mt-1 flex items-center justify-between text-[10px] text-gray-500 dark:text-gray-400" data-testid="my-lids">
          Recognises your mentions by WhatsApp id too ({lids} learned).
          <button type="button" className="underline" disabled={disabled} onClick={onForgetLids}>
            Forget
          </button>
        </span>
      )}
    </label>
  );
}

function CardList({ cards }: { cards: StoredCard[] }) {
  if (!cards.length) {
    return <p className="py-2 text-xs text-gray-500 dark:text-gray-400">No cards yet. Open a chat on WhatsApp Web.</p>;
  }
  return (
    <ul className="max-h-56 overflow-y-auto py-1" data-testid="card-list">
      {cards.map(({ card, analyzer }) => (
        <li key={card.chatId} className="flex items-start gap-2 py-1.5">
          <span className="text-lg leading-6">{card.emoji}</span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{card.contactName}</span>
              <span className="shrink-0 text-[10px] text-gray-500 dark:text-gray-400">{formatDateTime(card.updatedAt)}</span>
            </span>
            <span className="block truncate text-xs text-gray-600 dark:text-gray-300" title={card.oneLiner}>
              {card.oneLiner}
            </span>
            <span className="block text-[10px] text-gray-400">{analyzer === 'stub' ? 'stub heuristics' : 'on-device AI'}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const button =
  'w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-100 dark:hover:bg-gray-800';

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [cards, setCards] = useState<StoredCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void getSettings().then(setSettings);
    const unwatch = watchSettings(setSettings);
    const cache = new CardCache();
    const refresh = () => setCards(cache.list());
    void cache.load().then(refresh);
    const unsubscribe = cache.subscribe(refresh);
    return () => {
      unwatch();
      unsubscribe();
      cache.dispose();
    };
  }, []);

  const set = (patch: Partial<Settings>) => {
    if (settings) setSettings({ ...settings, ...patch });
    void updateSettings(patch).then(setSettings);
  };

  const exportDebug = async () => {
    setBusy(true);
    try {
      const data = await buildDebugExport();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); // in the popup, not on any chat page
      a.href = url;
      a.download = exportFileName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote(`Exported ${data.cards.length} cards, ${data.debugMessages.length} debug messages.`);
    } finally {
      setBusy(false);
    }
  };

  const deleteAll = async () => {
    if (!confirm('Delete all Chat Mood data on this device?\n\nCards, buffered messages, feedback, debug data and settings will be erased. This cannot be undone.')) return;
    setBusy(true);
    try {
      const msg: ToBackground = { type: 'deleteAllData' };
      await browser.runtime.sendMessage(msg);
      setNote('All Chat Mood data deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="w-80 bg-white p-4 font-sans dark:bg-gray-900">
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
          label="Read history on first open"
          description="The first time a chat without a card opens, scroll up briefly to read recent history, then scroll back."
          checked={settings?.readHistory ?? true}
          disabled={!settings}
          onChange={(readHistory) => set({ readHistory })}
        />
        <Toggle
          label="Include group chats"
          description="Show the badge and analyse group chats too (newest 80 messages, at most every 5 min; no history scrolling)."
          checked={settings?.includeGroups ?? true}
          disabled={!settings}
          onChange={(includeGroups) => set({ includeGroups })}
        />
        {(settings?.includeGroups ?? true) && (
          <MyNamesField
            value={settings?.myNames ?? ''}
            lids={settings?.myLids.length ?? 0}
            disabled={!settings}
            onSave={(myNames) => set({ myNames })}
            onForgetLids={() => set({ myLids: [] })}
          />
        )}
        <Toggle
          label="Save anonymised conversation with feedback (for training)"
          description="When you rate a card, also keep the analysed messages with names replaced (Me, Person1…) and numbers, emails and links masked. On this device until you export it."
          checked={settings?.saveConversations ?? false}
          disabled={!settings}
          onChange={(saveConversations) => set({ saveConversations })}
        />
        <Toggle
          label="Debug mode"
          description="Also save raw messages on this device (IndexedDB) for evaluation."
          checked={settings?.debugMode ?? false}
          disabled={!settings}
          onChange={(debugMode) => set({ debugMode })}
        />
      </div>

      <AiSection cards={cards} />

      <FeedbackSection button={button} />

      <h2 className="mt-3 text-sm font-semibold text-gray-900 dark:text-gray-100">Saved cards</h2>
      <CardList cards={cards} />

      <div className="mt-3 space-y-2 border-t border-gray-200 pt-3 dark:border-gray-700">
        <button type="button" className={button} disabled={busy} onClick={() => void exportDebug()}>
          Export debug data (JSON)
        </button>
        <button
          type="button"
          className={button + ' border-red-300 text-red-700 dark:border-red-800 dark:text-red-300'}
          disabled={busy}
          onClick={() => void deleteAll()}
        >
          Delete all Chat Mood data
        </button>
        {note && <p className="text-xs text-gray-500 dark:text-gray-400">{note}</p>}
      </div>
    </main>
  );
}
