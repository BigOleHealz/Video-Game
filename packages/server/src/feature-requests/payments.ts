import { randomUUID } from 'node:crypto';
import type { FrPayment, FrPledge } from './store';

export interface CheckoutInput {
  paymentId: string;
  requestId: string;
  requestNumber: number;
  accountId: string;
  title: string;
  amountCents: number;
  currency: string;
  /** Where the payer returns after paying or cancelling (the home screen). */
  successUrl: string;
  cancelUrl: string;
  /** This server's own base URL, for providers whose checkout page we serve (the fake). */
  serverBase: string;
}

/** A pledge's card-saving checkout (FR10): nothing is charged now; the card is charged off-session if the request ships. */
export interface PledgeSetupInput {
  pledgeId: string;
  requestId: string;
  requestNumber: number;
  accountId: string;
  title: string;
  amountCents: number;
  currency: string;
  /** The account's provider customer from an earlier pledge, to reuse. */
  customerId: string | null;
  successUrl: string;
  cancelUrl: string;
  serverBase: string;
}

/** The result of charging a saved card. `pending`: the provider will say by webhook. */
export interface PledgeCharge {
  status: 'charged' | 'failed' | 'pending';
  paymentIntent: string | null;
  reason: string;
}

/** What a webhook said, after its signature checked out. */
export type PaymentEvent =
  | { id: string; type: 'paid'; sessionId: string; paymentIntent: string | null; amountCents: number }
  | { id: string; type: 'expired'; sessionId: string }
  | { id: string; type: 'refunded'; paymentIntent: string }
  | { id: string; type: 'disputed'; paymentIntent: string }
  | { id: string; type: 'pledge_saved'; sessionId: string; customerId: string; paymentMethod: string }
  | { id: string; type: 'pledge_charged'; paymentIntent: string; pledgeId: string | null }
  | { id: string; type: 'pledge_failed'; paymentIntent: string; pledgeId: string | null; reason: string }
  | { id: string; type: 'ignored' };

/** A payment provider (docs/FEATURE-REQUESTS.md, "Payment"). Stripe in production (stripe.ts); the fake in dev and tests. */
export interface Payments {
  readonly name: string;
  /** Starts a hosted checkout for one payment: the provider's session id and the URL to send the payer to. */
  createCheckout(input: CheckoutInput): Promise<{ sessionId: string; url: string }>;
  /** Refunds a paid payment in full; the provider's refund id. Safe to call twice (idempotent per payment). */
  refund(payment: FrPayment): Promise<string>;
  /** Checks a webhook's signature and reads it. Throws when the signature is wrong or stale. */
  parseWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): PaymentEvent;
  /** Pledges (FR10): a checkout that saves a card for later. Missing: the provider can't take pledges. */
  createPledgeSetup?(input: PledgeSetupInput): Promise<{ sessionId: string; url: string }>;
  /** Charges a pledge's saved card off-session, idempotent per pledge. */
  chargePledge?(pledge: FrPledge): Promise<PledgeCharge>;
}

/**
 * Dev and tests (FR_FAKE_PAYMENTS=1, refused alongside GOOGLE_CLIENT_ID): checkout is a page on this server with Pay
 * and Cancel (http.ts), and paying goes through the same code as Stripe's webhook.
 */
export class FakePayments implements Payments {
  readonly name = 'fake';
  readonly refunds: string[] = [];
  /** Open fake sessions: where to send the payer back. */
  readonly sessions = new Map<string, { successUrl: string; cancelUrl: string; amountCents: number; title: string; kind: 'pay' | 'setup' }>();
  /** Pledges charged, and pledge ids whose next charge is declined (tests). */
  readonly charges: string[] = [];
  readonly decline = new Set<string>();

  async createCheckout(input: CheckoutInput): Promise<{ sessionId: string; url: string }> {
    const sessionId = `fake_cs_${randomUUID()}`;
    this.sessions.set(sessionId, { successUrl: input.successUrl, cancelUrl: input.cancelUrl, amountCents: input.amountCents, title: input.title, kind: 'pay' });
    return { sessionId, url: `${input.serverBase}/api/fr/dev/checkout?session=${encodeURIComponent(sessionId)}` };
  }

  async createPledgeSetup(input: PledgeSetupInput): Promise<{ sessionId: string; url: string }> {
    const sessionId = `fake_cs_setup_${randomUUID()}`;
    this.sessions.set(sessionId, { successUrl: input.successUrl, cancelUrl: input.cancelUrl, amountCents: input.amountCents, title: input.title, kind: 'setup' });
    return { sessionId, url: `${input.serverBase}/api/fr/dev/checkout?session=${encodeURIComponent(sessionId)}` };
  }

  async chargePledge(pledge: FrPledge): Promise<PledgeCharge> {
    const paymentIntent = `fake_pi_pledge_${pledge.id}`;
    if (this.decline.delete(pledge.id)) return { status: 'failed', paymentIntent, reason: 'Your card was declined.' };
    this.charges.push(pledge.id);
    return { status: 'charged', paymentIntent, reason: '' };
  }

  async refund(payment: FrPayment): Promise<string> {
    this.refunds.push(payment.id);
    return `fake_re_${payment.id}`;
  }

  parseWebhook(): PaymentEvent {
    throw new Error('the fake provider has no webhook');
  }
}
