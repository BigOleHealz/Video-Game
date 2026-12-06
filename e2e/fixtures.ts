import { test as base, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Every spec imports `test` and `expect` from here instead of '@playwright/test' (the rest is re-exported unchanged).
// The difference: whatever browser contexts and extra browsers a test opened are closed when it ends, pass or fail.
//
// Specs open their players with `browser.newContext()`, and most closed them on their last line. When a test failed
// before that line, its pages stayed open for the rest of the runner's life: still in the room (the next spec's player
// count was off) and still software-rendering on the runner's four cores, which slowed every later spec's clients
// until their own waits ran out. One failure turned into several.
export * from '@playwright/test';

// Players who share a machine. e2e players all run on one runner, rendering in software. A page that has joined keeps
// drawing frames as fast as it can, and that took the CPU from the next page's join: on two cores a second player's
// first snapshot came 16-22 s after its page opened, against 11 s with nobody else drawing, and past the 30 s wait on
// a slow CI runner. Real players each have a machine of their own. So while a page joins (navigates to a ?play URL and
// waits for its first snapshots), every page that has already joined holds its frames (`__game.holdFrames`: it draws
// nothing and its socket still takes snapshots), and goes on once the joiner has its first snapshot, or after a minute. A page
// that hasn't joined is never held, so pages joining at the same time don't hold each other.
const joined = new Set<Page>();
const joinTimeoutMs = 60_000;
const isPlay = (url: string): boolean => /[?&]play(=|&|$)/.test(url);
const snapshotsOf = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0).catch(() => -1);
const hold = (pages: Iterable<Page>, on: boolean): Promise<unknown> =>
  Promise.all([...pages].map((p) => (p.isClosed() ? undefined : p.evaluate((h) => { const g = (window as unknown as { __game?: { holdFrames: boolean } }).__game; if (g) g.holdFrames = h; }, on).catch(() => undefined))));
async function holdOthersWhileJoining(page: Page): Promise<void> {
  joined.delete(page);
  let others = [...joined].filter((p) => !p.isClosed());
  if (others.length) await hold(others, true);
  const release = async (): Promise<void> => {
    if (!others.length) return;
    const held = others;
    others = [];
    await hold(held, false);
  };
  try {
    const until = Date.now() + joinTimeoutMs;
    for (;;) {
      if (page.isClosed()) return;
      const n = await snapshotsOf(page);
      // The first snapshot comes once the joiner's first frame has drawn (every shader in view built), the costly part
      // of a join: let the others go on from there, so they have caught up on the newcomer by the time the spec's own
      // wait (more than two snapshots) ends and it looks for them.
      if (n >= 1) await release();
      if (n > 2) {
        joined.add(page);
        return;
      }
      if (n < 0 || Date.now() > until) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  } finally {
    await release();
  }
}
let gotoPatched = false;
function patchGoto(page: Page): void {
  if (gotoPatched) return;
  gotoPatched = true;
  const proto = Object.getPrototypeOf(page) as Page;
  const goto = proto.goto;
  proto.goto = async function (this: Page, url: string, options?: Parameters<Page['goto']>[1]) {
    const response = await goto.call(this, url, options);
    if (!isPlay(url)) joined.delete(this);
    else {
      // In the background: the spec's own wait for the join runs as before.
      void holdOthersWhileJoining(this);
      this.once('close', () => joined.delete(this));
    }
    return response;
  } as Page['goto'];
}

export const test = base.extend<{ closeOpenedPages: void }>({
  closeOpenedPages: [
    async ({ browser }, use) => {
      const contexts = new Set(browser.contexts());
      const launched: Browser[] = [];
      // A test can give a player a browser of its own (pages of one browser share its GPU process).
      const type = browser.browserType();
      const launch = type.launch.bind(type);
      type.launch = async (...args: Parameters<typeof launch>) => {
        const b = await launch(...args);
        launched.push(b);
        return b;
      };
      if (!gotoPatched) {
        const context = await browser.newContext();
        patchGoto(await context.newPage());
        await context.close();
      }
      await use();
      type.launch = launch;
      joined.clear();
      const opened: BrowserContext[] = browser.contexts().filter((c) => !contexts.has(c));
      await Promise.all([...opened.map((c) => c.close().catch(() => undefined)), ...launched.map((b) => b.close().catch(() => undefined))]);
    },
    { auto: true },
  ],
});
