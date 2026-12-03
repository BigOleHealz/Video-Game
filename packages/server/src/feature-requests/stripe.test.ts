import { describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import { MemoryStore } from '../accounts/store';
import { FeatureRequestService } from './service';
import { readStripeEvent, StripePayments, verifyStripeSignature } from './stripe';
import type { FrPayment } from './store';

const SECRET = 'whsec_test_secret';
const NOW = 1_800_000_000_000;

/** A webhook body and its header, signed by Stripe's own library. */
function signed(event: unknown, at = NOW, secret = SECRET) {
  const payload = JSON.stringify(event);
  const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret, timestamp: Math.floor(at / 1000) });
  return { raw: Buffer.from(payload), headers: { 'stripe-signature': header } };
}

const completed = (session: string, extra: Record<string, unknown> = {}) => ({
  id: `evt_${session}`, type: 'checkout.session.completed',
  data: { object: { id: session, payment_status: 'paid', payment_intent: `pi_${session}`, amount_total: 1500, ...extra } },
});

/** A Stripe client stand-in that records calls. */
function fakeClient() {
  const calls: { kind: string; params: Record<string, unknown>; options?: Record<string, unknown> }[] = [];
  const client = {
    checkout: {
      sessions: {
        create: async (params: Record<string, unknown>, options: Record<string, unknown>) => {
          calls.push({ kind: 'checkout', params, options });
          return { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' };
        },
        retrieve: async (id: string) => ({ id, payment_intent: 'pi_from_session' }),
      },
    },
    refunds: {
      create: async (params: Record<string, unknown>, options: Record<string, unknown>) => {
        calls.push({ kind: 'refund', params, options });
        return { id: 're_1' };
      },
    },
  };
  return { client, calls };
}

describe('Stripe payments', () => {
  it('checks webhook signatures exactly as Stripe signs them, within five minutes', () => {
    const { raw, headers } = signed({ id: 'evt_1' });
    expect(verifyStripeSignature(raw, headers['stripe-signature'], SECRET, NOW)).toBe(true);
    expect(verifyStripeSignature(raw, headers['stripe-signature'], SECRET, NOW + 299_000)).toBe(true);
    expect(verifyStripeSignature(raw, headers['stripe-signature'], SECRET, NOW + 301_000)).toBe(false);
    expect(verifyStripeSignature(raw, headers['stripe-signature'], 'whsec_other', NOW)).toBe(false);
    expect(verifyStripeSignature(Buffer.from('{"id":"evt_2"}'), headers['stripe-signature'], SECRET, NOW)).toBe(false);
    expect(verifyStripeSignature(raw, undefined, SECRET, NOW)).toBe(false);
    expect(verifyStripeSignature(raw, 't=abc,v1=00', SECRET, NOW)).toBe(false);
  });

  it('reads the four events it handles and ignores the rest', () => {
    expect(readStripeEvent(completed('cs_1') as never)).toEqual({ id: 'evt_cs_1', type: 'paid', sessionId: 'cs_1', paymentIntent: 'pi_cs_1', amountCents: 1500 });
    expect(readStripeEvent(completed('cs_2', { payment_status: 'unpaid' }) as never).type).toBe('ignored');
    expect(readStripeEvent({ id: 'e', type: 'checkout.session.expired', data: { object: { id: 'cs_3' } } })).toEqual({ id: 'e', type: 'expired', sessionId: 'cs_3' });
    expect(readStripeEvent({ id: 'e', type: 'charge.refunded', data: { object: { payment_intent: 'pi_9' } } })).toEqual({ id: 'e', type: 'refunded', paymentIntent: 'pi_9' });
    expect(readStripeEvent({ id: 'e', type: 'charge.dispute.created', data: { object: { payment_intent: { id: 'pi_8' } } } })).toEqual({ id: 'e', type: 'disputed', paymentIntent: 'pi_8' });
    expect(readStripeEvent({ id: 'e', type: 'customer.created', data: { object: {} } }).type).toBe('ignored');
  });

  it('creates a card-only Checkout Session with an inline price, metadata, expiry and an idempotency key', async () => {
    const { client, calls } = fakeClient();
    const stripe = new StripePayments({ secretKey: 'sk_test_x', webhookSecret: SECRET, client: client as never, now: () => NOW });
    expect(stripe.name).toBe('stripe (test)');
    const out = await stripe.createCheckout({ paymentId: 'pay_1', requestId: 'req_1', requestNumber: 4, accountId: 'acc_1', title: 'Fishing pier', amountCents: 1500, currency: 'usd', successUrl: 'https://game/?fr=req_1', cancelUrl: 'https://game/?fr=req_1', serverBase: 'https://server' });
    expect(out).toEqual({ sessionId: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    const { params, options } = calls[0]!;
    expect(params).toMatchObject({
      mode: 'payment', allowed_payment_method_types: ['card'], client_reference_id: 'req_1', success_url: 'https://game/?fr=req_1',
      metadata: { request_id: 'req_1', payment_id: 'pay_1', account_id: 'acc_1' }, expires_at: NOW / 1000 + 1800,
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: 1500, product_data: { name: 'Feature request #4: Fishing pier' } } }],
    });
    expect(params.automatic_tax).toBeUndefined();
    expect(options).toEqual({ idempotencyKey: 'checkout-pay_1' });
  });

  it('refunds by payment intent, finding it from the session if needed, idempotently per payment', async () => {
    const { client, calls } = fakeClient();
    const stripe = new StripePayments({ secretKey: 'sk_live_x', webhookSecret: SECRET, client: client as never });
    expect(stripe.name).toBe('stripe (live)');
    const payment = { id: 'pay_1', requestId: 'req_1', paymentIntent: null, sessionId: 'cs_1' } as FrPayment;
    expect(await stripe.refund(payment)).toBe('re_1');
    expect(calls[0]).toMatchObject({ kind: 'refund', params: { payment_intent: 'pi_from_session' }, options: { idempotencyKey: 'refund-pay_1' } });
  });

  it('marks a request paid from a signed webhook, once, and rejects a forged one', async () => {
    const { client } = fakeClient();
    const stripe = new StripePayments({ secretKey: 'sk_test_x', webhookSecret: SECRET, client: client as never, now: () => NOW });
    const store = new MemoryStore();
    const fr = new FeatureRequestService({ store: store.featureRequests(), accounts: { account: (id) => store.account(id) }, payments: stripe, now: () => NOW, log: () => {} });
    const player = await store.accountForGoogle('dev:p', NOW);
    await store.setUsername(player.id, 'Player1', NOW);
    const owner = await store.accountForGoogle('dev:o', NOW);
    await store.setRole(owner.id, 'owner', 'test', NOW);
    const r = await fr.submit((await store.account(player.id))!, { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish.' });
    await fr.idle();
    await fr.approve((await store.account(owner.id))!, r.id, { spec: 'A fishing pier on Harbor Key.', tier: 'medium' });
    await fr.checkout((await store.account(player.id))!, r.id, true, { returnTo: 'https://game', serverBase: 'https://server' });
    expect(() => stripe.parseWebhook(Buffer.from(JSON.stringify(completed('cs_test_1'))), { 'stripe-signature': 't=1,v1=00' })).toThrow();
    const { raw, headers } = signed(completed('cs_test_1'));
    await fr.applyPaymentEvent(stripe.parseWebhook(raw, headers));
    await fr.applyPaymentEvent(stripe.parseWebhook(raw, headers));
    expect((await store.featureRequests().get(r.id))?.status).toBe('queued');
    expect((await store.featureRequests().paymentsFor(r.id))[0]).toMatchObject({ status: 'paid', paymentIntent: 'pi_cs_test_1', sessionId: 'cs_test_1' });
  });
});
