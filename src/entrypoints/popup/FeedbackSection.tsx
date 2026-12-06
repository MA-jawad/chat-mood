/**
 * Popup "Stats": this tester's 👍/👎 ratings (from the local feedback database), and
 * "Export feedback (JSON)": the anonymised records, to send to the developer.
 */
import { useEffect, useState } from 'react';
import { MOOD_EMOJI, type Mood } from '@/ai/moods';
import { buildFeedbackExport, feedbackFileName, listFeedback, type FeedbackRecord } from '@/lib/feedback';
import { feedbackStats, pct, type Bucket } from '@/lib/feedback-stats';

function Rows({ title, buckets, label }: { title: string; buckets: Bucket[]; label?: (key: string) => string }) {
  if (!buckets.length) return null;
  return (
    <div className="mt-2">
      <div className="text-[11px] font-semibold text-gray-700 dark:text-gray-300">{title}</div>
      <ul>
        {buckets.map((b) => (
          <li key={b.key} className="flex justify-between text-[11px] text-gray-600 dark:text-gray-400">
            <span>{label ? label(b.key) : b.key}</span>
            <span className="tabular-nums">
              {b.ratings} · 👍 {pct(b.upRate)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FeedbackSection({ button }: { button: string }) {
  const [records, setRecords] = useState<FeedbackRecord[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void listFeedback().then(setRecords);
  }, []);

  const exportFeedback = async () => {
    const data = await buildFeedbackExport(browser.runtime.getManifest().version);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); // in the popup, not on any chat page
    a.href = url;
    a.download = feedbackFileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote(`Exported ${data.records.length} ratings (anonymised).`);
  };

  const stats = records ? feedbackStats(records) : null;
  return (
    <section className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700" data-testid="feedback-section">
      <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Stats</h2>
      {!stats || stats.overall.ratings === 0 ? (
        <p className="py-1 text-xs text-gray-500 dark:text-gray-400">No ratings yet. Rate cards with 👍/👎 in the expanded badge.</p>
      ) : (
        <>
          <p className="text-xs text-gray-700 dark:text-gray-300" data-testid="feedback-overall">
            {stats.overall.ratings} rating{stats.overall.ratings === 1 ? '' : 's'} · 👍 {pct(stats.overall.upRate)} · mood right{' '}
            {pct(stats.overall.moodAccuracy)}
          </p>
          <Rows title="By mood" buckets={stats.byMood} label={(k) => `${MOOD_EMOJI[k as Mood] ?? ''} ${k}`} />
          <Rows title="By language" buckets={stats.byLanguage} />
          <Rows title="By chat type" buckets={stats.byChatType} />
        </>
      )}
      <button type="button" className={button + ' mt-2'} disabled={!records?.length} onClick={() => void exportFeedback()}>
        Export feedback (JSON)
      </button>
      {note && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{note}</p>}
    </section>
  );
}
