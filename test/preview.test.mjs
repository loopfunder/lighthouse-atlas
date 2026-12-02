import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

test('shared atlas links have a real picture of the site shipped with the static site', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const image = html.match(/property="og:image" content="https:\/\/loopfunder\.github\.io\/lighthouse-atlas\/((?:src|shots)\/[^"]+\.jpg)"/);
  assert.ok(image, 'preview points to a shipped atlas image');
  assert.ok(statSync(new URL(`../${image[1]}`, import.meta.url)).size <= 400_000);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
});
