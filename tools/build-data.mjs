// 전국교통사고다발지역표준데이터(공공데이터포털 15029185)를 앱이 읽는 작은 파일로 나눈다.
//   node tools/build-data.mjs 내려받은파일.csv
//   DATA_GO_KR_KEY=... node tools/build-data.mjs       (인증키로 직접 받기)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';

const FIELDS = [['LATITUDE', '위도'], ['LONGITUDE', '경도'], ['ACDNT_TYPE_SE', '사고유형구분'], ['ACDNT_YEAR', '사고연도'], ['ACDNT_AREA_LC_NM', '사고지역위치명'], ['OCCRRNC_CO', '사고건수'], ['CASLT_CO', '사상자수'], ['DEATH_CO', '사망자수'], ['SWPSN_CO', '중상자수']];
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map(h => h.replace(/^\uFEFF/, '').trim());
  return rows.filter(r => r.length > 3).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
export function compact(records) {
  if (!records.length) throw new Error('자료가 비어 있습니다.');
  const keys = FIELDS.map(([en, ko]) => [en, ko].find(k => k in records[0]));
  if (keys.includes(undefined)) throw new Error('예상한 항목이 없습니다: ' + FIELDS.filter((_, i) => !keys[i]).map(f => f[1]).join(', '));
  const cells = {}, years = new Set(); let skipped = 0, count = 0;
  for (const r of records) {
    const v = keys.map((k, i) => i === 2 || i === 4 ? String(r[k] ?? '').trim() : Number(r[k] || NaN));
    for (const i of [6, 7, 8]) v[i] = v[i] || 0;
    // 좌표나 사고건수가 없거나 한국 밖이면 쓰지 않는다.
    if (!(v[0] > 32 && v[0] < 39.5 && v[1] > 124 && v[1] < 132.5 && v[3] > 2000 && v[5] > 0)) { skipped++; continue; }
    v[0] = +v[0].toFixed(5); v[1] = +v[1].toFixed(5);
    // 지점명 앞의 시도·시군구는 덜어 내고 짧게 남긴다.
    v[4] = (v[4].match(/\((.+)\)\s*$/)?.[1] || v[4].split(' ').slice(2).join(' ') || v[4]).replace(/_+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    (cells[`${Math.floor(v[0] * 2)}_${Math.floor(v[1] * 2)}`] ||= []).push(v); years.add(v[3]); count++;
  }
  if (!count) throw new Error('쓸 수 있는 행이 없습니다.');
  return { cells, meta: { years: [...years].sort(), count, skipped, cells: Object.keys(cells).sort(), source: '한국도로교통공단 전국교통사고다발지역표준데이터', built: new Date().toISOString().slice(0, 10) } };
}
async function fromApi(key) {
  const all = [];
  for (let page = 1; page < 500; page++) {
    const q = new URLSearchParams({ serviceKey: key, pageNo: page, numOfRows: 1000, type: 'json' });
    const t = await (await fetch('https://api.data.go.kr/openapi/tn_pubr_public_acdnt_area_api?' + q)).text();
    let body;
    try { body = JSON.parse(t).response; } catch { throw new Error('API 응답이 JSON이 아닙니다(인증키 확인): ' + t.replaceAll(key, '***').slice(0, 200)); }
    if (body?.header?.resultCode !== '00') { if (body?.header?.resultCode === '03') break; throw new Error('API 오류: ' + JSON.stringify(body?.header)); }
    const items = [].concat(body.body?.items?.item ?? body.body?.items ?? []);
    all.push(...items);
    if (items.length < 1000) break;
  }
  return all;
}
if (process.argv[1]?.endsWith('build-data.mjs')) {
  const file = process.argv[2], key = process.env.DATA_GO_KR_KEY;
  if (!file && !key) { console.error('CSV 파일 경로나 DATA_GO_KR_KEY가 필요합니다.'); process.exit(1); }
  let records;
  if (file) { const b = readFileSync(file); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('euc-kr').decode(b); } records = parseCSV(t); } else records = await fromApi(key);
  const { cells, meta } = compact(records), dir = new URL('../data/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^\d+_\d+\.json$/.test(f)) unlinkSync(new URL(f, dir));
  for (const [k, v] of Object.entries(cells)) writeFileSync(new URL(k + '.json', dir), '[\n' + v.map(r => JSON.stringify(r)).join(',\n') + '\n]\n');
  writeFileSync(new URL('meta.json', dir), JSON.stringify(meta, null, 1) + '\n');
  console.log(`${meta.count}건 저장, ${meta.skipped}건 제외, ${meta.years[0]}~${meta.years.at(-1)}년`);
}
