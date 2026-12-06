// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Badge } from './Badge';
import type { BadgeState } from './view';
import type { Card } from '@/lib/schemas';

afterEach(cleanup);

const NOW = new Date(2026, 11, 5, 12, 0).getTime();
const card: Card = {
  chatId: 'wa:name:abc',
  platform: 'whatsapp',
  contactName: 'Asha Rao',
  emoji: '😊',
  mood: 'warm',
  oneLiner: 'Friendly plans for the weekend.',
  summary: 'You agreed to meet on Sunday.',
  lastMessageId: 'AC01',
  updatedAt: NOW - 5 * 60_000,
};
const placeholder: BadgeState = {
  kind: 'placeholder',
  chatId: 'c',
  messagesSeen: 7,
  lastMessage: { sender: 'them', timestamp: NOW - 60_000 },
  updatedAt: NOW - 120_000,
};

const toggle = () => screen.getByTestId('chat-mood-toggle');

describe('Badge', () => {
  it('loading: shows the reading message and does not expand', () => {
    render(<Badge state={{ kind: 'loading', chatId: 'c' }} theme="light" now={NOW} />);
    expect(screen.getByTestId('chat-mood-badge').dataset.state).toBe('loading');
    expect(screen.getByTestId('chat-mood-oneliner').textContent).toBe('Reading this chat…');
    expect(toggle().getAttribute('aria-expanded')).toBeNull();
    fireEvent.click(toggle());
    expect(screen.queryByTestId('chat-mood-details')).toBeNull();
  });

  it('placeholder: collapsed shows emoji + one-liner', () => {
    render(<Badge state={placeholder} theme="light" now={NOW} />);
    expect(toggle().textContent).toContain('⏳');
    expect(screen.getByTestId('chat-mood-oneliner').textContent).toBe(
      'Not analysed yet · 7 messages seen · last message from them, 1 min ago',
    );
    expect(screen.getByTestId('chat-mood-oneliner').className).toContain('truncate');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('expands on click and collapses on a second click', () => {
    render(<Badge state={{ kind: 'card', card, pendingCount: 0 }} theme="light" now={NOW} />);
    expect(screen.queryByTestId('chat-mood-details')).toBeNull();

    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('chat-mood-mood').textContent).toBe('Warm');
    expect(screen.getByTestId('chat-mood-summary').textContent).toBe(card.summary);
    expect(screen.getByTestId('chat-mood-updated').textContent).toBe('Updated 5 min ago');

    fireEvent.click(toggle());
    expect(screen.queryByTestId('chat-mood-details')).toBeNull();
  });

  it('card with new messages: "N new" chip collapsed, full text expanded', () => {
    render(<Badge state={{ kind: 'card', card, pendingCount: 3 }} theme="light" now={NOW} />);
    expect(screen.getByTestId('chat-mood-pending-chip').textContent).toBe('3 new');
    fireEvent.click(toggle());
    expect(screen.getByTestId('chat-mood-pending').textContent).toBe('3 new since last analysis');
  });

  it('card without new messages: no chip', () => {
    render(<Badge state={{ kind: 'card', card, pendingCount: 0 }} theme="light" now={NOW} />);
    expect(screen.queryByTestId('chat-mood-pending-chip')).toBeNull();
  });

  it('low confidence shows a subtle "?"; open loop and Re-analyse in the expanded view', async () => {
    let clicks = 0;
    render(
      <Badge
        state={{ kind: 'card', card: { ...card, confidence: 'low', openLoop: 'exam results on Friday' }, pendingCount: 0 }}
        theme="light"
        now={NOW}
        onReanalyse={() => clicks++}
      />,
    );
    expect(screen.getByTestId('chat-mood-low-confidence').textContent).toBe('?');
    fireEvent.click(toggle());
    expect(screen.getByTestId('chat-mood-open-loop').textContent).toBe('Follow up: exam results on Friday');
    fireEvent.click(screen.getByTestId('chat-mood-reanalyse'));
    expect(clicks).toBe(1);
    expect(screen.getByTestId('chat-mood-details')).toBeTruthy(); // clicking the button doesn't collapse
  });

  it('no "?" or open loop for confident cards without one', () => {
    render(<Badge state={{ kind: 'card', card, pendingCount: 0 }} theme="light" now={NOW} onReanalyse={() => undefined} />);
    expect(screen.queryByTestId('chat-mood-low-confidence')).toBeNull();
    fireEvent.click(toggle());
    expect(screen.queryByTestId('chat-mood-open-loop')).toBeNull();
  });

  it('analysing: 🧠 Analysing…, no Re-analyse while running', () => {
    render(<Badge state={{ kind: 'card', card, pendingCount: 0, analysing: true }} theme="light" now={NOW} onReanalyse={() => undefined} />);
    expect(screen.getByTestId('chat-mood-oneliner').textContent).toBe('Analysing…');
    fireEvent.click(toggle());
    expect(screen.queryByTestId('chat-mood-reanalyse')).toBeNull();
  });

  it('clicking the expanded details also collapses', () => {
    render(<Badge state={placeholder} theme="light" now={NOW} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId('chat-mood-summary'));
    expect(screen.queryByTestId('chat-mood-details')).toBeNull();
  });

  it('👍 sends a rating without a correction and says thanks', () => {
    const calls: unknown[][] = [];
    render(<Badge state={{ kind: 'card', card, pendingCount: 0 }} theme="light" now={NOW} onFeedback={(...a) => calls.push(a)} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId('chat-mood-thumbs-up'));
    expect(calls).toEqual([['up', null]]);
    expect(screen.getByTestId('chat-mood-feedback-thanks')).toBeTruthy();
    expect(screen.getByTestId('chat-mood-details')).toBeTruthy(); // stays open
  });

  it('👎 opens an inline form: correct mood, one-liner wrong, optional corrected one-liner', () => {
    const calls: unknown[][] = [];
    render(<Badge state={{ kind: 'card', card: { ...card, mood: 'sad' }, pendingCount: 0 }} theme="light" now={NOW} onFeedback={(...a) => calls.push(a)} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId('chat-mood-thumbs-down'));
    const mood = screen.getByTestId('chat-mood-feedback-mood') as HTMLSelectElement;
    expect(mood.value).toBe('sad'); // preselected to the card's mood
    fireEvent.change(mood, { target: { value: 'stressed' } });
    expect(screen.queryByTestId('chat-mood-feedback-oneliner')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-mood-feedback-oneliner-wrong'));
    fireEvent.change(screen.getByTestId('chat-mood-feedback-oneliner'), { target: { value: ' Asha was stressed about work. ' } });
    fireEvent.click(screen.getByTestId('chat-mood-feedback-send'));
    expect(calls).toEqual([['down', { mood: 'stressed', oneLinerWrong: true, oneLiner: 'Asha was stressed about work.' }]]);
    expect(screen.queryByTestId('chat-mood-feedback-form')).toBeNull();
  });

  it('keeps typing in the feedback form away from the page', () => {
    render(<Badge state={{ kind: 'card', card, pendingCount: 0 }} theme="light" now={NOW} onFeedback={() => undefined} />);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId('chat-mood-thumbs-down'));
    let reached = 0;
    const onKey = () => reached++;
    document.addEventListener('keydown', onKey);
    fireEvent.keyDown(screen.getByTestId('chat-mood-feedback-mood'), { key: 'a' });
    document.removeEventListener('keydown', onKey);
    expect(reached).toBe(0);
  });

  it('shows my rating as pressed and hides rating while analysing', () => {
    const { rerender } = render(
      <Badge state={{ kind: 'card', card: { ...card, rating: 'up' }, pendingCount: 0 }} theme="light" now={NOW} onFeedback={() => undefined} />,
    );
    fireEvent.click(toggle());
    expect(screen.getByTestId('chat-mood-thumbs-up').getAttribute('aria-pressed')).toBe('true');
    rerender(<Badge state={{ kind: 'card', card, pendingCount: 0, analysing: true }} theme="light" now={NOW} onFeedback={() => undefined} />);
    expect(screen.queryByTestId('chat-mood-thumbs-up')).toBeNull();
  });

  it('error: shows the message with a warning and does not expand', () => {
    render(<Badge state={{ kind: 'error', chatId: 'c', message: "Can't read this chat." }} theme="light" now={NOW} />);
    expect(screen.getByTestId('chat-mood-badge').dataset.state).toBe('error');
    expect(toggle().textContent).toContain('⚠️');
    expect(screen.getByTestId('chat-mood-oneliner').textContent).toBe("Can't read this chat.");
    fireEvent.click(toggle());
    expect(screen.queryByTestId('chat-mood-details')).toBeNull();
  });

  it('applies the dark theme', () => {
    render(<Badge state={placeholder} theme="dark" now={NOW} />);
    const root = screen.getByTestId('chat-mood-badge');
    expect(root.dataset.theme).toBe('dark');
    expect(root.className).toContain('dark');
  });

  it('re-renders "X ago" with a new now', () => {
    const { rerender } = render(<Badge state={placeholder} theme="light" now={NOW} />);
    rerender(<Badge state={placeholder} theme="light" now={NOW + 10 * 60_000} />);
    expect(screen.getByTestId('chat-mood-oneliner').textContent).toContain('11 min ago');
  });
});
