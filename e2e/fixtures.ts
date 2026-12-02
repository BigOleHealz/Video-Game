import { test as base, type Browser, type BrowserContext } from '@playwright/test';

// Every spec imports `test` and `expect` from here instead of '@playwright/test' (the rest is re-exported unchanged).
// The difference: whatever browser contexts and extra browsers a test opened are closed when it ends, pass or fail.
//
// Specs open their players with `browser.newContext()`, and most closed them on their last line. When a test failed
// before that line, its pages stayed open for the rest of the runner's life: still in the room (the next spec's player
// count was off) and still software-rendering on the runner's four cores, which slowed every later spec's clients
// until their own waits ran out. One failure turned into several.
export * from '@playwright/test';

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
      await use();
      type.launch = launch;
      const opened: BrowserContext[] = browser.contexts().filter((c) => !contexts.has(c));
      await Promise.all([...opened.map((c) => c.close().catch(() => undefined)), ...launched.map((b) => b.close().catch(() => undefined))]);
    },
    { auto: true },
  ],
});
