import { describe, expect, it } from 'vitest';
import { inboxLabel } from './account-panel';
import { ago } from './feature-inbox-panel';

describe('feature inbox', () => {
  it('says how long ago a message came', () => {
    const now = 1_800_000_000_000;
    expect(ago(now - 5_000, now)).toBe('just now');
    expect(ago(now + 5_000, now)).toBe('just now');
    expect(ago(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(ago(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(ago(now - 30 * 3_600_000, now)).toBe('yesterday');
    expect(ago(now - 3 * 86_400_000, now)).toBe('3 days ago');
  });

  it('shows the unread count on the account box link', () => {
    expect(inboxLabel(0)).toBe('Inbox');
    expect(inboxLabel(3)).toBe('Inbox (3)');
    expect(inboxLabel(250)).toBe('Inbox (99+)');
  });
});
