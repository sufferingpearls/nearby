"""전국주차장정보표준데이터(공공데이터포털 CSV)를 앱이 나눠 받을 작은 파일로 바꾼다.
쓰는 법: python3 -I tools/build-parking.py 받은파일.csv data/park
줄 하나: [위도, 경도, 이름, 칸 수, 요금(0 무료 1 유료 2 혼합), 기본 분, 기본 원, 추가 분, 추가 원, 하루 원, 운영 요일, [평일, 토, 공휴일], 기준 연월]"""
import csv, json, math, os, re, sys, collections
src, out = sys.argv[1:3]
raw = open(src, 'rb').read()
try: text = raw.decode('utf-8-sig')
except UnicodeDecodeError: text = raw.decode('cp949')
rows = list(csv.DictReader(text.splitlines()))
why, got = collections.Counter(), {}
def num(s):
    try: n = int(float(s)); return n if 0 < n < 1000000 else 0
    except ValueError: return 0
def hours(r, day):
    a, b = (re.sub(r'\D', '', r[f'{day}운영{x}시각'])[:4] for x in ('시작', '종료'))
    return '' if len(a) != 4 or len(b) != 4 or a == b else '24' if a <= '0001' and b >= '2358' else a + b  # 시작과 끝이 같으면 모르는 것
for r in rows:
    try: lat, lon = float(r['위도']), float(r['경도'])
    except ValueError: why['좌표 없음'] += 1; continue
    if not (33 <= lat <= 38.7 and 124.5 <= lon <= 132): why['좌표가 나라 밖'] += 1; continue
    name = re.sub(r'[\x00-\x1f<>]', '', r['주차장명']).strip()[:40]
    days = r['운영요일']; d = (1 if '평일' in days else 0) | (2 if '토요일' in days else 0) | (4 if '공휴일' in days else 0)
    fee = {'무료': 0, '유료': 1}.get(r['요금정보'], 2)
    row = [round(lat, 5), round(lon, 5), name, num(r['주차구획수']), fee, *(num(r[k]) for k in ('주차기본시간', '주차기본요금', '추가단위시간', '추가단위요금', '1일주차권요금')), d, [hours(r, x) for x in ('평일', '토요일', '공휴일')], r['데이터기준일자'][2:7].replace('-', '')]
    key = (re.sub(r'\W', '', name), round(lat, 4), round(lon, 4)); old = got.get(key)
    if old: why['같은 곳'] += 1
    if not old or row[-1] > old[-1]: got[key] = row
cells = collections.defaultdict(list)
for row in got.values(): cells[f'{math.floor(row[0] * 5)}_{math.floor(row[1] * 5)}'].append(row)
os.makedirs(out, exist_ok=True)
for f in os.listdir(out):
    if re.fullmatch(r'(\d+_\d+|index)\.json', f): os.remove(os.path.join(out, f))
for k, v in cells.items(): json.dump(sorted(v), open(f'{out}/{k}.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump({'count': len(got), 'asOf': max(r[-1] for r in got.values()), 'cells': sorted(cells)}, open(f'{out}/index.json', 'w'), separators=(',', ':'))
print('읽음', len(rows), '씀', len(got), '칸', len(cells), dict(why), '가장 큰 파일', max(os.path.getsize(f'{out}/{k}.json') for k in cells))
