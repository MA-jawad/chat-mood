import { describe, expect, it } from 'vitest';
import { FeedbackExport, FEEDBACK_FORMAT, parseFeedbackExport, type FeedbackRecord } from './feedback';
import { feedbackStats, trueMood } from './feedback-stats';

const rec = (over: Partial<FeedbackRecord> & { mood?: string }): FeedbackRecord => ({
  at: 1,
  rating: 'up',
  correction: null,
  chatType: '1:1',
  language: 'English',
  analyzer: 'gemini-nano',
  model: 'Gemini Nano · Chrome 148',
  promptVersion: '4b.1',
  card: { mood: over.mood ?? 'happy', emoji: '😊', oneLiner: 'x', summary: 'y', openLoop: null, confidence: 'high', madeAt: 0 },
  conversation: null,
  ...over,
});

describe('feedback stats', () => {
  const records = [
    rec({ mood: 'happy' }),
    rec({ mood: 'happy', rating: 'down', correction: { mood: 'excited', oneLinerWrong: false } }),
    rec({ mood: 'sad', rating: 'down', correction: { mood: 'sad', oneLinerWrong: true, oneLiner: 'better' }, language: 'Tenglish' }),
    rec({ mood: 'angry', chatType: 'group', language: 'Hinglish', promptVersion: null, analyzer: 'stub' }),
  ];

  it('true mood: card mood for 👍, corrected mood for 👎', () => {
    expect(records.map(trueMood)).toEqual(['happy', 'excited', 'sad', 'angry']);
  });

  it('computes 👍 rate and mood accuracy overall and per mood, language, chat type and prompt version', () => {
    const s = feedbackStats(records);
    expect(s.overall).toMatchObject({ ratings: 4, up: 2, upRate: 0.5, moodAccuracy: 0.75 });
    expect(s.byMood.find((b) => b.key === 'happy')).toMatchObject({ ratings: 2, up: 1, moodAccuracy: 0.5 });
    expect(s.byLanguage.map((b) => b.key)).toEqual(['English', 'Hinglish', 'Tenglish']);
    expect(s.byChatType.find((b) => b.key === 'group')).toMatchObject({ ratings: 1, upRate: 1 });
    expect(s.byPromptVersion.map((b) => [b.key, b.ratings])).toEqual([
      ['4b.1', 3],
      ['none (stub)', 1],
    ]);
    expect(s.confusion).toEqual({ happy: { happy: 1, excited: 1 }, sad: { sad: 1 }, angry: { angry: 1 } });
    expect(s.moods).toEqual(['angry', 'excited', 'happy', 'sad']);
  });

  it('parses only valid feedback files', () => {
    const file: FeedbackExport = { format: FEEDBACK_FORMAT, exportedAt: 'now', testerId: 't', extensionVersion: '0.5.0', records };
    expect(parseFeedbackExport(JSON.parse(JSON.stringify(file)))?.records).toHaveLength(4);
    expect(parseFeedbackExport({ format: 'something-else', records: [] })).toBeNull();
  });
});
