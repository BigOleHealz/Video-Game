import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryStore, type Account } from '../accounts/store';
import { FakeBuildRunner } from './builds';
import { FeatureRequestService } from './service';
import { validPreviewUrl } from './setup';
import { FakeTriage } from './triage';

const DAY = 86_400_000;
const SPEC = 'A wooden pier on Harbor Key where you can sit at the end and fish with a rod. Acceptance: it works in Free Roam.';

/** The shared preview (docs/FEATURE-REQUESTS.md, Part 2, FR9) with fake builds that "deploy" it. */
function setup(previewUrl: string | null = 'https://preview.example') {
  let now = Date.UTC(2026, 11, 6, 12);
  const store = new MemoryStore();
  const builds = new FakeBuildRunner(1, () => true, true);
  const fr = new FeatureRequestService({
    store: store.featureRequests(),
    accounts: { account: (id) => store.account(id), progress: (id) => store.progress(id), activePlayers: (a, b, c) => store.activePlayers(a, b, c) },
    triage: new FakeTriage(),
    builds,
    previewUrl,
    config: { board: true },
    now: () => now,
    log: () => {},
  });
  const account = async (opts: { ageDays?: number; owner?: boolean } = {}): Promise<Account> => {
    const a = await store.accountForGoogle(`dev:${randomUUID()}`, now - (opts.ageDays ?? 30) * DAY);
    await store.setUsername(a.id, `p${randomUUID().slice(0, 8)}`, now);
    if (opts.owner) await store.setRole(a.id, 'owner', 'test', now);
    await store.saveProgress(a.id, { cash: 0, kills: 0, deaths: 0, secondsPlayed: 5 * 3600, unlocks: [], version: 0 }, now);
    return (await store.account(a.id))!;
  };
  /** The owner's own request: opened for voting, approved (free), built. */
  const built = async (owner: Account, title = 'Fishing pier') => {
    const r = await fr.submit(owner, { title, body: 'A pier on Harbor Key where you can fish with a rod.', location: '' });
    await fr.idle();
    await fr.openVoting(owner, r.id, { publicTitle: `A ${title.toLowerCase()}`, publicSummary: 'A wooden pier on Harbor Key for fishing.' });
    await fr.approve(owner, r.id, { spec: SPEC, tier: 'small' });
    await fr.idle();
    await new Promise((res) => setTimeout(res, 20));
    await fr.idle();
    return r.id;
  };
  const get = async (id: string) => (await store.featureRequests().get(id))!;
  return { fr, store, account, built, get, advance: (ms: number) => { now += ms; } };
}

describe('shared preview', () => {
  it('puts a built request on the preview, shows Try it on the board, and takes thumbs from eligible players', async () => {
    const t = setup();
    const owner = await t.account({ owner: true });
    const id = await t.built(owner);
    expect(await t.get(id)).toMatchObject({ status: 'built', previewUrl: 'https://preview.example' });
    const player = await t.account();
    const item = (await t.fr.board(player, 'building')).items.find((i) => i.id === id)!;
    expect(item.preview).toMatchObject({ url: 'https://preview.example', up: 0, down: 0, mine: null });
    expect((await t.fr.board(null, 'building')).items[0]!.preview).toMatchObject({ mine: null });
    expect(await t.fr.react(player, id, true)).toMatchObject({ up: 1, down: 0, mine: true });
    expect(await t.fr.react(player, id, false)).toMatchObject({ up: 0, down: 1, mine: false });
    expect(await t.fr.react(await t.account(), id, true)).toMatchObject({ up: 1, down: 1, mine: true });
    expect(await t.fr.react(player, id, null)).toMatchObject({ up: 1, down: 0, mine: null });
    await expect(t.fr.react(player, id, 'yes')).rejects.toMatchObject({ status: 400 });
    await expect(t.fr.react(await t.account({ ageDays: 1 }), id, true)).rejects.toMatchObject({ status: 403 });
    expect((await t.fr.adminList(owner)).requests.find((r) => r.id === id)!.preview).toMatchObject({ up: 1, down: 0 });
  });

  it('holds one preview at a time, and a shipped request comes off it', async () => {
    const t = setup();
    const owner = await t.account({ owner: true });
    const first = await t.built(owner, 'Fishing pier');
    const second = await t.built(owner, 'Rowing boats');
    expect((await t.get(first)).previewUrl).toBeNull();
    expect((await t.get(second)).previewUrl).toBe('https://preview.example');
    const player = await t.account();
    await expect(t.fr.react(player, first, true)).rejects.toMatchObject({ status: 409 });
    expect((await t.store.featureRequests().events(first)).at(-1)?.note).toMatch(/Off the preview: #\d+ took it/);
    await t.fr.ship(owner, second);
    expect((await t.get(second)).previewUrl).toBeNull();
    expect((await t.fr.board(player, 'shipped')).items[0]!.preview).toBeNull();
  });

  it('gives no preview without FR_PREVIEW_URL, and accepts only https (or localhost) URLs', async () => {
    const t = setup(null);
    const owner = await t.account({ owner: true });
    const id = await t.built(owner);
    expect(await t.get(id)).toMatchObject({ status: 'built', previewUrl: null });
    expect(validPreviewUrl('https://preview.onrender.com')).toBe(true);
    expect(validPreviewUrl('http://localhost:5174')).toBe(true);
    expect(validPreviewUrl('http://preview.example')).toBe(false);
    expect(validPreviewUrl('https://user:pw@preview.example')).toBe(false);
    expect(validPreviewUrl('javascript:alert(1)')).toBe(false);
    expect(validPreviewUrl('not a url')).toBe(false);
  });
});
