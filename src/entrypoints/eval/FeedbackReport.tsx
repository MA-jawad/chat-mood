/**
 * Eval page: import testers' feedback files (chat-mood-feedback-*.json) and show combined stats:
 * mood accuracy per mood, a confusion table (predicted → what the tester said), and splits by
 * language, chat type and prompt version. Files are read locally; nothing is uploaded.
 */
import { useState } from 'react';
import { parseFeedbackExport, type FeedbackExport } from '@/lib/feedback-schema';
import { feedbackStats, pct, type Bucket } from '@/lib/feedback-stats';

const cell = 'px-2 py-1';

function BucketTable({ title, buckets }: { title: string; buckets: Bucket[] }) {
  return (
    <div>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <table className="mt-1 border-collapse text-left">
        <thead>
          <tr className="border-b border-gray-300 dark:border-gray-600">
            {['', 'Ratings', 'Mood right', '👍 rate'].map((h) => (
              <th key={h} className={cell}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key} className="border-b border-gray-200 dark:border-gray-700">
              <td className={cell}>{b.key}</td>
              <td className={cell + ' tabular-nums'}>{b.ratings}</td>
              <td className={cell + ' tabular-nums'}>{pct(b.moodAccuracy)}</td>
              <td className={cell + ' tabular-nums'}>{pct(b.upRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FeedbackReport() {
  const [files, setFiles] = useState<{ name: string; data: FeedbackExport }[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);

  const onFiles = async (list: FileList | null) => {
    if (!list) return;
    const ok: { name: string; data: FeedbackExport }[] = [];
    const bad: string[] = [];
    for (const file of Array.from(list)) {
      try {
        const data = parseFeedbackExport(JSON.parse(await file.text()));
        if (data) ok.push({ name: file.name, data });
        else bad.push(file.name);
      } catch {
        bad.push(file.name);
      }
    }
    setFiles(ok);
    setRejected(bad);
  };

  const records = files.flatMap((f) => f.data.records);
  const testers = new Set(files.map((f) => f.data.testerId)).size;
  const stats = feedbackStats(records);

  return (
    <section className="mt-10 border-t border-gray-300 pt-6 dark:border-gray-600" data-testid="feedback-report">
      <h2 className="text-lg font-semibold">Tester feedback</h2>
      <p className="mt-1 text-gray-600 dark:text-gray-400">
        Import one or more <code>chat-mood-feedback-*.json</code> files exported by testers. They are read in this page only.
      </p>
      <label className="mt-3 inline-block cursor-pointer rounded-md border border-gray-300 px-3 py-1.5 dark:border-gray-600">
        Import feedback files
        <input type="file" accept=".json,application/json" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
      </label>
      {rejected.length > 0 && (
        <p className="mt-2 text-red-700 dark:text-red-300">Not a Chat Mood feedback file: {rejected.join(', ')}</p>
      )}

      {records.length > 0 && (
        <>
          <p className="mt-3 text-base" data-testid="feedback-combined">
            <span className="font-semibold">
              {records.length} ratings from {testers} tester{testers === 1 ? '' : 's'}
            </span>{' '}
            ({files.length} file{files.length === 1 ? '' : 's'}) · mood right {pct(stats.overall.moodAccuracy)} · 👍{' '}
            {pct(stats.overall.upRate)}
          </p>

          <div className="flex flex-wrap gap-x-10">
            <BucketTable title="Accuracy per mood (predicted)" buckets={stats.byMood} />
            <BucketTable title="Per language" buckets={stats.byLanguage} />
            <BucketTable title="Per chat type" buckets={stats.byChatType} />
            <BucketTable title="Per prompt version" buckets={stats.byPromptVersion} />
            <BucketTable title="Per analyzer" buckets={stats.byAnalyzer} />
          </div>

          <h3 className="mt-6 font-semibold">Mood confusion (rows: predicted, columns: what the tester said)</h3>
          <div className="overflow-x-auto">
            <table className="mt-1 border-collapse text-center text-xs" data-testid="feedback-confusion">
              <thead>
                <tr>
                  <th className={cell} />
                  {stats.moods.map((m) => (
                    <th key={m} className={cell + ' font-semibold'}>
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.moods
                  .filter((p) => stats.confusion[p])
                  .map((p) => (
                    <tr key={p} className="border-t border-gray-200 dark:border-gray-700">
                      <th className={cell + ' text-left font-semibold'}>{p}</th>
                      {stats.moods.map((t) => {
                        const n = stats.confusion[p]?.[t] ?? 0;
                        return (
                          <td
                            key={t}
                            className={
                              cell +
                              ' tabular-nums ' +
                              (n ? (p === t ? 'bg-emerald-100 dark:bg-emerald-900' : 'bg-red-50 dark:bg-red-950') : 'text-gray-300 dark:text-gray-600')
                            }
                          >
                            {n || '·'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
