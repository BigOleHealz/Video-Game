import { describe, expect, it } from 'vitest';
import { closesIn, voteLine } from './feature-board-panel';

describe('feature board text', () => {
  it('says how long voting has left', () => {
    const now = Date.UTC(2026, 11, 6);
    expect(closesIn(null, now)).toBe('');
    expect(closesIn(now - 1, now)).toBe('Closes today');
    expect(closesIn(now + 86_400_000, now)).toBe('Closes tomorrow');
    expect(closesIn(now + 12.5 * 86_400_000, now)).toBe('Closes in 13 days');
  });

  it('says how many votes are left, or why the viewer cannot vote', () => {
    expect(voteLine({ canVote: true, whyNot: null, votesLeft: 7, votesPerAccount: 10 })).toBe('You have 7 of 10 votes left. A vote comes back when its request ships or closes.');
    expect(voteLine({ canVote: false, whyNot: 'Sign in to vote', votesLeft: 0, votesPerAccount: 10 })).toBe('Sign in to vote');
  });
});

describe('veto window text', () => {
  it('says when an automatic build starts', async () => {
    const { startsIn } = await import('./feature-board-panel');
    const now = Date.UTC(2026, 11, 6);
    expect(startsIn(null, now)).toBe('');
    expect(startsIn(now - 1, now)).toBe('Starting soon');
    expect(startsIn(now + 3_600_000, now)).toBe('Build starts within the hour unless the owner stops it');
    expect(startsIn(now + 5.5 * 3_600_000, now)).toBe('Build starts in 6 h unless the owner stops it');
  });
});
