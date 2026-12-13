import { randomInt } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { requestAstromei } from './api.js';

const locale = z.enum(['ja', 'en', 'zh-CN', 'zh-TW', 'ko']).default('ja');
const date = z.iso.date().refine((value) => !value.startsWith('0000'), 'Use a year after 0000.');
const date1900To2100 = date.refine((value) => value >= '1900-01-01' && value <= '2100-12-31',
  'Use a date from 1900 to 2100.');
const sanmeigakuMethod = z.enum(['28gen', 'hongen']).default('28gen')
  .describe('Hidden-stem calculation: 28gen (二十八元, based on days since 節入り) or hongen (本元 only).');
const sanmeigakuGender = z.enum(['m', 'f'])
  .describe('Calculation parameter for the direction of 大運: m (male) or f (female).');
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const birthDateTime = z.iso.datetime({ local: true }).refine(
  (value) => !value.endsWith('Z') && !value.startsWith('0000'),
  'Use the birthplace clock time without a UTC offset.',
);
const gender = z.enum(['female', 'male']);
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
const latitude = z.number().min(-90).max(90).optional();
const longitude = z.number().min(-180).max(180).optional();
const location = z.string().trim().min(1).max(120).optional();
const birth = {
  birth_time: birthDateTime.describe('Birthplace clock time, without a UTC offset. Use noon if the time is unknown.'),
  hour_unknown: z.boolean().default(false).describe('True if the birth time is unknown.'),
  location: location.describe('Birth city. Supply the coordinates if the city name is ambiguous.'),
  latitude,
  longitude,
};
const vedicBirth = {
  ...birth,
  ayanamsa: z.enum(['lahiri', 'raman', 'krishnamurti']).default('lahiri'),
  node_mode: z.enum(['mean', 'true']).default('mean'),
};
const timezone = z.string().max(80).refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'Use a valid time zone such as Asia/Tokyo.').default('Asia/Tokyo');

const pages = {
  kyusei: 'https://astromei.com/ja/kyusei',
  sukuyo: 'https://astromei.com/ja/workspace/sukuyo',
  vedic: 'https://astromei.com/ja/workspace/vedic',
  bazi: 'https://astromei.com/ja/workspace/shichusuimei',
  meihua: 'https://astromei.com/ja/workspace/meihua',
  lenormand: 'https://astromei.com/ja/lenormand',
  sanmeigaku: 'https://astromei.com/ja/sanmeigaku',
};
export const groups = Object.keys(pages);

function checkCoordinates({ latitude, longitude }) {
  if ((latitude === undefined) !== (longitude === undefined)) {
    throw new Error('Supply both latitude and longitude, or omit both.');
  }
}

function get(path, keys) {
  return (input, request) => request(path, { query: Object.fromEntries(keys.map((key) => [key, input[key]])) });
}

async function getVedic(path, { latitude, longitude, ...query }, request) {
  checkCoordinates({ latitude, longitude });
  return request(path, { query: { ...query, lat: latitude, lon: longitude } });
}

async function castMeihua(request, method, numbers, timezone) {
  const { cast, ...result } = await request('/api/v1/meihua/cast', {
    timezone,
    body: { method, numbers, question: '起卦' },
  });
  const { question, key, ...calculatedCast } = cast;
  return { cast: calculatedCast, ...result };
}

export function createServer(enabled = groups, request = requestAstromei) {
  const server = new McpServer({ name: 'astromei-tools', version: '0.2.0' }, {
    instructions: 'Tools use the public Astromei API and send supplied dates, birth details and other arguments to api.astromei.com when needed. Confirm the user is comfortable sharing birth details before calling a tool. Interpret results within their named tradition.',
  });

  function add(group, name, title, description, fields, run, { idempotent = true, source = pages[group] } = {}) {
    if (!enabled.includes(group)) return;
    server.registerTool(name, {
      title,
      description,
      inputSchema: { ...fields, locale },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: idempotent, openWorldHint: true },
    }, async ({ locale, ...input }, { signal }) => {
      try {
        const result = await run(input, (path, options = {}) => request(path, {
          ...options, locale, signal, sanmeigakuSource: group === 'sanmeigaku' ? 'mcp' : undefined,
        }));
        const output = { source, result };
        return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'Astromei tool failed.' }] };
      }
    });
  }

  add('kyusei', 'get_kyusei_chart', '九星気学の本命星と月命星',
    'Calculate Japanese Nine Star Ki from a birth date. Optional birth time is JST. When omitted on a solar-term boundary, return both alternatives. The on date controls the fortune boards.',
    { birth: date, time: clock.optional(), gender: gender.optional(), on: date },
    get('/api/kyusei/chart', ['birth', 'time', 'gender', 'on']));
  add('kyusei', 'get_kyusei_board', '九星気学の九星盤',
    'Get the year, month or day Nine Star Ki board for a civil date in Japan.',
    { date, level: z.enum(['year', 'month', 'day']).default('day') },
    get('/api/kyusei/board', ['date', 'level']));
  add('kyusei', 'compare_kyusei', '九星気学の相性',
    'Compare two birth dates using Nine Star Ki. Results include alternatives for solar-term boundary dates.',
    { a: date, b: date }, get('/api/kyusei/compat', ['a', 'b']));

  const sukuyoBirth = { birth_date: date1900To2100, on: date1900To2100 };
  add('sukuyo', 'get_sukuyo_chart', '宿曜占星術の本命宿',
    'Find the natal mansion in the Japanese 27-mansion system and its calendar for the given target date. Preserve the lunar conversion approximation flag.',
    sukuyoBirth, get('/api/v1/sukuyo/chart', ['birth_date', 'on']));
  add('sukuyo', 'get_sukuyo_daily', '宿曜占星術の日運',
    'Compare the natal mansion and day mansion for a specific target date in Japan.',
    sukuyoBirth, get('/api/v1/sukuyo/daily', ['birth_date', 'on']));
  add('sukuyo', 'compare_sukuyo', '宿曜占星術の相性',
    'Compare birth dates by Japanese Sukuyo mansion, directional roles and distance.',
    { birth_a: date1900To2100, birth_b: date1900To2100 }, get('/api/v1/sukuyo/compat', ['birth_a', 'birth_b']));

  add('vedic', 'get_vedic_chart', 'インド占星術の出生図',
    'Compute a sidereal Vedic natal chart with planetary placements, Nakshatra and Vimshottari dasha where available. Uses Astromei’s whole-sign chart settings and birthplace coordinates or city. The current dasha is evaluated today.',
    vedicBirth, async (input, request) => {
      const { metadata, grahas, lagna, dasha, current_dasha, settings } =
        await getVedic('/api/v1/vedic/chart', input, request);
      return { metadata, grahas, lagna, dasha, current_dasha, settings };
    }, { idempotent: false });
  add('vedic', 'get_vedic_transits', 'インド占星術のトランジット',
    'Calculate monthly sidereal transit snapshots anchored on a date against the supplied Vedic natal chart.',
    { ...vedicBirth, date }, (input, request) => getVedic('/api/v1/vedic/transits', input, request));

  add('bazi', 'get_four_pillars_chart', '四柱推命の命式',
    'Calculate the Four Pillars, Ten Gods and luck pillars. Birth time is the local clock time. If birthplace is omitted, the website applies its locale-specific default.',
    { ...birth, gender }, async ({ gender, ...input }, request) => {
      checkCoordinates(input);
      const { basicInfo, yuanJu, daYun, currentDaYun, gejuBasis, hourUnknown } =
        await request('/api/v1/bazi/detail', {
          body: { ...input, gender: gender === 'male' ? 1 : 0, include_liu_nian: false },
        });
      return { basicInfo, yuanJu, daYun, currentDaYun, gejuBasis, hourUnknown };
    }, { idempotent: false });

  add('meihua', 'cast_meihua_numbers', '梅花易数の数占',
    'Cast the original, mutual and changing hexagrams from two positive integers. The timing analysis uses the current time in the given time zone.',
    { numbers: z.array(z.int().min(1).max(1_000_000_000)).length(2), timezone },
    ({ numbers, timezone }, request) => castMeihua(request, 'number', numbers, timezone), { idempotent: false });
  add('meihua', 'cast_meihua_now', '梅花易数の時占',
    'Cast a Meihua hexagram using the current local date and time in the given time zone.',
    { timezone }, ({ timezone }, request) => castMeihua(request, 'time', undefined, timezone), { idempotent: false });

  add('lenormand', 'get_lenormand_card', 'ルノルマンカードの意味',
    'Look up a Lenormand card by its slug, for example rider or clover.',
    { slug }, ({ slug }, request) => request(`/api/v1/lenormand-cards/${slug}`),
    { source: 'https://astromei.com/ja/lenormand-cards' });
  add('lenormand', 'list_lenormand_spreads', 'ルノルマンカードのスプレッド',
    'List available Lenormand spreads and their positions.',
    {}, async (_, request) => {
      const { spreads } = await request('/api/v1/lenormand/config');
      return spreads.filter((spread) => spread.enabled);
    });
  add('lenormand', 'draw_lenormand_cards', 'ルノルマンカードを引く',
    'Draw without replacement locally using the Astromei deck and spread positions. The default spread draws three cards.',
    { spread: slug.default('three') }, async ({ spread }, request) => {
      const { cards, spreads } = await request('/api/v1/lenormand/config');
      const layout = spreads.find((item) => item.slug === spread && item.enabled);
      if (!layout) throw new Error('Unknown or disabled spread. Use list_lenormand_spreads to find an available spread.');
      if (layout.positions.length !== layout.card_count || new Set(cards.map((card) => card.slug)).size < layout.card_count) {
        throw new Error('Astromei returned an incomplete deck or spread.');
      }
      const deck = [...new Map(cards.map((card) => [card.slug, card])).values()];
      const drawn = layout.positions.map((position) => ({
        position,
        card: deck.splice(randomInt(deck.length), 1)[0],
      }));
      return { spread: layout.slug, name: layout.name, drawn };
    }, { idempotent: false });

  add('sanmeigaku', 'get_sanmeigaku_chart', '算命学の命式・人体星図',
    'Calculate a Japanese Sanmeigaku chart from a birth date: 陰占, 陽占, 天中殺, 宇宙盤 and 大運. Ask for the date and gender parameter if unknown. The API uses noon on the given date for solar-term boundaries and does not take a birth time. Results use Japanese terminology.',
    { birth_date: date1900To2100, gender: sanmeigakuGender, method: sanmeigakuMethod },
    get('/api/v1/sanmeigaku/chart', ['birth_date', 'gender', 'method']));
  add('sanmeigaku', 'compare_sanmeigaku', '算命学の相性',
    'Compare two birth dates in Japanese Sanmeigaku. Returns both charts, the center-star relationship, 宇宙盤 overlap and 干支 links. Ask for the dates and gender parameters if unknown. Uses the same noon convention as get_sanmeigaku_chart.',
    {
      birth_a: date1900To2100, birth_b: date1900To2100,
      gender_a: sanmeigakuGender, gender_b: sanmeigakuGender, method: sanmeigakuMethod,
    },
    get('/api/v1/sanmeigaku/compat', ['birth_a', 'birth_b', 'gender_a', 'gender_b', 'method']));
  add('sanmeigaku', 'get_sanmeigaku_glossary', '算命学の用語辞典',
    'Read Japanese explanations of 十大主星, 十二大従星, 天中殺 and basic Sanmeigaku concepts.',
    {}, get('/api/v1/sanmeigaku/glossary', []), { source: 'https://astromei.com/ja/wiki/sanmeigaku' });

  return server;
}
