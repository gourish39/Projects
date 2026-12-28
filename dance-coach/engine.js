// Scoring for two dancers. Works in the browser (window.Engine) and in Node.
// track = {fps, t0, aspect, A:[frame|null], B:[...]}; aspect = frame height / width.
// frame = 13 points as [x0,y0,x1,y1,...], each 0..1 of the video frame.
(function (root) {
  const KEEP = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  // indexes into KEEP: nose, shoulders L/R, elbows, wrists, hips, knees, ankles
  const ARMS = [[1, 3], [3, 5], [2, 4], [4, 6]], LEGS = [[7, 9], [9, 11], [8, 10], [10, 12]];
  const BONES = [[1, 2], [1, 7], [2, 8], [7, 8], ...ARMS, ...LEGS];
  const TWIN = [2, 3, 0, 1]; // the same segment on the other side of the body
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
  const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN;

  function points(f, asp) {
    const p = [];
    for (let i = 0; i < 13; i++) p.push([f[2 * i], f[2 * i + 1] * asp]);
    return p;
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const torso = p => dist(mid(p[1], p[2]), mid(p[7], p[8]));

  // Prepare a track: convert to square units and drop detections that are not the dancer.
  function prepare(track) {
    const out = { fps: track.fps, t0: track.t0 || 0 };
    for (const who of ['A', 'B']) {
      const ps = track[who].map(f => f && points(f, track.aspect));
      const typical = median(ps.filter(Boolean).map(torso));
      const ok = ps.map(p => p && mid(p[7], p[8])[1] - mid(p[1], p[2])[1] > typical * 0.55 ? p : null), hub = p => mid(mid(p[1], p[2]), mid(p[7], p[8]));
      // (Hips must be well below shoulders, or it is not a standing dancer.)
      // A body cannot teleport. Cut the track where it jumps and drop pieces under 0.8 s:
      // they are usually furniture mistaken for a dancer who has stepped out of shot.
      let run = [];
      const close = () => { if (run.length < track.fps * 0.8) run.forEach(i => ok[i] = null); run = []; };
      for (let i = 0, prev = null; i < ok.length; i++) {
        if (!ok[i]) { if (prev === null || i - prev > 2) close(); continue; }
        if (run.length && dist(hub(ok[prev]), hub(ok[i])) > typical * 0.6 * (i - prev)) close();
        run.push(i); prev = i;
      }
      close();
      out[who] = ok;
    }
    return out;
  }

  function limbDiff(p, q, segs, facing) {
    const tp = torso(p), tq = torso(q);
    let sum = 0, weight = 0;
    segs.forEach(([a, b], i) => {
      const [c, d] = facing ? segs[TWIN[i]] : [a, b];
      const v = [p[b][0] - p[a][0], p[b][1] - p[a][1]], w = [q[d][0] - q[c][0], q[d][1] - q[c][1]];
      if (facing) w[0] = -w[0];
      let ang = Math.abs(Math.atan2(v[1], v[0]) - Math.atan2(w[1], w[0]));
      if (ang > Math.PI) ang = 2 * Math.PI - ang;
      // A limb pointing at the camera looks short and its angle is unreliable: count it less.
      const k = Math.min(1, Math.hypot(...v) / tp / 0.35, Math.hypot(...w) / tq / 0.35);
      sum += ang * 180 / Math.PI * k; weight += k;
    });
    return weight > 0.5 ? sum / weight : NaN;
  }
  const toScore = deg => Math.max(0, Math.round(100 * (1 - deg / 90)));

  function diffAt(T, i, facing, shift = 0) {
    const p = T.A[i], q = T.B[i + shift];
    if (!p || !q) return NaN;
    const a = limbDiff(p, q, ARMS, facing), l = limbDiff(p, q, LEGS, facing);
    return isNaN(a) ? NaN : isNaN(l) ? a : 0.75 * a + 0.25 * l;
  }

  // How well the two dancers match between times s and e.
  function section(T, s, e, facing) {
    const i0 = Math.max(0, Math.round((s - T.t0) * T.fps)), i1 = Math.min(T.A.length, Math.round((e - T.t0) * T.fps));
    const at = shift => {
      const d = [];
      for (let i = i0; i < i1; i++) { const v = diffAt(T, i, facing, shift); if (!isNaN(v)) d.push(v); }
      return d;
    };
    const base = at(0), need = Math.max(3, (i1 - i0) * 0.4);
    const r = { score: null, lag: 0, A: null, B: null };
    if (base.length >= need) {
      const deg = mean(base);
      r.score = toScore(deg);
      // Would the match improve if one dancer moved a little earlier or later?
      let best = deg;
      for (let k = -Math.round(T.fps * 0.45); k <= T.fps * 0.45; k++) {
        const d = at(k);
        if (d.length >= need && mean(d) < best) { best = mean(d); r.lag = k / T.fps; }
      }
      if (deg - best < 7 || Math.abs(r.lag) < 0.19) r.lag = 0; // too small a gain to call it a timing problem
    }
    for (const who of ['A', 'B']) {
      const ps = T[who].slice(i0, i1).filter(Boolean);
      if (ps.length < need) continue;
      const high = p => { const y = mid(p[1], p[2])[1]; return mean([(y - p[5][1]) / torso(p), (y - p[6][1]) / torso(p)]); };
      const hs = ps.map(high).sort((x, y) => x - y);
      r[who] = {
        reach: hs[Math.floor(hs.length * 0.9)],
        stance: median(ps.map(p => Math.abs(p[11][0] - p[12][0]) / torso(p))),
        size: median(ps.map(torso)),
        // share of the time the dancer is lost or has an arm past the edge
        out: mean(T[who].slice(i0, i1).map(p => !p || [1, 2, 3, 4, 5, 6].some(k => p[k][0] < 0.01 || p[k][0] > 0.99) ? 1 : 0)),
      };
    }
    return r;
  }

  // Plain-language advice from the measurements. n = {A:name, B:name}
  function advice(r, n, facing) {
    if (r.score === null) return [{ w: 50, text: 'One of you was out of shot or hidden here, so this part has no score. Move the camera back.' }];
    const out = [], { A, B } = r;
    if (r.lag && !(A && A.out > 0.5) && !(B && B.out > 0.5)) {
      const late = r.lag > 0 ? 'B' : 'A';
      out.push({ w: 40, text: `${n[late]} looks about ${Math.abs(r.lag).toFixed(1)} s behind ${n[late === 'A' ? 'B' : 'A']}. Count this part out loud together.` });
    }
    if (A && B) {
      const reach = A.reach - B.reach;
      if (Math.abs(reach) > 0.3 && Math.max(A.reach, B.reach) > 0) {
        const low = reach < 0 ? 'A' : 'B';
        out.push({ w: 35 * Math.abs(reach) + 10, text: `${n[low]}'s hands stay lower than ${n[low === 'A' ? 'B' : 'A']}'s. Agree one height and both hit it.` });
      }
      const st = A.stance - B.stance;
      if (!facing && Math.abs(st) > 0.45) {
        const narrow = st < 0 ? 'A' : 'B';
        out.push({ w: 20, text: `${n[narrow]}'s feet are much closer together than ${n[narrow === 'A' ? 'B' : 'A']}'s. Pick one stance width.` });
      }
      for (const w of ['A', 'B']) if (r[w].out > 0.3) out.push({ w: 15, text: `${n[w]} is cut off at the edge of the picture. Stay closer to the middle.` });
    }
    if (!out.length) out.push({ w: 0, text: r.score >= 75 ? 'Good match. Keep it.' : 'Arms point in different directions here. Slow it down and copy one version.' });
    return out.sort((x, y) => y.w - x.w);
  }

  // Advice for one dancer (me = 'A' or 'B') compared with their partner.
  function soloAdvice(r, me, partner) {
    const you = me === 'A' ? 'B' : 'A';
    if (!r[me]) return [{ w: 50, text: 'You were out of shot here, so this part has no score. Move the camera back.' }];
    if (r.score === null) return [{ w: 50, text: `${partner} was out of shot in the first rehearsal here, so there is nothing to compare with.` }];
    const out = [], m = r[me], p = r[you], cut = m.out > 0.5 || p.out > 0.5;
    if (r.lag && !cut) out.push({ w: 40, text: (r.lag > 0) === (me === 'B') ? `You are about ${Math.abs(r.lag).toFixed(1)} s late. Start the move sooner.` : `You are about ${Math.abs(r.lag).toFixed(1)} s early. Wait for the count.` });
    const reach = m.reach - p.reach, st = m.stance - p.stance;
    if (Math.abs(reach) > 0.3 && Math.max(m.reach, p.reach) > 0) out.push({ w: 35 * Math.abs(reach) + 10, text: reach < 0 ? `Your hands stay lower than ${partner}'s. Reach higher.` : `Your hands go higher than ${partner}'s. Bring them down a little, or agree to both go high.` });
    if (Math.abs(st) > 0.45) out.push({ w: 20, text: st < 0 ? `Your feet are closer together than ${partner}'s. Step wider.` : `Your feet are wider apart than ${partner}'s. Step a little narrower.` });
    if (m.out > 0.3) out.push({ w: 15, text: 'You are cut off at the edge of the picture. Stay closer to the middle.' });
    if (!out.length) out.push({ w: 0, text: r.score >= 75 ? 'Good match. Keep it.' : `Your arms point in different directions from ${partner}'s. Slow it down and compare the two outlines.` });
    return out.sort((x, y) => y.w - x.w);
  }

  // ---- Lining up two recordings by their music ----
  // Sound picture: loudness in 24 pitch bands, 50 times a second. Each band is compared with its own
  // average over the surrounding two seconds, so volume, speaker and room matter less than the tune.
  function envelope(x, rate) {
    const N = 2048, hop = rate / 50, n = Math.max(0, Math.floor((x.length - N) / hop)), B = 24;
    const win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
    const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
    const rev = new Uint16Array(N); for (let i = 0; i < N; i++) rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? N / 2 : 0);
    const edge = Array.from({ length: B + 1 }, (_, b) => Math.round(150 * Math.pow(6000 / 150, b / B) * N / rate));
    const raw = Array.from({ length: B }, () => new Float32Array(n)), re = new Float32Array(N), im = new Float32Array(N);
    for (let f = 0; f < n; f++) {
      const o = Math.round(f * hop);
      for (let i = 0; i < N; i++) { re[rev[i]] = x[o + i] * win[i]; im[i] = 0; }
      for (let len = 2; len <= N; len *= 2) for (let i = 0, h = len / 2, st = N / len; i < N; i += len) for (let j = 0; j < h; j++) {
        const c = cos[j * st], d = sin[j * st], q = i + j + h, p = i + j, r = re[q] * c - im[q] * d, m = re[q] * d + im[q] * c;
        re[q] = re[p] - r; im[q] = im[p] - m; re[p] += r; im[p] += m;
      }
      for (let b = 0; b < B; b++) { let e = 0; const z = Math.max(edge[b] + 1, edge[b + 1]); for (let k = edge[b]; k < z; k++) e += re[k] * re[k] + im[k] * im[k]; raw[b][f] = Math.log(1e-4 + e / (z - edge[b])); }
    }
    return raw.map(r => {
      const sum = new Float64Array(n + 1); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + r[i];
      const o = r.map((v, i) => { const a = Math.max(0, i - 50), z = Math.min(n, i + 51); return v - (sum[z] - sum[a]) / (z - a); });
      const sd = Math.sqrt(o.reduce((t, v) => t + v * v, 0) / Math.max(1, n)) || 1;
      return o.map(v => Math.max(-3, Math.min(3, v / sd)));
    });
  }
  // Returns {offset, sure}: event at time t in ref happens at t + offset in take.
  // Only ref[s..e] is used, since the ends of a clip are usually chatter.
  function align(ref, take, s, e) {
    const a = Math.floor(s * 50), z = Math.min(ref[0].length, Math.floor(e * 50)), res = [];
    for (let k = -z + 250; k < take[0].length - a - 250; k++) {
      let sum = 0, c = 0;
      const i0 = Math.max(a, -k), i1 = Math.min(z, take[0].length - k);
      if (i1 - i0 < (z - a) * 0.4) continue;
      for (let b = 0; b < ref.length; b++) for (let i = i0; i < i1; i++) { sum += ref[b][i] * take[b][i + k]; c++; }
      res.push([sum / Math.sqrt(c * ref.length * (z - a)), k]);
    }
    if (!res.length) return { offset: 0, sure: false };
    res.sort((x, y) => y[0] - x[0]);
    const top = res[0], rival = res.find(r => Math.abs(r[1] - top[1]) > 8) || [0];
    return { offset: top[1] / 50, sure: top[0] > 0.12 && top[0] > rival[0] * 1.15, peak: top[0], rival: rival[0] };
  }

  const Engine = { KEEP, BONES, prepare, section, diffAt, toScore, advice, soloAdvice, envelope, align };
  if (typeof module !== 'undefined') module.exports = Engine; else root.Engine = Engine;
})(this);
