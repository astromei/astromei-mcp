import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = fileURLToPath(new URL('../src/stdio.js', import.meta.url));
const expected = {
  kyusei: ['get_kyusei_chart', 'get_kyusei_board', 'compare_kyusei'],
  sukuyo: ['get_sukuyo_chart', 'get_sukuyo_daily', 'compare_sukuyo'],
  vedic: ['get_vedic_chart', 'get_vedic_transits'],
  bazi: ['get_four_pillars_chart'],
  meihua: ['cast_meihua_numbers', 'cast_meihua_now'],
  lenormand: ['get_lenormand_card', 'list_lenormand_spreads', 'draw_lenormand_cards'],
  sanmeigaku: ['get_sanmeigaku_chart', 'compare_sanmeigaku', 'get_sanmeigaku_glossary'],
};

async function connect(t, ...args) {
  const client = new Client({ name: 'astromei-test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry, ...args] }));
  return client;
}

test('stdio advertises all 17 tools by default', async (t) => {
  const client = await connect(t);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), Object.values(expected).flat().sort());
});

test('repeat --tools to select groups', async (t) => {
  const client = await connect(t, '--tools', 'sukuyo', '--tools', 'sanmeigaku');
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), [...expected.sukuyo, ...expected.sanmeigaku].sort());
});

test('reject invalid requests before calling the API', async (t) => {
  const client = await connect(t);
  const bad = [
    ['get_kyusei_chart', { birth: '2025-02-29', on: '2026-11-28' }],
    ['get_sukuyo_daily', { birth_date: '1899-12-31', on: '2026-11-28' }],
    ['get_vedic_chart', { birth_time: '1990-04-17T08:26:00Z' }],
    ['get_vedic_chart', { birth_time: '1990-04-17T08:26:00', latitude: 35 }],
    ['get_four_pillars_chart', { birth_time: '1990-04-17T08:26:00', gender: 'male', longitude: 140 }],
    ['cast_meihua_now', { timezone: 'Fake/Zone' }],
    ['get_lenormand_card', { slug: '../../something' }],
    ['get_sanmeigaku_chart', { birth_date: '1899-12-31', gender: 'm' }],
    ['get_sanmeigaku_chart', { birth_date: '1990-05-17' }],
    ['compare_sanmeigaku', { birth_a: '1990-05-17', birth_b: '1992-02-30', gender_a: 'm', gender_b: 'f' }],
  ];
  for (const [name, args] of bad) {
    const response = await client.callTool({ name, arguments: args });
    assert.equal(response.isError, true, name);
    assert.doesNotMatch(response.content[0].text, /Astromei API|connect/);
  }
});
