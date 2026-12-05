import { describe, expect, it } from 'vitest';
import type { Message } from '@/lib/schemas';
import { MOODS } from './moods';
import { buildUserPrompt, formatMessage, initialPrompts, ModelOutput, parseModelOutput, RESPONSE_SCHEMA, SYSTEM_PROMPT } from './prompt';

const T = new Date(2026, 11, 4, 9, 5).getTime();
const m = (text: string, sender: Message['sender'] = 'them'): Message => ({
  id: 'x',
  chatId: 'c',
  platform: 'whatsapp',
  sender,
  text,
  timestamp: T,
});

describe('prompt', () => {
  it('formats one line per message with time and Me / contact name', () => {
    expect(formatMessage(m('hi'), 'Asha')).toBe('[09:05] Asha: hi');
    expect(formatMessage(m('ok', 'me'), 'Asha')).toBe('[09:05] Me: ok');
    expect(formatMessage(m('line one\n\nline two'), 'Asha')).toBe('[09:05] Asha: line one / line two');
    expect(formatMessage(m('a'.repeat(1000)), 'Asha').length).toBeLessThan(430);
  });

  it('builds the user prompt with previous summary, omissions and the transcript', () => {
    const text = buildUserPrompt({
      contactName: 'Asha',
      previousSummary: null,
      omitted: 3,
      sessions: [{ startedAt: T, endedAt: T, messages: [m('[media]')] }],
    });
    expect(text).toBe(
      [
        'Contact: Asha',
        'Previous summary (earlier conversations, context only): none',
        '(3 older messages left out)',
        'Messages, oldest first:',
        '--- new conversation, 04/12/2026 ---',
        '[09:05] Asha: [media]',
        '',
        "Describe Asha's mood and the tone at the end of the most recent conversation. Reply with JSON only.",
      ].join('\n'),
    );
  });

  it('system prompt covers the brief', () => {
    for (const phrase of ['"Me"', 'END of the most recent conversation', 'Hinglish', 'Tenglish', 'always write in English', 'Never invent', '"neutral" with confidence "low"', '[media]']) {
      expect(SYSTEM_PROMPT).toContain(phrase);
    }
    for (const mood of MOODS) expect(SYSTEM_PROMPT).toContain(mood);
  });

  it('has 3 synthetic few-shots whose answers satisfy the schema', () => {
    const prompts = initialPrompts();
    expect(prompts.map((p) => p.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    for (const p of prompts.filter((p) => p.role === 'assistant')) {
      const parsed = ModelOutput.parse(JSON.parse(p.content));
      expect(parsed.oneLiner.length).toBeLessThanOrEqual(90);
      expect(parsed.summary.length).toBeLessThanOrEqual(400);
    }
    const users = prompts.filter((p) => p.role === 'user').map((p) => p.content);
    expect(users[0]).toContain('bahut tension'); // Hinglish
    expect(users[1]).toContain('cheptav'); // Tenglish
    expect(users[2]).toContain('got it, thanks'); // English
  });

  it('JSON schema restricts mood and confidence', () => {
    expect(RESPONSE_SCHEMA.properties.mood.enum).toEqual([...MOODS]);
    expect(RESPONSE_SCHEMA.required).not.toContain('openLoop');
  });

  it('parses model output strictly', () => {
    const good = { mood: 'sad', oneLiner: 'x', summary: 'y', confidence: 'medium' };
    expect(parseModelOutput(JSON.stringify(good))).toEqual({ ...good, openLoop: null });
    expect(parseModelOutput('```json\n' + JSON.stringify(good) + '\n```')?.mood).toBe('sad');
    expect(parseModelOutput(JSON.stringify({ ...good, mood: 'meh' }))).toBeNull();
    expect(parseModelOutput(JSON.stringify({ ...good, oneLiner: '  ' }))).toBeNull();
    expect(parseModelOutput('{"mood":')).toBeNull();
  });
});
