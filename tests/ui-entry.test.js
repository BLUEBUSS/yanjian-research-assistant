import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

test('home opens the complete review guide and offers multiple free-research examples', () => {
  assert.match(html, /href="\/review\.html"[^>]*>[\s\S]*?交付说明 \/ 考官导览/);
  assert.match(html, /自由研究/);
  for (const ticker of ['MRVL', 'AMD', 'MSFT']) assert.match(html, new RegExp(`data-prompt="[^"]*${ticker}`));
  assert.match(html, /data-position="held"/);
  assert.match(html, /data-position="considering"/);
  assert.match(html, /data-position="unspecified"/);
});

test('removed derivatives feature has no navigation, requests, dialogs or dedicated styles', () => {
  for (const content of [html, app, styles]) assert.doesNotMatch(content, /Binance|binance|market-dialog|market-refresh|contract-nav|\/api\/market|\.\/ui\/market\.js/);
});

test('initial service status selects a truthful research mode', () => {
  assert.match(app, /setMode\(defaultResearchMode\(status\)\)/);
  assert.match(app, /setPosition\(watch\.position\)/);
  assert.match(app, /position: state\.position/);
});
