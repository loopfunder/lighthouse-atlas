// Development-only capture of the actual static viewer. No local server or desk session.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFile, link, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values: options } = parseArgs({
  options: {
    browser: { type: 'string' },
    playwright: { type: 'string' },
    'single-process': { type: 'boolean' },
    timeline: { type: 'string' },
    out: { type: 'string', default: 'shots' },
  },
});
const require = createRequire(import.meta.url);
const { chromium } = require(options.playwright ? resolve(options.playwright) : 'playwright');
const site = 'https://atlas.example/lighthouse-atlas/';
const target = resolve(options.out);
const types = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
};
const timelineUrl = 'https://loopfunder.com/api/desk?action=timeline&project=lighthouse-atlas';
const index = JSON.parse(await readFile(join(root, 'lights/index.json'), 'utf8'));
if (!index.lights?.length) throw Error('A published atlas with stations is required');

await mkdir(target, { recursive: true });
const stage = await mkdtemp(join(target, '.replay-'));
let browser;
try {
  const flags = ['--disable-background-networking'];
  if (options['single-process']) flags.push('--single-process', '--in-process-gpu');
  browser = await chromium.launch({ headless: true, executablePath: options.browser, args: flags });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 760 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (route.request().method() !== 'GET') return route.abort();
    if (url === timelineUrl) {
      try {
        let data;
        if (options.timeline) {
          const fixture = JSON.parse(await readFile(options.timeline, 'utf8'));
          data = fixture.timeline ?? fixture;
        } else {
          const response = await fetch(timelineUrl, {
            credentials: 'omit',
            signal: AbortSignal.timeout(4500),
          });
          if (!response.ok) throw Error('History unavailable');
          data = await response.json();
        }
        return await route.fulfill({ json: data });
      } catch {
        return route.abort();
      }
    }
    if (!url.startsWith(site)) return route.abort();
    const path = new URL(url).pathname.slice(new URL(site).pathname.length) || 'index.html';
    if (!(path === 'index.html' || /^(?:src|thumbs|lights)\/[a-z0-9.-]+$/.test(path))) return route.abort();
    try {
      return await route.fulfill({
        body: await readFile(join(root, path)),
        contentType: types[extname(path)],
      });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto(site + '?replay=1');
  const scrub = page.locator('#scrub');
  await page.waitForFunction(() => !document.getElementById('scrub').disabled);
  await page.locator('#map-status').waitFor({ state: 'hidden' });
  // Frame the chart at a constant scale across steps, independent of station-note length.
  await page.addStyleTag({
    content: `
    .chart-layout { display:block; }
    .profile, .chart-heading, #replay-panel button, #replay-panel label, .chart-tools { display:none; }
    .map-surface { margin:0; }
    #map { height:480px; }
    #replay-panel { min-height:3rem; }
    #map-title { margin-bottom:.2rem; }
  `,
  });
  const steps = Number(await scrub.getAttribute('max'));
  const duration = Math.min(40, steps * .25);
  const count = Math.ceil(duration * 12);
  let previous = -1;
  let previousFile;
  for (let frame = 0; frame <= count; frame++) {
    const position = Math.floor(frame * steps / count);
    const filename = join(stage, 'frame-' + String(frame).padStart(4, '0') + '.jpg');
    if (position !== previous) {
      await scrub.evaluate((el, n) => {
        el.value = String(n);
        el.dispatchEvent(new Event('input'));
      }, position);
      await page.locator('#map-title').evaluate((el) =>
        el.closest('section').scrollIntoView({ block: 'start' })
      );
      await page.screenshot({ path: filename, type: 'jpeg', quality: 88 });
      previous = position;
    } else await copyFile(previousFile, filename);
    previousFile = filename;
  }
  if (errors.length) throw Error(errors.join('\n'));
  const output = join(stage, 'replay.webm');
  const encode = spawnSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    '12',
    '-i',
    join(stage, 'frame-%04d.jpg'),
    '-vf',
    'tpad=stop_mode=clone:stop_duration=1',
    '-an',
    '-c:v',
    'libvpx-vp9',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '34',
    '-b:v',
    '0',
    output,
  ], { encoding: 'utf8' });
  if (encode.status !== 0) throw Error(encode.error?.message || encode.stderr);
  // Exclusive publication preserves existing captures, including concurrent ones.
  const poster = join(target, 'atlas-history.jpg');
  await link(join(stage, 'frame-' + String(count).padStart(4, '0') + '.jpg'), poster);
  try {
    await link(output, join(target, 'atlas-history.webm'));
  } catch (error) {
    await rm(poster);
    throw error;
  }
  console.log('Captured ' + steps + ' chart steps in ' + target);
} finally {
  await browser?.close();
  await rm(stage, { recursive: true, force: true });
}
