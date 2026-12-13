import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const birth = { birth_time: '1990-04-17T08:26:00', latitude: 35.6812, longitude: 139.7671 };
const day = '2026-11-28';

test('all 17 tools work against the production Astromei API with sample inputs', async (t) => {
  const client = new Client({ name: 'astromei-live-test', version: '1.0.0' });
  t.after(() => client.close());
  const entry = fileURLToPath(new URL('../src/stdio.js', import.meta.url));
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry] }));

  async function call(name, args = {}) {
    const response = await client.callTool({ name, arguments: args });
    assert.notEqual(response.isError, true, `${name}: ${response.content[0]?.text}`);
    const { source, result } = response.structuredContent;
    assert.ok(source.startsWith('https://astromei.com/ja/'));
    assert.deepEqual(JSON.parse(response.content[0].text).result, result);
    return result;
  }

  await Promise.all([
    call('get_kyusei_chart', { birth: '2024-02-04', on: day }).then((r) => {
      assert.equal(r.boundary_warning.ambiguous, true);
      assert.notEqual(r.boundary_warning.alternatives[0].honmei.id, r.boundary_warning.alternatives[1].honmei.id);
    }),
    call('get_kyusei_board', { date: day }).then((r) => assert.equal(Object.keys(r.board).length, 9)),
    call('compare_kyusei', { a: '1990-04-17', b: '1992-06-15' }).then((r) => assert.ok(r.relation)),
    call('get_sukuyo_chart', { birth_date: '2051-04-17', on: '2051-11-28' }).then((r) => {
      assert.ok(r.mansion);
      assert.equal(r.lunar.approximate, true);
    }),
    call('get_sukuyo_daily', { birth_date: '1990-04-17', on: day }).then((r) => assert.equal(r.date, day)),
    call('compare_sukuyo', { birth_a: '1990-04-17', birth_b: '1992-06-15' }).then((r) => assert.ok(r.relation)),
    call('get_vedic_chart', birth).then((r) => {
      assert.equal(r.metadata.timezone, 'Asia/Tokyo');
      assert.ok(r.dasha);
      assert.ok(r.grahas);
    }),
    call('get_vedic_transits', { ...birth, date: day }).then((r) => assert.equal(r.anchor_date, day)),
    call('get_four_pillars_chart', { ...birth, hour_unknown: true, gender: 'male' }).then((r) => {
      assert.ok(r.yuanJu);
      assert.equal(r.hourUnknown, true);
    }),
    call('cast_meihua_numbers', { numbers: [12, 27] }).then((r) => {
      assert.deepEqual(r.cast.numbers, [12, 27]);
      assert.equal(r.cast.lines.length, 6);
      assert.ok(r.ben);
    }),
    call('cast_meihua_now').then((r) => assert.equal(r.cast.method, 'time')),
    call('get_lenormand_card', { slug: 'rider' }).then((r) => assert.equal(r.card.slug, 'rider')),
    call('list_lenormand_spreads').then((r) => assert.ok(r.some((s) => s.slug === 'three' && s.card_count === 3))),
    call('draw_lenormand_cards').then((r) => {
      assert.equal(r.drawn.length, 3);
      assert.equal(new Set(r.drawn.map(({ card }) => card.slug)).size, 3);
    }),
    call('get_sanmeigaku_chart', { birth_date: '2024-02-04', gender: 'f', method: 'hongen' }).then((r) => {
      assert.equal(r.birth_date, '2024-02-04');
      assert.equal(r.gender, 'f');
      assert.equal(r.method, 'hongen');
      assert.deepEqual(Object.keys(r.insen).sort(), ['day', 'month', 'year']);
      assert.ok(r.yosen.center_star);
      assert.ok(r.tenchusatsu.name);
      assert.equal(r.uchuban.points.length, 3);
    }),
    call('compare_sanmeigaku', {
      birth_a: '1990-05-17', birth_b: '1992-06-15', gender_a: 'm', gender_b: 'f',
    }).then((r) => {
      assert.equal(r.person_a.birth_date, '1990-05-17');
      assert.equal(r.person_b.birth_date, '1992-06-15');
      assert.equal(r.person_a.method, '28gen');
      assert.ok(r.center_star_compat.type);
    }),
    call('get_sanmeigaku_glossary').then((r) => {
      assert.equal(r.major_stars.length, 10);
      assert.equal(r.minor_stars.length, 12);
    }),
  ]);
});
