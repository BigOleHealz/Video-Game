import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { AddressCounter, clientAddress, MessageBudget } from './net-limits';

const req = (xff: string | undefined, socket = '10.0.0.9'): IncomingMessage => ({ headers: xff === undefined ? {} : { 'x-forwarded-for': xff }, socket: { remoteAddress: socket } }) as unknown as IncomingMessage;

describe('clientAddress', () => {
  it('reads the entry its trusted proxies added, not one the client wrote in front', () => {
    // The client sent "6.6.6.6"; one proxy appended the address it saw.
    expect(clientAddress(req('6.6.6.6, 1.2.3.4'), 1)).toBe('1.2.3.4');
    expect(clientAddress(req('6.6.6.6, 1.2.3.4, 10.1.1.1'), 2)).toBe('1.2.3.4');
  });

  it('keeps the old leftmost reading when no hop count is configured', () => {
    expect(clientAddress(req('1.2.3.4, 10.1.1.1'))).toBe('1.2.3.4');
  });

  it('falls back to the socket address with no header, or with hops 0', () => {
    expect(clientAddress(req(undefined), 1)).toBe('10.0.0.9');
    expect(clientAddress(req('6.6.6.6'), 0)).toBe('10.0.0.9');
  });

  it('takes the nearest entry when there are fewer entries than proxies', () => {
    expect(clientAddress(req('1.2.3.4'), 3)).toBe('1.2.3.4');
  });
});

describe('AddressCounter', () => {
  it('caps sockets per address and frees a slot on release', () => {
    const c = new AddressCounter(2);
    expect(c.take('a')).toBe(true);
    expect(c.take('a')).toBe(true);
    expect(c.take('a')).toBe(false);
    expect(c.take('b')).toBe(true);
    c.release('a');
    expect(c.take('a')).toBe(true);
    c.release('a');
    c.release('a');
    expect(c.count('a')).toBe(0);
  });
});

describe('MessageBudget', () => {
  it('allows a burst, then refills at its rate', () => {
    const b = new MessageBudget(100, 10, 0);
    for (let i = 0; i < 10; i++) expect(b.spend(0)).toBe(true);
    expect(b.spend(0)).toBe(false);
    // 50 ms at 100/s: five more.
    for (let i = 0; i < 5; i++) expect(b.spend(50)).toBe(true);
    expect(b.spend(50)).toBe(false);
  });

  it('never runs dry for a client sending inputs at the tick rate, slow frames included', () => {
    const b = new MessageBudget(100, 300, 0);
    let t = 0;
    for (let frame = 0; frame < 10_000; frame++) {
      // A 250 ms frame every 50 frames sends 8 at once; otherwise one per 33 ms.
      const slow = frame % 50 === 0;
      t += slow ? 250 : 1000 / 30;
      for (let i = 0; i < (slow ? 8 : 1) + 1; i++) expect(b.spend(t)).toBe(true);
    }
  });
});
