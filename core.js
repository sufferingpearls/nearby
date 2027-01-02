// 화면과 무관한 계산: 분류, 거리·방향, 추천 순위. 브라우저와 node 테스트에서 함께 쓴다.
(function (root) {
  const GROUPS = { walk: '걷기', eat: '먹고 쉬기', culture: '문화·배움', sport: '운동', errand: '볼일' };

  // [그룹, 장소 종류, 추천 문구, 태그 조건, 어울리는 시간대(시작, 끝)]
  const has = (k, ...v) => t => v.includes(t[k]);
  const KINDS = [
    ['walk', '공원', '산책하며 바람 쐬기', has('leisure', 'park', 'garden', 'nature_reserve'), [[6, 11], [16, 21]]],
    ['walk', '전망 명소', '경치 보고 사진 찍기', has('tourism', 'viewpoint'), [[9, 20]]],
    ['walk', '관광 명소', '명소 둘러보기', t => t.tourism === 'attraction' || (t.historic && t.historic !== 'no'), [[9, 18]]],
    ['culture', '도서관', '책 읽거나 조용히 작업하기', has('amenity', 'library'), [[9, 18]]],
    ['culture', '박물관·미술관', '전시 관람하기', has('tourism', 'museum', 'gallery'), [[10, 18]]],
    ['culture', '공연·영화관', '공연이나 영화 보기', has('amenity', 'cinema', 'theatre', 'arts_centre'), [[13, 22]]],
    ['culture', '주민·문화시설', '강좌나 프로그램 알아보기', has('amenity', 'community_centre', 'social_centre'), [[9, 18]]],
    ['culture', '서점', '새 책 구경하기', has('shop', 'books'), [[10, 21]]],
    ['eat', '카페', '커피 마시며 쉬기', has('amenity', 'cafe'), [[8, 11], [13, 18]]],
    ['eat', '음식점', '식사하기', has('amenity', 'restaurant', 'fast_food', 'food_court'), [[11, 14], [17, 21]]],
    ['eat', '빵집', '빵이나 간식 사기', has('shop', 'bakery'), [[8, 11], [14, 18]]],
    ['sport', '운동시설', '가볍게 운동하기', has('leisure', 'sports_centre', 'fitness_centre', 'fitness_station', 'swimming_pool', 'pitch', 'track'), [[6, 9], [17, 22]]],
    ['walk', '놀이터', '아이와 뛰어놀기', has('leisure', 'playground'), [[10, 19]]],
    ['walk', '반려견 놀이터', '반려견과 놀기', has('leisure', 'dog_park'), [[7, 11], [16, 21]]],
    ['errand', '반려동물 가게', '반려동물 용품 보기', has('shop', 'pet'), [[10, 20]]],
    ['errand', '옷·잡화 가게', '쇼핑하며 구경하기', has('shop', 'clothes', 'shoes', 'gift', 'cosmetics', 'variety_store'), [[11, 21]]],
    ['culture', '음악 가게', '음반이나 악기 구경하기', has('shop', 'music', 'musical_instrument'), [[11, 20]]],
    ['errand', '시장·대형마트', '장보기', t => t.amenity === 'marketplace' || ['supermarket', 'mall', 'department_store'].includes(t.shop), [[10, 21]]],
    ['errand', '편의점', '필요한 물건 사기', has('shop', 'convenience'), [[21, 30]]],
    ['errand', '약국', '상비약 챙기기', has('amenity', 'pharmacy'), [[9, 18]]],
    ['errand', '은행·ATM', '은행 볼일 보기', has('amenity', 'bank', 'atm'), [[9, 16]]],
    ['errand', '우체국', '우편·택배 보내기', has('amenity', 'post_office'), [[9, 18]]],
    ['errand', '공공 화장실', '화장실 들르기', has('amenity', 'toilets'), []],
  ];
  // 관심사: 이름, 해당 장소 종류, 추천 문구(없으면 종류의 문구), 직접 입력했을 때 같은 뜻으로 볼 말
  const INTERESTS = [
    ['커피', ['카페'], '', ['카페', '커피숍']],
    ['맛집', ['음식점', '빵집'], '', ['음식', '식당', '빵', '디저트']],
    ['산책', ['공원', '전망 명소'], '', ['자연', '걷기', '공원']],
    ['운동', ['운동시설'], '', ['헬스', '스포츠']],
    ['독서', ['도서관', '서점'], '', ['책', '공부', '도서관', '서점']],
    ['전시', ['박물관·미술관'], '', ['미술', '박물관', '미술관', '그림']],
    ['영화·공연', ['공연·영화관'], '', ['영화', '공연', '연극', '뮤지컬']],
    ['역사', ['관광 명소', '박물관·미술관'], '역사 이야기 둘러보기', ['문화재', '유적', '여행']],
    ['사진', ['전망 명소', '관광 명소', '공원'], '사진 찍기 좋은 곳 찾기', ['카메라', '출사']],
    ['음악', ['음악 가게', '공연·영화관'], '', ['음반', '악기']],
    ['쇼핑', ['옷·잡화 가게', '시장·대형마트', '서점'], '', ['옷', '패션']],
    ['배우기', ['주민·문화시설', '도서관'], '', ['강좌', '취미']],
    ['아이와', ['놀이터', '공원', '도서관', '박물관·미술관'], '아이와 함께 가기', ['육아', '아이', '놀이터']],
    ['반려견', ['반려견 놀이터', '반려동물 가게', '공원'], '반려견과 들르기', ['강아지', '개', '반려동물']],
  ];
  // 직접 입력한 말을 장소의 세부 태그(종목, 음식)와 잇는다.
  const WORDS = { 수영: 'swimming', 테니스: 'tennis', 축구: 'soccer', 농구: 'basketball', 야구: 'baseball', 배드민턴: 'badminton', 탁구: 'table_tennis', 클라이밍: 'climbing', 요가: 'yoga', 골프: 'golf', 달리기: 'running', 한식: 'korean', 일식: 'japanese', 중식: 'chinese', 피자: 'pizza', 초밥: 'sushi', 버거: 'burger', 치킨: 'chicken', 국수: 'noodle' };
  const interest = text => INTERESTS.find(i => i[0] === text || i[3].includes(text));
  // 장소가 관심사와 맞으면 추천 문구를, 아니면 null을 돌려준다.
  function match(p, like) {
    const i = interest(like);
    if (i) return i[1].includes(p.label) ? i[2] || p.kind?.[2] || `${like} 즐기기` : null;
    const w = like.toLowerCase();
    return p.name.toLowerCase().includes(w) || (WORDS[w] && p.words.split(/[;,]/).map(s => s.trim()).includes(WORDS[w]))
      ? p.kind?.[2] || '들러 보기' : null;
  }

  const OTHER = [
    ['지하철역', t => t.railway === 'station' || t.station === 'subway'],
    ['관공서', t => t.amenity === 'townhall' || t.office === 'government'],
    ['병원', has('amenity', 'hospital', 'clinic')],
    ['학교', has('amenity', 'school', 'university', 'college')],
    ['건물', t => t.building],
  ];

  const rad = d => d * Math.PI / 180;
  function distance(a, b) {
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(h));
  }
  function direction(a, b) {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    const deg = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    return ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(deg / 45) % 8] + '쪽';
  }
  function away(a, b) {
    const m = distance(a, b);
    return m < 15 ? '바로 여기' : `${direction(a, b)} ${m < 1000 ? Math.round(m / 10) * 10 + 'm' : (m / 1000).toFixed(1) + 'km'}`;
  }

  function query(p, r) {
    const a = `(around:${r},${p.lat.toFixed(5)},${p.lon.toFixed(5)})`;
    return `[out:json][timeout:20];(` + [
      `nwr["amenity"~"^(library|cinema|theatre|arts_centre|community_centre|social_centre|cafe|restaurant|fast_food|food_court|marketplace|pharmacy|bank|atm|post_office|toilets|townhall|hospital|clinic|school|university|college)$"]`,
      `nwr["leisure"~"^(park|garden|nature_reserve|sports_centre|fitness_centre|fitness_station|swimming_pool|pitch|track|playground|dog_park)$"]["access"!~"^(private|no)$"]`,
      `nwr["tourism"~"^(viewpoint|attraction|museum|gallery)$"]`,
      `nwr["historic"]["name"]`,
      `nwr["shop"~"^(books|bakery|supermarket|mall|department_store|convenience|pet|clothes|shoes|gift|cosmetics|variety_store|music|musical_instrument)$"]`,
      `nwr["railway"="station"]`,
      `nwr["office"="government"]["name"]`,
      `wr["building"]["name"]`,
    ].map(s => s + a + ';').join('') + `);out center tags;`;
  }

  function parse(json) {
    const seen = new Set(), out = [];
    for (const e of json.elements || []) {
      const t = e.tags || {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
      if (lat == null || lon == null || /^(private|no)$/.test(t.access || '')) continue;
      const k = KINDS.find(k => k[3](t));
      const label = k ? k[1] : OTHER.find(o => o[1](t))?.[0];
      const name = t['name:ko'] || t.name || '';
      if (!label || (!k && !name)) continue;
      // 같은 장소가 점과 건물로 두 번 등록된 경우를 하나로 합친다.
      const key = name ? `${name}|${label}|${lat.toFixed(3)}|${lon.toFixed(3)}` : e.type + e.id;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id: e.type + e.id, lat, lon, name: name || label, named: !!name, label, kind: k || null, hours: t.opening_hours || '', words: [t.sport, t.cuisine].filter(Boolean).join(';').toLowerCase() });
    }
    return out;
  }

  // 지도 타일에 담긴 장소(OpenMapTiles poi)를 같은 형식으로 바꾼다. 장소 서버가 응답하지 않을 때 쓴다.
  const HISTORIC = ['monument', 'memorial', 'castle', 'ruins', 'archaeological_site', 'palace'];
  function fromTiles(features) {
    return parse({ elements: features.filter(f => f.geometry.type === 'Point').map(f => {
      const q = f.properties, s = q.subclass, [lon, lat] = f.geometry.coordinates;
      const tags = { name: q.name, 'name:ko': q['name:ko'], amenity: s, leisure: s, tourism: s, shop: s, sport: s };
      if (HISTORIC.includes(s)) tags.historic = s;
      if (q.class === 'railway' && ['station', 'subway'].includes(s)) tags.railway = 'station';
      return { type: 'tile', id: `${s}${lat.toFixed(5)},${lon.toFixed(5)}`, lat, lon, tags };
    }) });
  }

  const fits = (k, hour) => k[4].some(([s, e]) => (hour >= s && hour < e) || (hour + 24 >= s && hour + 24 < e));

  // 관심사에 맞는 곳, 그다음 가깝고 시간대에 맞는 곳을 먼저. '전체'에서는 같은 종류를 한 번만 추천해 겹치지 않게 한다.
  function recommend(places, from, { hour, group = '', radius = 500, limit = 6, exclude = '', likes = [] }) {
    const ranked = places.map(p => { const why = likes.map(l => [l, match(p, l)]).filter(x => x[1]); return { p, likes: why.map(x => x[0]), todo: why[0]?.[1] || p.kind?.[2] }; })
      .filter(({ p, todo }) => todo && p.id !== exclude && (!group || p.kind?.[0] === group))
      .map(x => ({ ...x, d: distance(from, x.p), now: !!x.p.kind && fits(x.p.kind, hour) }))
      .filter(x => x.d <= radius)
      .map(x => ({ ...x, score: (x.likes.length ? 2 : 0) + (x.now ? 1 : 0) - x.d / radius * 0.8 + (x.p.named ? 0.2 : 0) }))
      .sort((a, b) => b.score - a.score);
    if (group) return ranked.slice(0, limit);
    // 관심사와 맞는 종류는 두 곳까지, 나머지는 한 곳씩
    const used = {};
    return ranked.filter(x => (used[x.p.label] = (used[x.p.label] || 0) + 1) <= (x.likes.length ? 2 : 1)).slice(0, limit);
  }
  function nearby(places, from, radius, limit = 12, exclude = '') {
    return places.filter(p => p.named && p.id !== exclude).map(p => ({ p, d: distance(from, p) }))
      .filter(x => x.d <= radius).sort((a, b) => a.d - b.d).slice(0, limit);
  }

  // 반경 m미터 원을 지도용 다각형으로 바꾼다.
  function ring(c, m, o) {
    const pts = Array.from({ length: 65 }, (_, i) => {
      const a = i % 64 / 64 * 2 * Math.PI;
      return [c.lon + m * Math.cos(a) / (111320 * Math.cos(rad(c.lat))), c.lat + m * Math.sin(a) / 111320];
    });
    return { type: 'Feature', properties: { o }, geometry: { type: 'Polygon', coordinates: [pts] } };
  }
  function middle(g) {
    const pts = (g.type === 'MultiPolygon' ? g.coordinates.flat() : g.coordinates).flat();
    const mid = i => { const v = pts.map(p => p[i]); return (Math.min(...v) + Math.max(...v)) / 2; };
    return { lon: mid(0), lat: mid(1) };
  }

  const DAYS = { Mo: '월', Tu: '화', We: '수', Th: '목', Fr: '금', Sa: '토', Su: '일', PH: '공휴일', off: '휴무' };
  const hoursText = s => s.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off)\b/g, m => DAYS[m]);

  // ── 길 안내 ──
  const SIDE = { left: '왼쪽으로', right: '오른쪽으로', 'slight left': '왼쪽 방향으로', 'slight right': '오른쪽 방향으로', 'sharp left': '왼쪽으로 크게 꺾어', 'sharp right': '오른쪽으로 크게 꺾어', straight: '직진해서', uturn: '뒤로 돌아' };
  // 도로표지에 적힌 행선지. '50: 인천, 원주' → '인천·원주'
  const signpost = s => (s.destinations || '').replace(/(^|,\s*)[\w-]+:\s*/g, '$1').split(/,\s*/).filter(Boolean).slice(0, 2).join('·');
  const TURN = { left: '좌회전', right: '우회전', 'sharp left': '크게 좌회전', 'sharp right': '크게 우회전', uturn: '유턴' };
  // 소리로 하는 안내는 끊기지 않게 한 문장으로
  function stepSay(s) {
    const m = s.maneuver, name = signpost(s) || s.name, to = name ? `${name} 방향으로 ` : '';
    if (/roundabout|rotary/.test(m.type)) return `회전 교차로에서 ${to || '길을 따라 '}가세요.`;
    if (m.type === 'merge') return `${to}본선에 합류하세요.`;
    if (/ramp/.test(m.type)) return `${to}${/left/.test(m.modifier) ? '왼쪽' : '오른쪽'} ${s.exits ? s.exits.split(/[;,]/)[0] + '번 출구로 나가세요.' : '길로 빠지세요.'}`;
    return TURN[m.modifier] ? `${to}${TURN[m.modifier]}하세요.` : `${to}${/left/.test(m.modifier) ? '왼쪽 길로 가세요.' : /right/.test(m.modifier) ? '오른쪽 길로 가세요.' : '계속 직진하세요.'}`;
  }
  function stepText(s) {
    const m = s.maneuver, name = signpost(s) || s.name, road = name ? `${name} 방향으로 ` : '';
    if (m.type === 'arrive') return '목적지에 도착합니다';
    if (m.type === 'depart') return `${road}출발하세요`;
    if (/roundabout|rotary/.test(m.type)) return `회전 교차로를 지나 ${road}가세요`;
    const side = SIDE[m.modifier] || '계속', exit = s.exits ? `${s.exits.split(/[;,]/)[0]} 출구로 나가 ` : '', verb = m.type === 'merge' ? '합류하세요' : '가세요';
    return name ? `${side.replace(/ ?방향으로$|으로$/, '')}, ${exit}${name} 방향으로 ${verb}` : `${side} ${exit}${verb}`;
  }
  // 갈림길에서 앞으로 갈 수 있는 길들. 왼쪽부터, rel은 지금 가는 방향에서 꺾이는 각도다.
  function branches(x) {
    const { bearings = [], entry = [], in: i, out } = x || {};
    if (i === undefined || bearings[out] === undefined) return [];
    return bearings.map((b, k) => ({ rel: ((b - bearings[i] + 720) % 360) - 180, me: k === out, k })).filter(b => b.k !== i && (b.me || entry[b.k])).sort((a, b) => a.rel - b.rel);
  }
  // 빠지고, 갈라지고, 합류하는 곳은 꺾는 방향만으로 알기 어렵다. 어느 쪽 차로에서, 무슨 길로 이어지는지를 함께 말한다.
  function guideForks(steps, roads) {
    const COUNT = ['', '한', '두', '세', '네'], name = s => s.dest || s.road;
    steps.forEach((s, i) => {
      const split = /fork|ramp/.test(s.type), around = branches(s.fork), me = around.findIndex(b => b.me), near = around.filter(b => !b.me && Math.abs(b.rel - around[me]?.rel) <= 50);
      // 경로 서버가 말하는 쪽과 도로가 놓인 순서가 어긋나면(오른쪽이라는데 더 오른쪽에 길이 또 있음) 놓인 순서를 믿는다.
      const fwd = around.filter(b => Math.abs(b.rel) < 75), mine = fwd.findIndex(b => b.me);
      if (/fork|ramp/.test(s.type) && fwd.length === 2 && mine >= 0 && Math.abs(fwd[1].rel - fwd[0].rel) >= 5 && /left|right/.test(s.modifier) && /left/.test(s.modifier) !== (mine === 0)) s.modifier = Math.abs(fwd[mine].rel) < 8 ? 'straight' : mine ? 'slight right' : 'slight left';
      // 살짝 갈라지는 길인데 '우회전'이라고 하면 더 꺾이는 길을 찾게 된다
      if (s.tricky && !split && /^(left|right)$/.test(s.modifier) && Math.abs(around[me].rel) < 35) { s.modifier = 'slight ' + s.modifier; const way = `${name(s) ? name(s) + ' 방향, ' : ''}${/left/.test(s.modifier) ? '왼쪽' : '오른쪽'} 길로 가세요`; s.text = way; s.say = way + '.'; }
      const side = /left/.test(s.modifier) ? '왼쪽' : /right/.test(s.modifier) ? '오른쪽' : '';
      s.tricky = split || (!!near.length && !/depart|arrive|merge|roundabout|rotary/.test(s.type));
      if (!split && s.tricky && !name(s)) { // 이름 없는 길로 꺾는 갈림길
        const onto = roads.find(r => r.name && r.at >= s.at && r.at - s.at < 1500)?.name;
        if (onto) { s.say = `${onto} 방향, ${s.say}`; s.text = s.say.replace(/\.$/, ''); }
      }
      if (split || s.type === 'merge') {
        // 이름 없는 연결로면 그 길이 이어지는 첫 도로 이름을 쓴다
        const onto = name(s) || roads.find(r => r.name && r.at >= s.at && r.at - s.at < 2500)?.name || '', same = !s.dest && s.road && s.road === s.prior;
        let to = '';
        if (onto) to = same ? `${onto} 그대로, ` : `${onto} 방향, `;
        const which = fwd.length > 2 && mine > 0 && mine < fwd.length - 1 ? '가운데' : fwd.length > 2 && side ? '맨 ' + side : side;
        s.act = s.type === 'merge' ? `${side ? side + ' ' : ''}본선에 합류하세요` : /off ramp/.test(s.type) ? `${s.exit ? s.exit + '번 출구로' : `${which || '옆'}${which ? ' 길로' : '길로'}`} 빠지세요` : which ? `${which} 길로 가세요` : '직진하세요';
        s.say = `${to}${s.act}.`; s.text = `${to}${s.act}`;
        // 본선에서 미리 옮겨 둘 차로. 차로가 등록된 곳은 몇 개 차로인지까지 말한다.
        const lanes = s.fork?.lanes || [], ok = lanes.map(l => l.valid), n = ok.filter(Boolean).length, edge = side === '왼쪽' ? ok.slice(0, n) : ok.slice(-n || ok.length);
        const lane = side && n && n < ok.length && n < 5 && edge.every(Boolean) ? n === 1 ? `${side} 끝 차로를 타세요` : `${side} ${COUNT[n]} 개 차로 중 하나를 타세요` : side ? `${side} 차로로 옮기세요` : '';
        if (split && !side) s.early = '앞 갈림길에서 옆길로 빠지지 말고 직진하세요.';
        if (split && lane && which !== '가운데') s.early = `${/off ramp/.test(s.type) ? `앞에서 ${side}으로 빠지니` : `앞 갈림길에서 ${side}이니`}, ${lane}.`;
      }
    });
    // 바로 이어지는 갈림길은 앞 안내에 붙여 미리 알린다
    steps.forEach((s, i) => {
      const next = steps[i + 1], gap = next && next.at - s.at;
      if (i && next?.tricky && gap < 400) s.then = `이어서 ${Math.max(50, Math.round(gap / 50) * 50)}미터 뒤 ${/left/.test(next.modifier) ? '왼쪽' : /right/.test(next.modifier) ? '오른쪽' : '직진'}입니다.`;
    });
    return steps;
  }
  // OSRM 응답을 안내에 쓸 형태로: 좌표, 누적 거리, 단계별 시작 지점(출발점에서의 거리)
  // 길이가 긴 도로 이름 둘. 여러 경로를 구별해 부를 때 쓴다.
  function via(steps) {
    const sum = {};
    for (const s of steps) { const n = (s.name || s.ref || '').split(';')[0].trim(); if (n) sum[n] = (sum[n] || 0) + s.distance; }
    return Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(', ');
  }
  const toRoutes = json => (json.routes || []).map(r => toRoute(json, r));
  function toRoute(json, r = json.routes?.[0]) {
    if (json.code !== 'Ok' || !r || r.geometry.coordinates.length < 2) throw new Error('경로 없음');
    const pts = r.geometry.coordinates.map(([lon, lat]) => ({ lon, lat })), cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distance(pts[i - 1], pts[i]));
    const total = cum[cum.length - 1], steps = [], roads = [], duration = r.duration || total / 1.1;
    let at = 0, was = '';
    for (const s of r.legs[0].steps) {
      if ((roads[roads.length - 1]?.name ?? null) !== (s.name || '')) roads.push({ at, name: s.name || '' });
      // 길 이름만 바뀌거나 그대로 직진하는 곳은 안내하지 않는다.
      if (s.maneuver.modifier === 'straight' && /^(new name|continue|turn|notification)$/.test(s.maneuver.type)) { at += s.distance; was = s.name || was; continue; }
      steps.push({ at: s.maneuver.type === 'arrive' ? total : Math.min(at, total), text: stepText(s), say: stepSay(s), type: s.maneuver.type, modifier: s.maneuver.modifier, road: s.name || '', dest: signpost(s), exit: (s.exits || '').split(/[;,]/)[0], prior: was, fork: s.intersections?.[0] });
      was = s.name || was;
      at += s.distance;
    }
    guideForks(steps, roads);
    return { pts, cum, total, steps, roads, duration, via: via(r.legs[0].steps) };
  }
  // 경로의 그 지점이 속한 도로 이름. 이름이 등록되지 않은 길이면 빈 글자.
  const roadAt = (route, d) => { let name = ''; for (const r of route.roads || []) { if (r.at > d) break; name = r.name; } return name; };
  // 주소에서 '용산구 한강로동', '충주시 문주리'처럼 지금 지나는 동네만 뽑는다.
  function townOf(a) {
    if (!a) return '';
    const big = a.borough || a.city_district || a.county || a.city || '', small = a.suburb || a.town || a.village || a.quarter || '';
    return [...new Set([big, small])].filter(Boolean).join(' ');
  }
  function pointAt(route, d) {
    const { pts, cum, total } = route, x = Math.max(0, Math.min(d, total));
    let i = 1;
    while (i < cum.length - 1 && cum[i] < x) i++;
    const f = (x - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return { lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * f, lon: pts[i - 1].lon + (pts[i].lon - pts[i - 1].lon) * f };
  }
  function bearing(a, b) {
    const y = (b.lon - a.lon) * Math.cos(rad(a.lat)), x = b.lat - a.lat;
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  // 현재 위치를 경로에 맞춘다. 겹치는 길에서는 지금까지 온 거리(from)에 가까운 쪽을 고른다.
  function progress(route, p, from = 0) {
    const kx = 111320 * Math.cos(rad(p.lat)), ky = 111320;
    let best = null;
    for (let i = 1; i < route.pts.length; i++) {
      const a = route.pts[i - 1], b = route.pts[i];
      const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * ky, dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky;
      const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const off = Math.hypot(ax + f * dx, ay + f * dy), along = route.cum[i - 1] + f * (route.cum[i] - route.cum[i - 1]);
      const cost = off + Math.abs(along - from) * .05;
      if (!best || cost < best.cost) best = { cost, off, along };
    }
    const next = route.steps.findIndex((s, i) => i > 0 && s.at > best.along + 5);
    return { off: best.off, along: best.along, left: route.total - best.along, next: next < 0 ? route.steps.length - 1 : next };
  }

  // 카플레이는 웹앱을 띄울 수 없어, 카플레이를 지원하는 지도 앱에 목적지를 넘긴다.
  const carLinks = p => ({
    apple: `https://maps.apple.com/?daddr=${p.lat},${p.lon}&dirflg=d`,
    kakao: `https://map.kakao.com/link/to/${encodeURIComponent((p.name || '선택한 곳').replace(/,/g, ' '))},${p.lat},${p.lon}`,
  });

  // ── 말로 하는 명령 ──
  const ORDER = [/1번|일번|첫/, /2번|이번 거|두\s?번째/, /3번|삼번|세\s?번째/, /4번|사번|네\s?번째/, /5번|오번|다섯/, /6번|육번|여섯/];
  const CAR = /카플레이(로|에서|에)?|자동차로?|운전해서|운전|차로(?=\s|$)/;
  // 휴대폰이 알려 준 속도(m/s). 없으면 두 위치로 셈하되, GPS가 튄 정도의 움직임이면 0, 믿기 어려우면 null.
  function speedOf(given, last, now) {
    if (Number.isFinite(given) && given >= 0) return given < .6 ? 0 : given;
    const s = last ? (now.t - last.t) / 1000 : 0;
    if (!(s >= .5 && s <= 10) || Math.max(now.acc, last.acc) > 30) return null;
    const d = distance(last, now), v = d / s;
    return d < Math.max(3, now.acc / 2) ? (s >= 3 || v < 3 ? 0 : null) : v > 60 ? null : v;
  }
  // 쉬지 않고 운전한 시간(ms)을 센다. 10분 넘게 서 있거나 앱이 꺼져 있었으면 처음부터. 2시간이 되면, 그 뒤로는 30분마다 due.
  function driving(st, moving, now) {
    const gap = st.last ? now - st.last : 0;
    st.last = now;
    if (gap > 600000) Object.assign(st, { sum: 0, told: 0, stop: 0 });
    if (moving) { st.stop = 0; if (gap < 60000) st.sum = (st.sum || 0) + gap; } else if (now - (st.stop ||= now) >= 600000) Object.assign(st, { sum: 0, told: 0 });
    const due = moving && st.sum >= 7200000 && st.sum - (st.told || -1e9) >= 1800000;
    if (due) st.told = st.sum;
    return due;
  }
  // 운전 중에 묻는 말. 길 찾기 명령보다 먼저 살핀다.
  const ASK = [
    ['rest', /^(?!.*까지).*(휴게소|쉼터|쉬(어|고)|쉴\s?(곳|데)|졸(려|음|린)|피곤)/],
    ['limit', /제한\s?속도|속도\s?제한/],
    ['speed', /(?<!제한\s?)속도|시속|몇\s?킬로(?=로|야|지|니|냐)/],
    ['cctv', /씨\s?씨\s?티\s?비|시\s?시\s?티\s?비|씨시티비|cctv/i],
    ['cause', /왜.*(막|밀|정체|안\s?가|느려)|정체|(막히|밀리)(?=네|나|는|니|지|어|고|$|\s|\?)|막혀|밀려/],
    ['history', /사고.*(많|다발|이력|자주)/],
    ['traffic', /(사고|공사|통제|행사|돌발).*(있|났|나|어디|뭐|몇|\?)|교통\s?(정보|상황|방송)/],
    ['lane', /(몇|어느|무슨)\s?차(로|선)|차(로|선)\s?(변경|바꿔|바꾸|옮)/],
    ['eta', /얼마나\s?(남|걸|더)|몇\s?(분|시간|킬로)|언제\s?도착|도착.*(언제|몇\s?시)|몇\s?시.*도착/],
    ['weather', /날씨|비\s?(와|오)|눈\s?(와|오)|미끄/],
    ['next', /다음\s?(안내|길|회전|에|은|이정표|뭐|어디)|어느\s?쪽|어디서\s?(꺾|돌|회전|빠)|(좌회전|우회전|유턴|피턴|P턴).*(어디|언제|있)/i],
  ];
  const WALK = /걸어서?(\s?가(자|는|기))?(?=\s|$)|도보로?/;
  function command(text) {
    if (/(소리|볼륨|음량|목소리)/.test(text)) {
      const by = /줄여|작게|낮춰|낮게|크다|큰데|너무\s?커|시끄/.test(text) ? -1 : /키워|크게|높여|안\s?들|작다|작아/.test(text) ? 1 : 0;
      if (by) return { type: 'volume', by };
    }
    const mark = text.match(/(?:여기|지금|현재).*?(집|회사)(?:으로|로)\s*(?:등록|저장|설정|해)/);
    if (mark) return { type: 'mark', name: mark[1] };
    const base = text.trim().match(/^(?:이제\s?|우리\s?)?(집|회사)(?:으로|까지|에|로)?\s*(?:가자|갈래|가고\s?싶어|가줘|안내.*|데려.*|출발)?[.!?]?$/);
    if (base || /퇴근|출근/.test(text)) return { type: 'base', name: base?.[1] || (/퇴근/.test(text) ? '집' : '회사') };
    // 가는 중에 길이나 목적지를 바꾼다
    const turn = text.match(/(?:목적지|도착지)(?:를|을|는)?\s*(.+?)\s*(?:으로|로)?\s*(?:바꿔|변경|바꾸|바꿀|수정)/);
    if (turn) return { type: 'trip', from: '', to: turn[1].replace(/(으로|로)$/, '').trim(), brief: false };
    if (/전체\s?(경로|길|구간)|(경로|길)\s?전체/.test(text)) return { type: 'whole' };
    if (/(경로|길|목적지|도착\s?시간|여기|이거).*(공유|보내\s?줘)|^공유/.test(text)) return { type: 'share' };
    if (/재\s?(탐색|설정)|(경로|길).*(다시\s?(찾|검색|잡|짜)|바꿔|바꾸|변경|새로)|다시\s?(탐색|검색)|(다른|딴)\s?(길|경로)|우회/.test(text)) return { type: 'reroute', other: /다른|딴|우회/.test(text) };
    if (/거기|그리로|그쪽으로/.test(text) && /가|안내/.test(text)) return { type: 'there' };
    // 지금 지나는 곳에 대한 질문
    if (!/까지|추천|할\s?만|할까|하지|하면|먹|놀|위험|사고|공사|속도|막혀|CCTV/i.test(text)) {
      if (/(여기|지금|이\s?(길|도로|동네|다리|곳)|현재).*(어디|이름|무슨\s?(동|길|도로))|어느\s?(동네|동|구|도시)|무슨\s?(동네|동이|길이|도로)|어디\s?(쯤|지나)/.test(text)) return { type: 'where' };
      if (/(여기|이\s?(동네|곳|근처|지역|건물|다리|산|강|주변)|저\s?(건물|산|강|다리|곳|섬)|저기|저거|저게|지나(는|가는|고)|방금|(오른|왼)쪽에?).*(뭐|뭔|무엇|무슨|유명|역사|유래|설명|이야기|얘기|소개|볼거리|알려)|^(또|다른)\s?(뭐|거|곳|이야기|얘기)/.test(text)) return { type: 'story' };
      const about = text.trim().match(/^(.{2,20}?)(?:에\s?(?:대해|관해)|의?\s?(?:역사|유래)|(?:이|가|은|는|란|이란)\s?(?:뭐|뭔|무엇|어떤\s?곳))/);
      if (about && !/^(내|오늘|지금|다음|앞|관심사)/.test(about[1])) return { type: 'topic', name: about[1].trim() };
    }
    const ask = ASK.find(([, r]) => r.test(text));
    if (ask && !/브리핑|까지.*(가자|안내|데려)/.test(text)) return { type: 'ask', about: ask[0] };
    if (WALK.test(text)) return { ...command(text.replace(WALK, ' ') + ' 가자'), walk: true };
    if (CAR.test(text)) return { ...command(text.replace(CAR, ' ') + ' 가자'), car: true, carplay: /카플레이/.test(text) };
    const t = text.trim().replace(/[.?!]/g, '');
    const go = /안내|가자|가고|데려|길\s?찾/.test(t);
    if (/그만|멈춰|정지|종료|중지|안내\s?끝/.test(t)) return { type: 'stop' };
    const trip = t.match(/^(.+?)(?:에서|부터|(?<=여기)서)\s*(.+?)(?:까지|으로)(?:\s|$)/);
    if (trip && !/근처|주변|관심사/.test(trip[1])) return { type: 'trip', from: /^(여기|내 위치|현재 위치|지금)/.test(trip[1]) ? '' : trip[1].trim(), to: trip[2].trim(), brief: /브리핑|살펴|미리|위험/.test(t) };
    if (/건너\s?뛰|스킵|생략|바로\s?(출발|시작)|브리핑\s?(없이|말고|필요\s?없)/.test(t)) return { type: 'skip' };
    if (/브리핑/.test(t)) return { type: 'brief' };
    if (/위험|주의|조심|앞에\s?(뭐|무엇)/.test(t)) return { type: 'ahead' };
    if (/미리/.test(t)) return { type: 'preview' };
    if (/관심사/.test(t)) {
      const name = t.replace(/내|관심사|에서|에|으로|로|추가|등록|삭제|제거|빼|넣어|해|줘|를|을/g, ' ').trim();
      return name ? { type: 'like', name, off: /삭제|제거|빼/.test(t) } : { type: 'unknown' };
    }
    if (/3\s?(d|디)|삼디|쓰리디|입체/i.test(t)) return { type: 'dim', flat: false };
    if (/2\s?(d|디)|투디|평면/i.test(t)) return { type: 'dim', flat: true };
    if (/(여기|지금).*어디|내 위치|현재 위치/.test(t)) return { type: 'where' };
    const n = ORDER.findIndex(r => r.test(t));
    if (n >= 0) return { type: 'pick', n, go };
    const q = t.replace(/가장|제일|가까운|근처|주변|에서|에 있는|좀|나를|안내|시작|부탁|찾아|알려|보여|데려다|데려가|길\s?찾기|가자|가고|마시고|먹고|보고|하고|싶어|싶은데|어디야|어디|있어|있나|해\s?줘|줘|요$/g, ' ').replace(/\s+/g, ' ').trim();
    if (!q) return go ? { type: 'go' } : { type: 'unknown' };
    if (/추천|뭐|할\s?만/.test(q)) return { type: 'recommend' };
    return { type: 'find', q, go };
  }
  // 검색 결과를 목적지 후보로 정리한다. 이름이 맞는 곳만 남기고, 한 곳에 딸린 정류장·출입구는 하나로 묶는다.
  const KIND = { cafe: '카페', restaurant: '음식점', fast_food: '음식점', marketplace: '시장', hospital: '병원', school: '학교', university: '대학교', bus_stop: '버스 정류장', station: '역', hotel: '숙소', parking: '주차장', fuel: '주유소', bank: '은행', pharmacy: '약국', bakery: '빵집', supermarket: '마트', convenience: '편의점', park: '공원', museum: '박물관', townhall: '관공서', administrative: '지역' };
  function picks(rows, q, from, past = []) {
    const flat = t => (t || '').replace(/\s/g, ''), want = flat(q), address = /\d(번지|번길)?$/.test(q.trim());
    let list = rows.filter(r => r.type !== 'construction').map(r => {
      const all = (r.display_name || '').split(', '), name = r.name || all[0], place = all.slice(all[0] === name ? 1 : 0).filter(x => !/^\d{5}$|^대한민국$/.test(x)).reverse();
      const road = all.find(x => /[가-힣\d](로|길)$/.test(x)), no = all.find(x => /^(지하)?\d{1,4}(-\d+)?$/.test(x));
      return { name, lat: +r.lat, lon: +r.lon, full: r.display_name || '', area: place.slice(0, 3).join(' '), dong: place[2] || place[1] || place[0] || '', road: road ? road + (no ? ' ' + no : '') : '', kind: KIND[r.type] || '', stop: /^(highway|railway|public_transport|junction)$/.test(r.category), halt: r.type === 'bus_stop', admin: r.category === 'boundary', exact: flat(name) === want || (r.category === 'boundary' && want.length > 1 && flat(name).startsWith(want)) };
    });
    if (address) return list.slice(0, 1).map(p => ({ ...p, name: q }));
    const exact = list.some(p => p.exact);
    if (exact) list = list.filter(p => p.exact);
    for (const p of list) p.d = from ? distance(from, p) : null;
    if (exact) list.sort((a, b) => a.halt - b.halt || (a.d ?? 0) - (b.d ?? 0));
    const kept = [];
    for (const p of [...past.map(r => ({ ...r, full: '', past: true, d: from ? distance(from, r) : null })), ...list]) {
      const twin = kept.find(k => k.all.some(m => distance(m, p) < (m.stop || p.stop ? 700 : 80)));
      if (!twin) { kept.push({ ...p, all: [p] }); continue; }
      twin.all.push(p);
      if (twin.past && !twin.area) Object.assign(twin, { area: p.area, dong: p.dong, road: p.road, kind: p.kind, full: p.full, stop: p.stop });
    }
    return kept.map(({ all, ...p }) => p);
  }
  // '스타벅스 강남점'처럼 지점 이름으로 못 찾으면 이렇게 바꿔 한 번 더 찾는다.
  const looser = q => { const m = q.trim().match(/^(.+?)\s+(\S+)점$/); return !m ? '' : /^(본|지|분|직영)$/.test(m[2]) ? m[1] : `${m[1]} ${m[2]}`; };
  // 그 시각 그곳의 해: 지평선 위 높이(alt)와 북쪽에서 시계 방향으로 잰 방향(dir), 도 단위.
  function sun(p, time) {
    const r = Math.PI / 180, d = time / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * r, q = 280.459 + .98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = (23.439 - 3.6e-7 * d) * r;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const h = ((280.46061837 + 360.98564736629 * d + p.lon) % 360) * r - ra, lat = p.lat * r;
    const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h));
    const dir = Math.atan2(-Math.sin(h) * Math.cos(dec), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(h) * Math.sin(lat));
    return { alt: alt / r, dir: (dir / r + 360) % 360 };
  }
  // '맛집', '카페'처럼 종류를 말한 것인가. 아니면 가려는 곳의 이름으로 본다.
  const isKind = q => !!interest(q.trim()) || /(맛집|카페|식당|술집|놀거리|볼거리|놀\s?곳|갈\s?만한\s?곳)$/.test(q.trim());
  function find(places, from, q) {
    const words = [...new Set([q, q.replace(/(으로|까지|을|를|로|에|이|가)$/, ''), ...q.split(' ')])].filter(w => w.length > 1 || interest(w));
    for (const w of words) {
      const hit = places.filter(p => p.name.includes(w) || p.label.includes(w) || match(p, w))
        .map(p => ({ p, d: distance(from, p), exact: p.name === w })).sort((a, b) => b.exact - a.exact || a.d - b.d)[0];
      if (hit) return hit.p;
    }
    return null;
  }

  // 화면 글을 사람이 말하듯 바꾼다. 괄호와 기호를 풀고 '-습니다'를 '-어요'로.
  const TALK = [[/시작합니다/g, '시작할게요'], [/찾습니다/g, '찾아볼게요'], [/있습니다/g, '있어요'], [/없습니다/g, '없어요'], [/했습니다/g, '했어요'], [/마쳤습니다/g, '마쳤어요'], [/도착합니다/g, '도착해요'], [/합니다/g, '해요'], [/됩니다/g, '돼요'],
    [/갈라집니다/g, '갈라져요'], [/꺾습니다/g, '꺾어요'], [/만납니다/g, '만나요'], [/지납니다/g, '지나가요'], [/건넙니다/g, '건너요'], [/않습니다/g, '않아요'], [/않았습니다/g, '않았어요'], [/같습니다/g, '같아요'], [/바꿨습니다/g, '바꿨어요'], [/넣었습니다/g, '넣었어요'], [/뺐습니다/g, '뺐어요'], [/엽니다/g, '열게요'],
    [/(.)입니다/g, (_, c) => c + ((c.charCodeAt(0) - 0xac00) % 28 > 0 || !/[가-힣]/.test(c) ? '이에요' : '예요')]];
  function spoken(text) {
    let t = text.replace(/\(([^)]*)\)/g, ', $1,').replace(/\s*·\s*/g, ', ').replace(/(\d+(?:\.\d+)?)km\b/g, '$1킬로미터').replace(/(\d+)m\b/g, '$1미터').replace(/(\d{3,})미터/g, (_, n) => `${Math.round(n / 50) * 50}미터`).replace(/(\d)\.0킬로/g, '$1킬로');
    for (const [a, b] of TALK) t = t.replace(a, b);
    return t.replace(/,\s*([.,])/g, '$1').replace(/\s+/g, ' ').trim();
  }
  // 기기에 있는 한국어 목소리를 자연스러운 순서로 늘어놓는다.
  function voices(list) {
    const score = v => (/natural|neural|online/i.test(v.name) ? 50 : 0) + (/premium|프리미엄/i.test(v.name + v.voiceURI) ? 45 : 0) + (/enhanced|고품질|향상/i.test(v.name + v.voiceURI) ? 40 : 0) + (/siri/i.test(v.name + v.voiceURI) ? 35 : 0) + (/google/i.test(v.name) ? 30 : 0) + (/yuna|유나|sunhi|injoon|hyunsu/i.test(v.name) ? 10 : 0) - (/compact|eloquence|espeak|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley/i.test(v.name + v.voiceURI) ? 40 : 0);
    return list.filter(v => /^ko/i.test(v.lang)).sort((a, b) => score(b) - score(a));
  }
  // 공유 링크: 주소의 # 뒤에 목적지(와 직접 적은 출발지)를 담는다. # 뒤는 서버로 전송되지 않는다.
  function packTrip({ to, from, mode }) {
    const p = x => `${x.lat.toFixed(5)},${x.lon.toFixed(5)},${x.name}`, q = new URLSearchParams({ to: p(to) });
    if (from) q.set('from', p(from));
    if (mode === 'walk') q.set('by', 'walk');
    return '#' + q;
  }
  // 남이 만든 링크일 수 있으니 좌표는 우리나라 안, 이름은 짧은 글자만 받는다.
  function openTrip(hash) {
    const q = new URLSearchParams(String(hash || '').replace(/^#/, '')), p = s => {
      const m = /^(-?\d{1,3}(?:\.\d{1,8})?),(-?\d{1,3}(?:\.\d{1,8})?),(.+)$/s.exec(s || '');
      if (!m) return null;
      const lat = +m[1], lon = +m[2], name = m[3].replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
      return lat > 32 && lat < 39.5 && lon > 124 && lon < 132.5 && name ? { lat, lon, name } : null;
    };
    const to = p(q.get('to')), from = p(q.get('from'));
    return to && !(q.has('from') && !from) ? { to, from, mode: q.get('by') === 'walk' ? 'walk' : 'car' } : null;
  }
  const api = { branches, sun, picks, looser, isKind, roadAt, townOf, packTrip, openTrip, spoken, speedOf, driving, voices, carLinks, toRoute, toRoutes, pointAt, bearing, progress, command, find, GROUPS, INTERESTS, match, fromTiles, distance, direction, away, query, parse, recommend, nearby, ring, middle, hoursText };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
