// 국가교통정보센터(ITS) 전국 돌발상황(공사·사고·통제)을 받아 앱이 읽는 events.json으로 만든다.
import { writeFileSync } from 'node:fs';
export function convert(json) {
  const code = json?.header?.resultCode;
  if (code != null && Number(code) !== 0) throw new Error('ITS 오류: ' + JSON.stringify(json.header));
  const items = json?.body?.items ?? json?.response?.body?.items;
  if (items == null) throw new Error('ITS 응답 형식이 예상과 다릅니다: ' + Object.keys(json || {}));
  return [].concat(items.item ?? items).map(e => ({ lat: +(+e.coordY).toFixed(5), lon: +(+e.coordX).toFixed(5), type: e.eventType || '돌발', road: e.roadName || '', message: String(e.message || '').slice(0, 200), start: e.startDate || '' })).filter(e => e.lat > 32 && e.lat < 39.5 && e.lon > 124 && e.lon < 132.5);
}
export function convertCctv(json) {
  const items = json?.response?.data ?? json?.data;
  if (items == null) throw new Error('CCTV 응답 형식이 예상과 다릅니다: ' + Object.keys(json?.response || json || {}));
  return [].concat(items).map(v => ({ lat: +(+v.coordy).toFixed(5), lon: +(+v.coordx).toFixed(5), name: String(v.cctvname || 'CCTV').slice(0, 60), url: String(v.cctvurl || '') })).filter(v => v.lat > 32 && v.lat < 39.5 && v.url.startsWith('https:'));
}
if (process.argv[1]?.endsWith('live.mjs')) {
  const q = new URLSearchParams({ apiKey: process.env.ITS_KEY, type: 'all', eventType: 'all', minX: 124, maxX: 132.5, minY: 32, maxY: 39.5, getType: 'json' });
  const r = await fetch('https://openapi.its.go.kr:9443/eventInfo?' + q, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error('ITS HTTP ' + r.status);
  const events = convert(await r.json());
  writeFileSync(process.argv[2] || 'events.json', JSON.stringify({ updated: new Date().toISOString(), source: '국가교통정보센터', events }));
  console.log(events.length + '건');
  // 도로 CCTV 목록(고속도로 ex, 국도 its). 실패해도 돌발상황은 그대로 쓴다.
  const cameras = [];
  for (const type of ['ex', 'its']) try {
    const c = await fetch('https://openapi.its.go.kr:9443/cctvInfo?' + new URLSearchParams({ apiKey: process.env.ITS_KEY, type, cctvType: 4, minX: 124, maxX: 132.5, minY: 32, maxY: 39.5, getType: 'json' }), { signal: AbortSignal.timeout(60000) });
    if (!c.ok) throw new Error('HTTP ' + c.status);
    cameras.push(...convertCctv(await c.json()));
  } catch (e) { console.warn('CCTV', type, e.message.replaceAll(process.env.ITS_KEY, '***')); }
  if (cameras.length) writeFileSync((process.argv[2] || 'events.json').replace(/[^/]*$/, 'cctv.json'), JSON.stringify({ updated: new Date().toISOString(), cameras }));
  console.log('CCTV ' + cameras.length + '곳');
}
