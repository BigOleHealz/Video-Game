import { chromium } from '@playwright/test';
const [,, at, quality, out] = process.argv;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto(`http://localhost:5173/?at=${at}&quality=${quality}`);
await p.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 240000 });
await p.waitForTimeout(Number(process.env.WAIT ?? 25000));
await p.screenshot({ path: out });
await b.close();
