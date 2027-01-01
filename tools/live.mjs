// 국가교통정보센터(ITS) 전국 돌발상황(공사·사고·통제)을 받아 앱이 읽는 events.json으로 만든다.
import { writeFileSync } from 'node:fs';
export function convert(json) {
  const code = json?.header?.resultCode;
  if (code != null && Number(code) !== 0) throw new Error('ITS 오류: ' + JSON.stringify(json.header));
  const items = json?.body?.items ?? json?.response?.body?.items;
  if (items == null) throw new Error('ITS 응답 형식이 예상과 다릅니다: ' + Object.keys(json || {}));
  return [].concat(items.item ?? items).map(e => ({ lat: +(+e.coordY).toFixed(5), lon: +(+e.coordX).toFixed(5), type: e.eventType || '돌발', road: e.roadName || '', message: String(e.message || '').slice(0, 200), start: e.startDate || '' })).filter(e => e.lat > 32 && e.lat < 39.5 && e.lon > 124 && e.lon < 132.5);
}
if (process.argv[1]?.endsWith('live.mjs')) {
  const q = new URLSearchParams({ apiKey: process.env.ITS_KEY, type: 'all', eventType: 'all', minX: 124, maxX: 132.5, minY: 32, maxY: 39.5, getType: 'json' });
  const r = await fetch('https://openapi.its.go.kr:9443/eventInfo?' + q, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('ITS HTTP ' + r.status);
  const events = convert(await r.json());
  writeFileSync(process.argv[2] || 'events.json', JSON.stringify({ updated: new Date().toISOString(), source: '국가교통정보센터', events }));
  console.log(events.length + '건');
}
