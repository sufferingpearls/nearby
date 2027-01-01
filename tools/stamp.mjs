// index.html이 부르는 파일 이름 뒤에 내용 표시(?v=)를 붙인다. 새로 올린 뒤 옛 파일과 섞이지 않게 한다.
// 쓰는 법: node tools/stamp.mjs (올리기 전에 실행). --check는 맞는지만 본다.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const at = new URL('../', import.meta.url), old = readFileSync(new URL('index.html', at), 'utf8');
const now = old.replace(/(<(?:script src|link rel="stylesheet" href)=")([^"?]+)(?:\?v=\w+)?"/g, (_, a, f) => `${a}${f}?v=${createHash('sha1').update(readFileSync(new URL(f, at))).digest('hex').slice(0, 8)}"`);
if (process.argv[2] === '--check') { if (now !== old) { console.error('index.html의 표시가 맞지 않습니다. node tools/stamp.mjs 를 실행하세요.'); process.exit(1); } }
else writeFileSync(new URL('index.html', at), now);
