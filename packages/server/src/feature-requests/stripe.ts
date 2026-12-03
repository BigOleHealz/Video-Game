import { createHmac, timingSafeEqual } from 'node:crypto';
import type Stripe from 'stripe';
import type { CheckoutInput, PaymentEvent, Payments } from './payments';
import type { FrPayment } from './store';

/** How old a webhook signature may be (Stripe's own default). */
const TOLERANCE_S = 300;
/** Checkout sessions expire after Stripe's minimum, 30 minutes; the request stays payable. */
const SESSION_MINUTES = 30;

/**
 * Checks a `Stripe-Signature` header (`t=<unix seconds>,v1=<hex>[,v1=...]`): HMAC-SHA256 of `<t>.<raw body>` with the
 * endpoint's signing secret, within the tolerance. The same scheme Stripe's library checks (stripe.test.ts proves it
 * against the library's own test header).
 */
export function verifyStripeSignature(raw: Buffer, header: string | undefined, secret: string, nowMs: number): boolean {
  if (!header) return false;
  let t = -1;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2);
    if (k === 't' && v) t = Number(v);
    if (k === 'v1' && v) signatures.push(v);
  }
  if (!Number.isFinite(t) || t < 0 || !signatures.length) return false;
  if (Math.abs(nowMs / 1000 - t) > TOLERANCE_S) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(raw).digest();
  return signatures.some((s) => {
    const given = Buffer.from(s, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Reads a checked Stripe event into what the service acts on. Anything else is ignored. */
export function readStripeEvent(event: { id: string; type: string; data: { object: Record<string, unknown> } }): PaymentEvent {
  const o = event.data.object;
  const intent = (v: unknown): string | null => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : null);
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (o.payment_status !== 'paid' || typeof o.id !== 'string') return { id: event.id, type: 'ignored' };
      return { id: event.id, type: 'paid', sessionId: o.id, paymentIntent: intent(o.payment_intent), amountCents: Number(o.amount_total) || 0 };
    case 'checkout.session.expired':
      return typeof o.id === 'string' ? { id: event.id, type: 'expired', sessionId: o.id } : { id: event.id, type: 'ignored' };
    case 'charge.refunded': {
      const pi = intent(o.payment_intent);
      return pi ? { id: event.id, type: 'refunded', paymentIntent: pi } : { id: event.id, type: 'ignored' };
    }
    case 'charge.dispute.created': {
      const pi = intent(o.payment_intent);
      return pi ? { id: event.id, type: 'disputed', paymentIntent: pi } : { id: event.id, type: 'ignored' };
    }
    default:
      return { id: event.id, type: 'ignored' };
  }
}

export interface StripePaymentsOptions {
  secretKey: string;
  webhookSecret: string;
  /** Stripe Tax (FR_STRIPE_AUTOMATIC_TAX=1), once the owner has registered where needed. */
  automaticTax?: boolean | undefined;
  /** For tests: a client stand-in. */
  client?: Pick<Stripe, 'checkout' | 'refunds'>;
  now?: () => number;
}

/** Stripe Checkout (hosted page), signed webhooks and refunds. Card payments only, so no delayed payment methods. */
export class StripePayments implements Payments {
  readonly name: string;
  private client: Pick<Stripe, 'checkout' | 'refunds'> | undefined;
  private readonly now: () => number;

  constructor(private readonly options: StripePaymentsOptions) {
    this.name = options.secretKey.startsWith('sk_live_') ? 'stripe (live)' : 'stripe (test)';
    this.client = options.client;
    this.now = options.now ?? Date.now;
  }

  /** The library loads on first use, so a server that never takes a payment doesn't pay for it. */
  private async stripe(): Promise<Pick<Stripe, 'checkout' | 'refunds'>> {
    this.client ??= new (await import('stripe')).default(this.options.secretKey, { maxNetworkRetries: 2, timeout: 20_000 });
    return this.client;
  }

  async createCheckout(input: CheckoutInput): Promise<{ sessionId: string; url: string }> {
    const stripe = await this.stripe();
    const metadata = { request_id: input.requestId, payment_id: input.paymentId, account_id: input.accountId };
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        line_items: [{ quantity: 1, price_data: { currency: input.currency, unit_amount: input.amountCents, product_data: { name: `Feature request #${input.requestNumber}: ${input.title}`.slice(0, 250) } } }],
        allowed_payment_method_types: ['card'],
        client_reference_id: input.requestId,
        metadata,
        payment_intent_data: { metadata },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        expires_at: Math.floor(this.now() / 1000) + SESSION_MINUTES * 60,
        ...(this.options.automaticTax ? { automatic_tax: { enabled: true }, billing_address_collection: 'required' as const } : {}),
      },
      { idempotencyKey: `checkout-${input.paymentId}` },
    );
    if (!session.url) throw new Error('Stripe returned no checkout URL');
    return { sessionId: session.id, url: session.url };
  }

  async refund(payment: FrPayment): Promise<string> {
    const stripe = await this.stripe();
    let intent = payment.paymentIntent;
    if (!intent && payment.sessionId) {
      const session = await stripe.checkout.sessions.retrieve(payment.sessionId);
      intent = typeof session.payment_intent === 'string' ? session.payment_intent : (session.payment_intent?.id ?? null);
    }
    if (!intent) throw new Error(`payment ${payment.id} has no payment intent to refund`);
    const refund = await stripe.refunds.create({ payment_intent: intent, metadata: { payment_id: payment.id, request_id: payment.requestId } }, { idempotencyKey: `refund-${payment.id}` });
    return refund.id;
  }

  parseWebhook(raw: Buffer, headers: Record<string, string | string[] | undefined>): PaymentEvent {
    const header = headers['stripe-signature'];
    if (!verifyStripeSignature(raw, Array.isArray(header) ? header[0] : header, this.options.webhookSecret, this.now())) throw new Error('bad Stripe signature');
    const event = JSON.parse(raw.toString('utf8')) as { id?: unknown; type?: unknown; data?: { object?: unknown } };
    if (typeof event.id !== 'string' || typeof event.type !== 'string' || !event.data?.object || typeof event.data.object !== 'object') throw new Error('not a Stripe event');
    return readStripeEvent(event as { id: string; type: string; data: { object: Record<string, unknown> } });
  }
}
