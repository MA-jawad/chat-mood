/**
 * The fixed mood vocabulary the model must choose from, and the emoji for each.
 * The model never picks emojis: they come from this map, so the badge stays consistent.
 */
export const MOODS = [
  'happy',
  'excited',
  'affectionate',
  'grateful',
  'casual',
  'neutral',
  'busy',
  'worried',
  'sad',
  'stressed',
  'upset',
  'angry',
  'tense',
] as const;
export type Mood = (typeof MOODS)[number];

export const MOOD_EMOJI: Record<Mood, string> = {
  happy: '😊',
  excited: '🤩',
  affectionate: '🥰',
  grateful: '🙏',
  casual: '🙂',
  neutral: '😐',
  busy: '🏃',
  worried: '😟',
  sad: '😢',
  stressed: '😫',
  upset: '😞',
  angry: '😠',
  tense: '😬',
};

export const CONFIDENCES = ['low', 'medium', 'high'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/**
 * Moods close enough that a mix-up is a near miss rather than a wrong answer
 * (used by the eval page's lenient score).
 */
export const MOOD_FAMILY: Record<Mood, string> = {
  happy: 'positive',
  excited: 'positive',
  affectionate: 'warm',
  grateful: 'warm',
  casual: 'calm',
  neutral: 'calm',
  busy: 'calm',
  worried: 'anxious',
  stressed: 'anxious',
  sad: 'low',
  upset: 'low',
  angry: 'conflict',
  tense: 'conflict',
};
