import { describe, expect, it } from 'vitest';
import type { FrPlayerView } from '@game/shared';
import { costLine, statusDetail } from './feature-requests-panel';

const prices = [{ tier: 'small' as const, priceCents: 500 }, { tier: 'medium' as const, priceCents: 1500 }, { tier: 'large' as const, priceCents: 4000 }];

const request = (over: Partial<FrPlayerView>): FrPlayerView => ({
  id: 'r1', number: 1, title: 'Jukebox', body: 'A jukebox in the bar that plays radio stations', location: '', status: 'review',
  summary: null, tier: null, priceCents: null, free: false, rejectReason: null, refunded: false, paid: false, votes: 0, createdAt: 0, updatedAt: 0, ...over,
});

describe('feature request panel text', () => {
  it('says what a request costs for each kind of account', () => {
    expect(costLine({ freeLeft: null, freePerMonth: null, paid: true, prices })).toBe('Your requests are free.');
    expect(costLine({ freeLeft: 0, freePerMonth: 0, paid: true, prices })).toBe('Paid requests cost $5 to $40, priced after review.');
    expect(costLine({ freeLeft: 3, freePerMonth: 5, paid: true, prices })).toBe('Free: 3 of 5 left this month. After that, paid requests cost $5 to $40, priced after review.');
    expect(costLine({ freeLeft: 0, freePerMonth: 0, paid: false, prices })).toMatch(/^Paid requests open soon/);
  });

  it('tells the player what happens next at each status', () => {
    expect(statusDetail(request({ status: 'awaiting_payment', priceCents: 1500 }), true)).toBe('Approved for $15. It’s built once you pay.');
    expect(statusDetail(request({ status: 'awaiting_payment', priceCents: 1500 }), false)).toBe('Approved for $15. Payments open soon.');
    expect(statusDetail(request({ status: 'queued', free: true }), true)).toMatch(/free/);
    expect(statusDetail(request({ status: 'queued', paid: true }), true)).toMatch(/^Paid/);
    expect(statusDetail(request({ status: 'failed', refunded: true }), true)).toMatch(/refunded/);
    expect(statusDetail(request({ status: 'failed' }), true)).not.toMatch(/refunded/);
    expect(statusDetail(request({ status: 'rejected', rejectReason: 'Real brand' }), true)).toBe('');
    expect(statusDetail(request({ status: 'voting', votes: 1 }), true)).toMatch(/^On the feature board with 1 vote\./);
    expect(statusDetail(request({ status: 'closed', votes: 3 }), true)).toMatch(/closed with 3 votes/);
  });
});
