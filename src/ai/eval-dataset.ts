/**
 * Built-in evaluation set: 20 SYNTHETIC conversations (invented people and groups, no real chats):
 * 16 one-to-one chats covering happy, sad, angry, stressed, affectionate and neutral, plus 4 group
 * chats, in English, Hinglish and Tenglish. Each has the mood we expect (the other person's, or the
 * group's overall vibe) at the end of the conversation.
 */
import type { AnalyzerInput } from '@/analysis/analyzer';
import type { Message } from '@/lib/schemas';
import { splitSessions } from '@/lib/sessions';
import type { Mood } from './moods';

export type EvalLanguage = 'English' | 'Hinglish' | 'Tenglish';

export interface LineFlags {
  mentionsMe?: boolean;
  quotesMe?: boolean;
}

/**
 * [who, text, minutes after the start, flags]. who: "me", "them" (the contact, one-to-one chats),
 * or a member's name (group chats).
 */
export type EvalLine = [string, string, number, LineFlags?];

export interface EvalCase {
  id: string;
  language: EvalLanguage;
  expected: Mood;
  /** Contact name, or the group's name. */
  contactName: string;
  group?: boolean;
  /** Something is waiting for me (a question or @mention): the model should return an openLoop. */
  expectOpenLoop?: boolean;
  lines: EvalLine[];
}

export const EVAL_CASES: EvalCase[] = [
  {
    id: 'en-happy',
    language: 'English',
    expected: 'happy',
    contactName: 'Maya',
    lines: [
      ['them', 'Guess what, I got the job offer!!', 0],
      ['me', 'No way, congratulations!! You totally deserved it', 1],
      ['them', 'Thank you so much, I am so happy right now 😄', 2],
      ['them', 'Celebration dinner on me this weekend', 3],
      ['me', "I'm in!", 4],
    ],
  },
  {
    id: 'hi-happy',
    language: 'Hinglish',
    expected: 'happy',
    contactName: 'Rohit',
    lines: [
      ['them', 'bhai aaj ka match dekha? kya jeet thi yaar', 0],
      ['me', 'haan yaar last over mein toh maza aa gaya', 2],
      ['them', 'mood ekdum mast hai aaj 😂', 3],
      ['them', 'chal weekend pe party karte hai', 4],
      ['me', 'pakka 🎉', 5],
    ],
  },
  {
    id: 'te-happy',
    language: 'Tenglish',
    expected: 'happy',
    contactName: 'Keerthi',
    lines: [
      ['them', 'trip chala bagundi ra, Goa super ga undi', 0],
      ['me', 'photos chusa, chala bagunnayi!', 1],
      ['them', 'thank you ra, chala happy ga unna 😊', 2],
      ['them', 'next time nuvvu kuda raavali', 3],
    ],
  },
  {
    id: 'en-sad',
    language: 'English',
    expected: 'sad',
    contactName: 'Leo',
    lines: [
      ['them', 'We had to put Bruno down this morning', 0],
      ['me', "Oh no, I'm so sorry Leo", 2],
      ['them', "The house feels so empty. I can't stop crying", 3],
      ['me', "He was the best boy. I'm here if you want to talk", 5],
      ['them', 'thanks. just really sad today', 7],
    ],
  },
  {
    id: 'hi-sad',
    language: 'Hinglish',
    expected: 'sad',
    contactName: 'Neha',
    lines: [
      ['them', 'yaar aaj bahut akela feel ho raha hai', 0],
      ['them', 'ghar ki bahut yaad aa rahi hai, mummy papa se mile 6 mahine ho gaye', 1],
      ['me', 'arre, Diwali pe toh ja rahi hai na?', 4],
      ['them', 'pata nahi, chutti nahi mil rahi 😔', 5],
      ['them', 'kuch accha nahi lag raha', 6],
    ],
  },
  {
    id: 'te-sad',
    language: 'Tenglish',
    expected: 'sad',
    contactName: 'Sai',
    lines: [
      ['them', 'exam fail ayyanu ra', 0],
      ['me', 'ayyo, em kaadu ra, next attempt lo clear chestav', 2],
      ['them', 'intlo cheppalante bhayam ga undi, chala badha ga undi 😢', 3],
      ['them', 'antha waste aipoyindi anipistundi', 4],
    ],
  },
  {
    id: 'en-angry',
    language: 'English',
    expected: 'angry',
    contactName: 'Priya',
    lines: [
      ['them', 'Did you seriously tell everyone about my breakup??', 0],
      ['me', 'I only told Sam, I thought he knew', 3],
      ['them', 'That was NOT yours to share. I trusted you', 4],
      ['them', "I'm so angry right now. Don't text me", 5],
    ],
  },
  {
    id: 'hi-angry',
    language: 'Hinglish',
    expected: 'angry',
    contactName: 'Arjun',
    lines: [
      ['them', 'tune phir se meri bike bina puche le li?', 0],
      ['me', 'bas 10 min ke liye li thi yaar', 2],
      ['them', 'aur petrol bhi khatam kar diya! hadd hai yaar', 3],
      ['them', 'bahut gussa aa raha hai, aage se haath mat lagana 😡', 4],
    ],
  },
  {
    id: 'te-angry',
    language: 'Tenglish',
    expected: 'angry',
    contactName: 'Divya',
    lines: [
      ['them', 'nuvvu cheppakunda party ki vellipoyava?', 0],
      ['me', 'sorry, last minute plan ayyindi', 2],
      ['them', 'prathi sari ide cheptav. naaku chala kopam ga undi', 3],
      ['them', 'inka matladaku naatho 😠', 4],
    ],
  },
  {
    id: 'en-stressed',
    language: 'English',
    expected: 'stressed',
    contactName: 'Tom',
    lines: [
      ['them', 'The client moved the deadline to tomorrow morning', 0],
      ['them', "I still have half the deck to do and I haven't slept properly in days", 1],
      ['me', 'Ugh, that is brutal. Want me to review the slides tonight?', 3],
      ['them', "Maybe. I'm completely overwhelmed, can't think straight", 4],
    ],
  },
  {
    id: 'hi-stressed',
    language: 'Hinglish',
    expected: 'stressed',
    contactName: 'Ananya',
    lines: [
      ['them', 'kal interview hai aur kuch bhi revise nahi hua', 0],
      ['them', 'bahut tension ho rahi hai yaar, neend bhi nahi aa rahi', 1],
      ['me', 'tu ho jayegi, basics strong hai tere', 3],
      ['them', 'pata nahi, bahut pressure hai ghar se bhi', 4],
    ],
  },
  {
    id: 'te-stressed',
    language: 'Tenglish',
    expected: 'stressed',
    contactName: 'Vamsi',
    lines: [
      ['them', 'project submission repu ra, inka code complete avvaledu', 0],
      ['them', 'chala tension ga undi, manager kuda pressure pedthunnadu', 1],
      ['me', 'nenu help chesta, emi pending undi?', 3],
      ['them', 'antha pending ey ra 😩 night antha kurchovali', 4],
    ],
  },
  {
    id: 'en-affectionate',
    language: 'English',
    expected: 'affectionate',
    contactName: 'Sam',
    lines: [
      ['them', 'Miss you already ❤️', 0],
      ['me', 'Miss you more. Only 3 more days', 1],
      ['them', "Can't wait to hug you. Love you so much", 2],
      ['me', 'Love you too 😘', 3],
    ],
  },
  {
    id: 'hi-affectionate',
    language: 'Hinglish',
    expected: 'affectionate',
    contactName: 'Mummy',
    lines: [
      ['them', 'beta khana kha liya?', 0],
      ['me', 'haan mummy, abhi khaya', 5],
      ['them', 'apna dhyan rakhna, bahut yaad aati hai tumhari ❤️', 6],
      ['them', 'jaldi ghar aana, tumhare liye laddoo banaungi', 7],
    ],
  },
  {
    id: 'te-neutral',
    language: 'Tenglish',
    expected: 'neutral',
    contactName: 'Ramesh',
    lines: [
      ['them', 'meeting 5 ki marchindi', 0],
      ['me', 'ok, room same ey na?', 2],
      ['them', 'avunu, 3rd floor', 3],
      ['me', 'sare', 4],
    ],
  },
  {
    id: 'en-neutral',
    language: 'English',
    expected: 'neutral',
    contactName: 'Grace',
    lines: [
      ['them', 'Can you send me the invoice from last month?', 0],
      ['me', 'Sure, attaching it now', 4],
      ['me', '[media]', 5],
      ['them', 'Got it, thanks', 9],
    ],
  },
  // ---- Group chats ----
  {
    id: 'grp-en-question',
    language: 'English',
    expected: 'busy',
    contactName: 'Product Team',
    group: true,
    expectOpenLoop: true,
    lines: [
      ['Lena', 'Release is moved to Thursday, QA found two blockers', 0],
      ['Omar', 'On it, fixing the login one now', 2],
      ['Lena', 'Thanks. Still need the release notes', 5],
      ['Lena', '@Me can you send the release notes draft by 6?', 6, { mentionsMe: true }],
      ['Omar', 'Pushed the fix, running tests', 12],
    ],
  },
  {
    id: 'grp-hi-excited',
    language: 'Hinglish',
    expected: 'excited',
    contactName: 'College Gang',
    group: true,
    lines: [
      ['Aman', 'reunion fix ho gaya bhai, 20 tareek ko!!', 0],
      ['Sneha', 'omg finally 😍 sab aa rahe ho na?', 1],
      ['Me', 'main pakka aa raha hoon', 3],
      ['Aman', 'venue bhi book kar diya, DJ bhi hoga 🎉', 4],
      ['Sneha', 'kya baat hai, wait nahi ho raha', 5],
    ],
  },
  {
    id: 'grp-te-tense',
    language: 'Tenglish',
    expected: 'tense',
    contactName: 'Family',
    group: true,
    lines: [
      ['Lakshmi', 'function ki evaru ostunnaro inka cheppaledu', 0],
      ['Ravi Teja', 'nenu already cheppanu, meere chudaledu', 2],
      ['Lakshmi', 'prathi sari last minute lo ne cheptaru, naaku tension ga undi', 3],
      ['Ravi Teja', 'enduku antha gattiga matladutunnav', 5],
      ['Lakshmi', 'sare, meeru chusukondi', 6],
    ],
  },
  {
    id: 'grp-en-sad',
    language: 'English',
    expected: 'sad',
    contactName: 'School Friends',
    group: true,
    lines: [
      ['Nikhil', "Guys, Sara's dad passed away this morning", 0],
      ['Fatima', "Oh no, that's heartbreaking 💔", 1],
      ['Me', 'So sorry to hear this. Sara, we are all with you', 3],
      ['Sara', 'Thank you all. It still does not feel real', 6],
      ['Nikhil', 'Funeral is tomorrow at 11, I will share the address', 8],
    ],
  },
];

const EVAL_START = new Date(2026, 11, 4, 20, 0).getTime();

export function evalInput(c: EvalCase): AnalyzerInput {
  const messages: Message[] = c.lines.map(([who, text, minutes, flags], i) => {
    const me = who.toLowerCase() === 'me';
    return {
      id: `${c.id}-${i}`,
      chatId: `eval:${c.id}`,
      platform: 'whatsapp',
      sender: me ? 'me' : 'them',
      text,
      timestamp: EVAL_START + minutes * 60_000,
      senderName: me ? null : who === 'them' ? c.contactName : who,
      ...(flags?.mentionsMe ? { mentionsMe: true } : {}),
      ...(flags?.quotesMe ? { quotesMe: true } : {}),
    };
  });
  return {
    contactName: c.contactName,
    previousCard: null,
    sessions: splitSessions(messages, 3 * 60 * 60_000),
    isGroup: !!c.group,
  };
}
