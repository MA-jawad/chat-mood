import { describe, expect, it } from 'vitest';
import { languageTag } from './language';

describe('languageTag', () => {
  it('tags English, Hinglish, Tenglish and mixed conversations', () => {
    expect(languageTag(['Guess what, I got the job offer!', 'Congratulations!'])).toBe('English');
    expect(languageTag(['bhai aaj ka match dekha? kya jeet thi yaar', 'haan yaar maza aa gaya'])).toBe('Hinglish');
    expect(languageTag(['trip chala bagundi ra', 'photos chusa, chala bagunnayi', 'nenu kuda vasta'])).toBe('Tenglish');
    expect(languageTag(['kya hai yaar', 'nenu ra chala'])).toBe('mixed');
    expect(languageTag(['नमस्ते'])).toBe('mixed');
    expect(languageTag([])).toBe('English');
  });
});
