/**
 * Rough language tag for a conversation, for feedback stats only: English, Hinglish (Hindi in
 * Latin letters), Tenglish (Telugu in Latin letters) or mixed. A simple word-list heuristic,
 * not a classifier: good enough to split stats, never shown as a fact.
 */
export type LanguageTag = 'English' | 'Hinglish' | 'Tenglish' | 'mixed';
export const LANGUAGE_TAGS: LanguageTag[] = ['English', 'Hinglish', 'Tenglish', 'mixed'];

// Common romanised words that are rare in English. Kept short and unambiguous.
const HINDI = new Set(
  'hai hain nahi nahin kya kyu kyun yaar bhai kar karo karna mein mai main toh haan acha accha achha kal aaj abhi bahut bohot thoda kuch sab bas chal chalo theek thik ho gaya gayi raha rahi rahe hoon hu tum tujhe mujhe mera meri tera teri apna kaise kab kaha kahan matlab bola bolo dekh dekho samajh pata jaldi baat ghar kaam paisa wala wali bhi nhi'.split(
    ' ',
  ),
);
const TELUGU = new Set(
  'ra ga undi unnadi unna unnav ledu leda emi enti endi ela nenu nuvvu meeru memu manam kada sare cheppu cheppa chesa chesav chey cheyyi chala bagundi bagunnayi vachha vasta velli vellanu ippudu repu ninna inka kuda kooda avunu kaadu ante enduku edo emaina amma nanna akka anna naaku neeku tinnava ayyindi ayyanu matladu choodu chudu chusa'.split(
    ' ',
  ),
);

/** Tag a conversation from its message texts. Scripts other than Latin count as "mixed". */
export function languageTag(texts: readonly string[]): LanguageTag {
  let hindi = 0;
  let telugu = 0;
  let words = 0;
  let otherScript = false;
  for (const text of texts) {
    if (/[ऀ-ॿఀ-౿]/.test(text)) otherScript = true;
    for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) {
      words++;
      if (HINDI.has(w)) hindi++;
      if (TELUGU.has(w)) telugu++;
    }
  }
  if (otherScript) return 'mixed';
  if (!words) return 'English';
  const h = hindi / words;
  const t = telugu / words;
  const MIN = 0.08;
  if (h >= MIN && t >= MIN) return 'mixed';
  if (h >= MIN) return 'Hinglish';
  if (t >= MIN) return 'Tenglish';
  return 'English';
}
