import test from 'node:test';
import assert from 'node:assert/strict';
import {markdown} from '../scripts/build-delivery.js';
test('delivery renderer preserves headings, tables and safe text',()=>{
  const html=markdown('# Core\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>');
  assert.match(html,/<h2>Core<\/h2>/);assert.match(html,/<table>/);assert.ok(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);
});
