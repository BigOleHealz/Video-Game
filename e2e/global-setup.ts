import { chromium } from '@playwright/test';

// The first page load of a run is slow: Vite compiles and optimises the client on its first request, and the server builds
// its first room. On a cold runner that took longer than a test's 30 s wait for a first snapshot, so whichever spec ran
// first failed while every later one passed. Load the game once here, outside any test's clock, and leave the room empty.
export default async function globalSetup(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:5173/?play&quality=low');
    await page.waitForFunction(() => ((window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0) > 2, undefined, { timeout: 120_000 });
  } finally {
    await browser.close();
  }
}
