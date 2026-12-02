import { describe, expect, it } from 'vitest';
import { signTicket, TicketChecker, TICKET_TTL_MS } from './tickets';

const who = { account: '6f1c1f5e-7b8e-4a51-9a52-0d1f3c3b2a10', name: 'Bay_Runner', role: 'tester' as const };

describe('join tickets', () => {
  it('a signed ticket checks once, with the account, name and role in it', () => {
    const t = signTicket('secret-one', who, 1000);
    const checker = new TicketChecker('secret-one');
    expect(checker.check(t, 1001)).toMatchObject({ ...who, exp: 1000 + TICKET_TTL_MS });
    // Single use: a copied ticket can't join a second time.
    expect(checker.check(t, 1002)).toBeNull();
  });

  it('refuses another secret, a tampered body, an expired ticket and junk', () => {
    const t = signTicket('secret-one', who, 1000);
    expect(new TicketChecker('secret-two').check(t, 1001)).toBeNull();
    const [body, mac] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), role: 'owner' })).toString('base64url');
    expect(new TicketChecker('secret-one').check(`${forged}.${mac}`, 1001)).toBeNull();
    expect(new TicketChecker('secret-one').check(t, 1000 + TICKET_TTL_MS)).toBeNull();
    for (const junk of ['', '.', 'abc', 'a.b', `${body}.`]) expect(new TicketChecker('secret-one').check(junk, 1001)).toBeNull();
  });
});
