// 자연스러운 목소리를 만드는 일꾼. 화면과 따로 돌아서 지도가 버벅이지 않는다.
/* global importScripts, ort, VoiceFiles */
importScripts('voice-files.js', 'vendor/ort.wasm.min.js');
const BOX = 'nearby-voice', key = p => 'https://voice.local/' + p;
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL('vendor/', self.location.href).href;
let engine = null;

async function download(post) {
  const box = await caches.open(BOX), parts = Object.values(VoiceFiles.files).flat(), total = parts.reduce((n, p) => n + p[1], 0);
  let got = 0;
  for (const [path, size, print] of parts) {
    if (!await box.match(key(path))) {
      let bytes = null, last;
      for (const host of VoiceFiles.hosts) {
        try {
          const r = await fetch(host + path);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const t = await r.text(), raw = atob(t.slice(t.indexOf('"') + 1, t.lastIndexOf('"'))), b = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
          const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
          if (b.length !== size || hash !== print) throw new Error('지문이 다름: ' + path);
          bytes = b; break;
        } catch (e) { last = e; }
      }
      if (!bytes) throw last;
      await box.put(key(path), new Response(bytes)); // 중간에 끊겨도 받은 조각은 남는다
    }
    got += size; post(got / total);
  }
}
async function file(name) {
  const box = await caches.open(BOX), parts = VoiceFiles.files[name], out = new Uint8Array(parts.reduce((n, p) => n + p[1], 0));
  let at = 0;
  for (const [path, size] of parts) { const r = await box.match(key(path)); if (!r) throw new Error('목소리 파일이 없음'); out.set(new Uint8Array(await r.arrayBuffer()), at); at += size; }
  return out;
}
async function load() {
  const cfg = JSON.parse(new TextDecoder().decode(await file('tts.json'))), index = new Int32Array((await file('unicode_indexer.bin')).buffer);
  const style = (await file('voice.bin')).buffer, [n, a, b, , c, d] = new BigInt64Array(style, 0, 6), N = Number(n), A = Number(a), B = Number(b), C = Number(c), D = Number(d);
  const styles = { N, ttl: i => new ort.Tensor('float32', new Float32Array(style, 48 + i * A * B * 4, A * B).slice(), [1, A, B]), dp: i => new ort.Tensor('float32', new Float32Array(style, 48 + N * A * B * 4 + i * C * D * 4, C * D).slice(), [1, C, D]) };
  const open = async name => ort.InferenceSession.create(await file(name), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); // 하나씩 열어 메모리를 아낀다
  return { cfg, index, styles, dur: await open('duration_predictor.onnx'), enc: await open('text_encoder.onnx'), est: await open('vector_estimator.onnx'), voc: await open('vocoder.onnx') };
}
async function speak({ text, who, speed, steps }) {
  const e = engine ||= await load(), { cfg, index, styles } = e, rate = cfg.ae.sample_rate, hop = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor, dim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  const t = `<ko>${text.normalize('NFKD').replace(/\s+/g, ' ').trim().replace(/([^.!?,])$/, '$1.')}</ko>`, L = t.length, F = (data, dims) => new ort.Tensor('float32', data, dims);
  const ids = new ort.Tensor('int64', BigInt64Array.from(t, ch => BigInt(Math.max(0, index[ch.charCodeAt(0)]))), [1, L]), mask = F(new Float32Array(L).fill(1), [1, 1, L]), ttl = styles.ttl(who % styles.N);
  const sec = (await e.dur.run({ text_ids: ids, style_dp: styles.dp(who % styles.N), text_mask: mask })).duration.data[0] / speed;
  const { text_emb } = await e.enc.run({ text_ids: ids, style_ttl: ttl, text_mask: mask });
  const T = Math.ceil(sec * rate / hop), size = dim * T, lm = F(new Float32Array(T).fill(1), [1, 1, T]);
  let x = new Float32Array(size);
  for (let i = 0; i < size; i++) x[i] = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  for (let i = 0; i < steps; i++) x = (await e.est.run({ noisy_latent: F(x, [1, dim, T]), text_emb, style_ttl: ttl, latent_mask: lm, text_mask: mask, current_step: F(new Float32Array([i]), [1]), total_step: F(new Float32Array([steps]), [1]) })).denoised_latent.data;
  const wav = (await e.voc.run({ latent: F(x, [1, dim, T]) })).wav_tts.data, n = Math.min(wav.length, Math.floor(sec * rate)), pcm = new Int16Array(n);
  let peak = .05;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(wav[i]));
  const up = Math.min(3, .8 / peak); // 목소리마다 다른 크기를 맞춘다
  for (let i = 0; i < n; i++) pcm[i] = Math.max(-1, Math.min(1, wav[i] * up)) * 32767;
  return { pcm, rate };
}
let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  chain = chain.then(async () => {
    try {
      if (data.type === 'download') { await download(part => self.postMessage({ type: 'progress', part })); self.postMessage({ type: 'downloaded' }); }
      else { const r = await speak(data); self.postMessage({ type: 'clip', id: data.id, ...r }, [r.pcm.buffer]); }
    } catch (e) { self.postMessage({ type: 'failed', id: data.id, what: data.type, error: String(e?.message || e) }); }
  });
};
