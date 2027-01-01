// 전국 고속도로·국도 휴게소와 졸음쉼터 위치를 OpenStreetMap에서 받아 data/rest.json으로 만든다.
// 사용: curl -sS --data-urlencode "data=$(node tools/build-rest.mjs query)" https://overpass.private.coffee/api/interpreter | node tools/build-rest.mjs > data/rest.json
import { readFileSync } from 'node:fs';
export function convert(json) {
  const out = [];
  for (const e of json.elements || []) {
    const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon, t = e.tags || {};
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat > 38.7 || /^(no|private)$/.test(t.access || '')) continue;
    const name = String(t['name:ko'] || t.name || '').slice(0, 40);
    if (t.highway !== 'services' && !/쉼터|휴게/.test(name)) continue; // 공원 정자나 이름 없는 쉼터는 뺀다
    out.push([+lat.toFixed(5), +lon.toFixed(5), t.highway === 'services' ? 1 : 0, name]);
  }
  return { source: 'OpenStreetMap', updated: String(json.osm3s?.timestamp_osm_base || '').slice(0, 10), rows: out.sort((a, b) => a[0] - b[0] || a[1] - b[1]) };
}
if (process.argv[1]?.endsWith('build-rest.mjs')) {
  if (process.argv[2] === 'query') process.stdout.write('[out:json][timeout:50][bbox:33.0,124.5,38.7,131.0];(nwr["highway"="services"];nwr["highway"="rest_area"];);out tags center;');
  else process.stdout.write(JSON.stringify(convert(JSON.parse(readFileSync(0, 'utf8')))));
}
