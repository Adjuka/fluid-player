import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pixelHits, startServer } from './server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const MAIN = 'http://localhost:4391';
const OTHER = 'http://localhost:4392';
const imaMock = fs.readFileSync(new URL('./ima-mock.js', import.meta.url), 'utf8');

const scenarios = [
  {
    name: 'plain video ad plays and tracks every quartile',
    tags: [MAIN + '/vast/inline'],
    events: ['impression:tag1', 'start:tag1', 'complete:tag1', 'adEnded:tag1:complete', 'finished'],
    pixels: ['inline-impression', 'inline-start', 'inline-firstQuartile', 'inline-midpoint', 'inline-thirdQuartile', 'inline-complete'],
    noPixels: ['inline-error-'],
  },
  {
    name: 'two wrappers fire their own trackers',
    tags: [MAIN + '/vast/wrapper'],
    events: ['request:tag1', 'request:tag1', 'request:tag1', 'adEnded:tag1:complete'],
    pixels: ['outer-impression', 'middle-impression', 'inline-impression', 'outer-complete', 'middle-complete'],
  },
  {
    name: 'waterfall moves past empty, broken and failing tags',
    tags: [MAIN + '/vast/empty', MAIN + '/vast/http500', MAIN + '/vast/slow', MAIN + '/vast/badmedia', MAIN + '/vast/loop', MAIN + '/vast/inline'],
    events: ['noFill:tag1:303', 'noFill:tag2:300', 'noFill:tag3:301', 'noFill:tag4:401', 'noFill:tag5:302', 'adEnded:tag6:complete'],
    pixels: ['empty-error-303', 'badmedia-error-401', 'loop-error-302', 'inline-complete'],
    noPixels: ['badmedia-impression'],
  },
  {
    name: 'empty HTTP 204 answer counts as no ad',
    tags: [MAIN + '/vast/nocontent', MAIN + '/vast/inline'],
    events: ['noFill:tag1:303', 'adEnded:tag2:complete'],
  },
  {
    name: 'second video file is tried when the first is missing',
    tags: [MAIN + '/vast/secondfile'],
    events: ['adEnded:tag1:complete'],
    pixels: ['secondfile-impression'],
    noPixels: ['secondfile-error-'],
  },
  {
    name: 'next ad of the same answer is used when a wrapper has no ad',
    tags: [MAIN + '/vast/buffet'],
    events: ['adError:tag1:303', 'adEnded:tag1:complete'],
    pixels: ['deadend-error-303', 'alive-impression', 'inline-complete'],
    noPixels: ['deadend-impression'],
  },
  {
    name: 'VPAID ad runs and a failing VPAID ad falls through',
    tags: [MAIN + '/vast/vpaiderror', MAIN + '/vast/vpaid'],
    events: ['noFill:tag1:901', 'loaded:tag2', 'impression:tag2', 'adEnded:tag2:complete'],
    pixels: ['vpaiderror-error-901', 'vpaid-impression', 'vpaid-start', 'vpaid-complete'],
    check: async (page) => {
      const init = await page.evaluate(() => window.vpaidInit);
      return init && init.hasSlot && init.hasVideo && (await page.evaluate(() => window.vpaidVolume)) === 0;
    },
  },
  {
    name: 'Google wrapper is handed to IMA and the outer trackers still fire',
    tags: [MAIN + '/vast/google'],
    events: ['loaded:tag1', 'impression:tag1', 'adEnded:tag1:complete'],
    pixels: ['aniview-impression', 'aniview-complete'],
    check: async (page) => {
      const requests = await page.evaluate(() => window.imaRequests);
      return requests.length === 1 && /correlator=\d+/.test(requests[0]) && (await page.evaluate(() => window.imaVolume)) === 0;
    },
  },
  {
    name: 'Google no-fill falls back to the next ad in the answer',
    tags: [MAIN + '/vast/googleempty'],
    events: ['adError:tag1:303', 'adEnded:tag1:complete'],
    pixels: ['aniviewempty-error-303', 'afterGoogle-impression'],
    noPixels: ['aniviewempty-impression'],
  },
  {
    name: 'whole tag through IMA when asked',
    tags: [{ name: 'forced', url: 'https://example.invalid/vast?correlator=', engine: 'ima' }],
    events: ['impression:forced', 'adEnded:forced:complete'],
  },
  {
    name: 'server with wildcard CORS is retried without cookies',
    tags: [OTHER + '/vast/inline'],
    events: ['adEnded:tag1:complete'],
  },
  {
    name: 'everything empty reports empty, then a second round runs',
    tags: [MAIN + '/vast/empty'],
    rounds: 2,
    events: ['empty', 'finished'],
    check: async (page) => (await page.evaluate(() => window.events.filter((event) => event === 'empty').length)) === 2,
  },
  {
    name: 'skip button ends the ad and fires skip',
    tags: [MAIN + '/vast/inline'],
    act: async (page) => {
      await page.waitForSelector('.ajp-skip:not([disabled]):not([hidden])', { timeout: 6000 });
      await page.click('.ajp-skip');
    },
    events: ['skip:tag1', 'adEnded:tag1:skip'],
    pixels: ['inline-skip'],
    noPixels: ['inline-complete'],
  },
  {
    name: 'corner layout stays hidden until an ad shows and closes for good',
    tags: [MAIN + '/vast/inline'],
    layout: 'corner',
    rounds: 3,
    act: async (page) => {
      const hiddenBefore = await page.evaluate(() => getComputedStyle(document.querySelector('.ajp')).display === 'none');
      await page.waitForSelector('.ajp-close:not([hidden])', { timeout: 6000 });
      const box = await page.evaluate(() => {
        const rect = document.querySelector('.ajp').getBoundingClientRect();
        return { right: innerWidth - rect.right, bottom: innerHeight - rect.bottom, width: rect.width, fits: rect.left >= 0 };
      });
      if (!hiddenBefore || box.right !== 12 || box.bottom !== 12 || !box.fits) {
        throw new Error('corner box misplaced ' + JSON.stringify({ hiddenBefore, box }));
      }
      await page.click('.ajp-close');
      await page.waitForTimeout(1500);
    },
    events: ['impression:tag1', 'closed'],
    check: async (page) =>
      (await page.evaluate(() => getComputedStyle(document.querySelector('.ajp')).display === 'none' && window.events.filter((event) => event.indexOf('request') === 0).length === 1)),
  },
];

const viewports = [
  { label: 'desktop', width: 1350, height: 900 },
  { label: 'phone', width: 390, height: 780 },
];

async function runScenario(browser, scenario, viewport) {
  pixelHits.length = 0;
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.route('https://imasdk.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: imaMock }));
  const query = new URLSearchParams({ tags: JSON.stringify(scenario.tags), rounds: String(scenario.rounds || 1), layout: scenario.layout || 'inline' });
  await page.goto(MAIN + '/test/page.html?' + query);
  if (scenario.act) {
    await scenario.act(page);
  }
  const lastEvent = scenario.events[scenario.events.length - 1];
  await page.waitForFunction((wanted) => window.events.indexOf(wanted) !== -1, lastEvent, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  const events = await page.evaluate(() => window.events);
  const problems = [];
  let cursor = 0;
  scenario.events.forEach((wanted) => {
    const found = events.indexOf(wanted, cursor);
    if (found === -1) {
      problems.push('missing event in order: ' + wanted);
    } else {
      cursor = found + 1;
    }
  });
  (scenario.pixels || []).forEach((pixel) => pixelHits.indexOf(pixel) === -1 && problems.push('missing pixel: ' + pixel));
  (scenario.noPixels || []).forEach((prefix) => pixelHits.some((hit) => hit.indexOf(prefix) === 0) && problems.push('unexpected pixel: ' + prefix));
  if (new Set(pixelHits).size !== pixelHits.length) {
    problems.push('pixel fired twice: ' + pixelHits.filter((hit, index) => pixelHits.indexOf(hit) !== index).join(','));
  }
  if (scenario.check && !(await scenario.check(page))) {
    problems.push('extra check failed');
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) {
    problems.push('page scrolls sideways');
  }
  pageErrors.forEach((message) => problems.push('page error: ' + message));
  await context.close();
  if (problems.length) {
    console.log('FAIL [' + viewport.label + '] ' + scenario.name + '\n  ' + problems.join('\n  ') + '\n  events: ' + events.join(' | ') + '\n  pixels: ' + pixelHits.join(' | '));
  } else {
    console.log('ok   [' + viewport.label + '] ' + scenario.name);
  }
  return problems.length === 0;
}

const servers = [await startServer(4391, false), await startServer(4392, true)];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
let failures = 0;
const only = process.argv[2];
for (const viewport of viewports) {
  for (const scenario of scenarios) {
    if (only && scenario.name.indexOf(only) === -1) {
      continue;
    }
    if (!(await runScenario(browser, scenario, viewport))) {
      failures++;
    }
  }
}
await browser.close();
servers.forEach((server) => server.close());
console.log(failures ? failures + ' failed' : 'all passed');
process.exit(failures ? 1 : 0);
