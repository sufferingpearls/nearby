// 국가교통정보센터(ITS) 전국 돌발상황(공사·사고·통제)을 받아 앱이 읽는 events.json으로 만든다.
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
// fetch는 10초 안에 연결되지 않으면 포기한다. 이 서버는 해외에서 느릴 수 있어 curl로 더 기다린다. 키는 명령줄에 남지 않게 표준 입력으로 준다.
function get(path, q) {
  const url = 'https://openapi.its.go.kr:9443/' + path + '?' + q;
  try { return JSON.parse(execFileSync('curl', ['-sS', '--fail', '--connect-timeout', '35', '--max-time', '80', '--retry', '1', '--retry-connrefused', '-K', '-'], { input: `url = "${url}"\n`, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] })); }
  catch (e) { throw new Error('ITS 연결 실패: ' + String(e.stderr || e.message).replaceAll(process.env.ITS_KEY, '***').slice(0, 300)); }
}
import { createRequire } from 'node:module';
export const { convert, convertCctv } = createRequire(import.meta.url)('../trip-core.js');
if (process.argv[1]?.endsWith('live.mjs')) {
  const q = new URLSearchParams({ apiKey: process.env.ITS_KEY, type: 'all', eventType: 'all', minX: 124, maxX: 132.5, minY: 32, maxY: 39.5, getType: 'json' });
  const events = convert(get('eventInfo', q));
  writeFileSync(process.argv[2] || 'events.json', JSON.stringify({ updated: new Date().toISOString(), source: '국가교통정보센터', events }));
  console.log(events.length + '건');
  // 도로 CCTV 목록(고속도로 ex, 국도 its). 실패해도 돌발상황은 그대로 쓴다.
  const cameras = [];
  for (const type of ['ex', 'its']) try {
    cameras.push(...convertCctv(get('cctvInfo', new URLSearchParams({ apiKey: process.env.ITS_KEY, type, cctvType: 4, minX: 124, maxX: 132.5, minY: 32, maxY: 39.5, getType: 'json' }))));
  } catch (e) { console.warn('CCTV', type, e.message.replaceAll(process.env.ITS_KEY, '***')); }
  if (cameras.length) writeFileSync((process.argv[2] || 'events.json').replace(/[^/]*$/, 'cctv.json'), JSON.stringify({ updated: new Date().toISOString(), cameras }));
  console.log('CCTV ' + cameras.length + '곳');
}
