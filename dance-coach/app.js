(async () => {
  const $ = id => document.getElementById(id), E = window.Engine, vid = $('vid'), ink = $('ink'), ctx = ink.getContext('2d');
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let dance, base, music;
  try {
    [dance, base, music] = await Promise.all(['dance', 'track', 'music'].map(async n => {
      const r = await fetch(`private/${n}.json`); if (!r.ok) throw Error(n); return r.json();
    }));
  } catch (e) { $('msg').textContent = 'The rehearsal files did not load. Reload the page, or see the README to add them.'; return; }
  const secs = dance.sections, first = secs[0].s, last = secs.at(-1).e;

  // ---------- Saved things: shared store when there is one, this browser otherwise ----------
  const state = { names: { ...dance.names }, done: {}, doneA: {}, doneB: {}, purpose: {}, notes: {}, one: dance.one };
  let db = null, takes = [];
  const local = { get() { try { return JSON.parse(localStorage.getItem('dance-coach')) || {}; } catch { return {}; } }, set() { try { localStorage.setItem('dance-coach', JSON.stringify({ state, takes: takes.map(slim) })); } catch { } } };
  const slim = t => ({ id: t.id, name: t.name, at: t.at, offset: t.offset, results: t.results, ...(t.solo && { solo: t.solo }) });
  const adopt = s => { for (const k in state) if (s && s[k] !== undefined) state[k] = typeof state[k] === 'object' ? { ...state[k], ...s[k] } : s[k]; };
  let queue = Promise.resolve();
  const write = fn => { local.set(); if (db) queue = queue.then(fn).catch(() => { $('msg').textContent = 'That change could not be saved online. It is kept in this browser.'; }); };
  const saveState = patch => write(async () => { const d = db.doc('coach/state'), s = await d.get(); return s.exists ? d.update(patch) : d.set(JSON.parse(JSON.stringify(state))); });
  const old = local.get(); adopt(old.state); takes = old.takes || [];

  const idb = new Promise(r => { try { const q = indexedDB.open('dance-coach', 1); q.onupgradeneeded = () => q.result.createObjectStore('v'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
  const store = async (mode, fn) => { const d = await idb; if (!d) return; return new Promise(r => { try { const q = fn(d.transaction('v', mode).objectStore('v')); q.onsuccess = () => r(q.result); q.onerror = () => r(); } catch { r(); } }); };

  // Who is practising on this device: both, A (left) or B (right).
  let role = 'both', hide = false;
  try { const r = localStorage.getItem('dance-coach-role'); if (r === 'A' || r === 'B') role = r; } catch { }
  const other = k => k === 'A' ? 'B' : 'A', solo = () => role !== 'both', doneKey = () => solo() ? 'done' + role : 'done';

  // ---------- Scores ----------
  const grade = (track, off) => { const T = E.prepare(track); return secs.map(s => E.section(T, s.s + off, s.e + off, s.facing)); };
  const rehearsal = { id: 'first', name: 'First rehearsal', offset: 0, track: base, results: grade(base, 0), src: 'private/' + dance.video };
  let take = rehearsal, cur = secs.findIndex(s => s.id === (solo() ? dance.soloTop[role] : dance.top)[0].id), rate = 0.75, loop = true, lines = true, range = null, drill = null, busy = false, run = 0;
  const all = () => [rehearsal, ...takes];
  // Scores swing when someone is cut off by the edge of the picture, so those are only rough.
  const rough = r => r.score !== null && ['A', 'B'].some(k => !r[k] || r[k].out > .2);
  const NOISE = 6; // the same dance filmed twice can differ by about this much
  // Change since the first rehearsal: a number, or null when the two can't be compared fairly.
  const change = (t, i) => { const r = t.results[i], b = rehearsal.results[i]; return t === rehearsal || r.score === null || b.score === null || rough(r) || rough(b) ? null : r.score - b.score; };
  const changeText = i => { const d = change(take, i); return d === null ? "Can't be compared: one of you was cut off in one of the videos" : Math.abs(d) <= NOISE ? 'About the same as the first rehearsal' : `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} points since the first rehearsal`; };
  const pct = r => r.score === null ? 'None' : (rough(r) ? '~' : '') + r.score + '%';
  const average = t => { const v = t.results.filter((r, i) => r.score !== null && !state.purpose[secs[i].id]).map(r => r.score); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const named = s => s.replace(/\{([AB])\}/g, (_, k) => state.names[k]);

  // ---------- Drawing the page ----------
  function drawNow() {
    const s = secs[cur], r = take.results[cur], typing = document.activeElement === $('mine');
    if (typing) return;
    const me = take.solo || (solo() ? role : null);
    const tips = take === rehearsal ? [me ? s.solo[me] : named(s.note)] : (me ? E.soloAdvice(r, me, state.names[other(me)]) : E.advice(r, state.names, s.facing)).map(a => a.text);
    $('now').innerHTML = `<div class="nav"><button id="prev" aria-label="Previous part" ${cur ? '' : 'disabled'}>Back</button><span>Part ${cur + 1} of ${secs.length}, ${clock(s.s)} to ${clock(s.e)}</span><button id="next" aria-label="Next part" ${cur < secs.length - 1 ? '' : 'disabled'}>Next</button></div>
     <h2>${esc(s.name)}</h2>
     <div class="pt"><span id="big">${r.score === null ? 'No score' : pct(r)}</span><span>match ${me ? 'with ' + esc(state.names[other(me)]) + ' ' : ''}in ${esc(take.name.toLowerCase())}${rough(r) ? ' (rough, someone is cut off)' : ''}${take === rehearsal ? '' : `<br><b>${changeText(cur)}</b>`}</span></div>
     <div class="who">${(me ? [me] : ['A', 'B']).map(k => `<div style="--c:var(--${k === 'A' ? 'gold' : 'sky'})"><b>${me ? 'Your steps' : esc(state.names[k])}</b>${esc(s[k])}</div>`).join('')}</div>
     <div id="note"><b>What to work on</b>${tips.length > 1 ? '<ul>' + tips.map(t => `<li>${esc(t)}</li>`).join('') + '</ul>' : `<p>${esc(tips[0])}</p>`}</div>
     <div class="pt"><label class="t"><input type="checkbox" id="done" ${state[doneKey()][s.id] ? 'checked' : ''}>${solo() ? 'I know this part' : "We've got this part"}</label><label class="t"><input type="checkbox" id="purpose" ${state.purpose[s.id] ? 'checked' : ''}>Different on purpose</label></div>
     <textarea id="mine" aria-label="Your own note for this part" placeholder="Your own note, such as a word you say on the beat">${esc(state.notes[s.id] || '')}</textarea>`;
    $('prev').onclick = () => go(cur - 1); $('next').onclick = () => go(cur + 1);
    $('done').onchange = e => { const k = doneKey(); state[k][s.id] = e.target.checked; saveState({ [k]: { ...state[k] } }); drawList(); };
    $('purpose').onchange = e => { state.purpose[s.id] = e.target.checked; saveState({ purpose: { ...state.purpose } }); drawList(); drawTakes(); };
    $('mine').onchange = e => { state.notes[s.id] = e.target.value; saveState({ notes: { ...state.notes } }); };
  }
  function drawList() {
    const cmp = take !== rehearsal, avg = average(take), ticks = state[doneKey()], done = secs.filter(s => ticks[s.id]).length;
    $('legend').textContent = `${take.name}: ${avg === null ? 'no score' : avg + '% on average'}. ${done} of ${secs.length} parts ticked off.` + (cmp ? ' The dark line marks your first rehearsal.' : ' Press a part to practise it.');
    $('list').innerHTML = secs.map((s, i) => { const r = take.results[i], b = rehearsal.results[i];
      return `<li><button data-i="${i}" class="${i === cur ? 'cur' : ''}"><span>${esc(s.name)}</span><span class="b"><u style="width:${r.score || 0}%;${state.purpose[s.id] ? 'opacity:.3' : ''}"></u>${cmp && b.score !== null ? `<s style="left:${b.score}%"></s>` : ''}</span><span class="n">${pct(r)}</span><span aria-label="${ticks[s.id] ? 'done' : ''}">${ticks[s.id] ? '✓' : ''}</span></button></li>`; }).join('');
    $('bar').innerHTML = secs.map((s, i) => `<i class="${i === cur ? 'on' : ''}" style="flex:${s.e - s.s} 1 0;height:${15 + (take.results[i].score || 0) * .85}%"></i>`).join('') + '<div id="head"></div>';
  }
  function drawTakes() {
    $('takes').innerHTML = all().map((t, i) => { const a = average(t); return `<li><span><b>${esc(t.name)}</b><br><span class="dim">${t.at ? new Date(t.at).toLocaleDateString() + (t.solo ? ', ' + esc(state.names[t.solo]) + ' alone' : '') : 'The video you started with'}</span></span><b>${a === null ? 'No score' : a + '%'}</b><button data-t="${i}" ${t === take ? 'disabled' : ''}>${t === take ? 'Showing' : 'Show'}</button>${i ? `<button data-d="${i}">Delete</button>` : ''}</li>`; }).join('');
  }
  function drawTops() {
    $('fixh').textContent = solo() ? 'Your three things to practise alone' : 'Fix these three first';
    $('how').textContent = solo() ? `Film only yourself dancing to the same song. The app lines it up by the music and compares you with ${state.names[other(role)]} in the first rehearsal.` : 'Film the same dance to the same song. The app lines it up by the music, scores it, and shows what got better.';
    $('film').innerHTML = (solo() ? ['Play the song on one device and film with another', 'Do your own part as if your partner were there, turning to them where you normally would', 'Keep your whole body in the picture, and nobody else'] : ['Prop the phone at chest height, far enough back to see feet and raised hands', 'Stand on the same sides as before, with a gap between you', 'Turn the lights on, and keep other people out of the shot']).map(t => `<li>${t}</li>`).join('');
    $('rolehint').hidden = !solo(); $('rolehint').textContent = solo() ? `Practising alone as ${state.names[role]}. Learn a part with the outline on, then press "Hide me" and dance it from memory beside ${state.names[other(role)]}.` : '';
    document.querySelectorAll('[data-role]').forEach(b => { const k = b.dataset.role; if (k !== 'both') b.textContent = state.names[k] + ' alone'; b.setAttribute('aria-pressed', k === role); });
    $('tops').innerHTML = (solo() ? dance.soloTop[role] : dance.top).map(t => `<article><h3>${esc(t.title)}</h3><p>${esc(named(t.text))}</p><button data-go="${secs.findIndex(s => s.id === t.id)}">Drill this part</button></article>`).join('');
  }
  function drawAll() { drawNow(); drawList(); drawTakes(); drawTops(); for (const k of ['A', 'B']) if (document.activeElement !== $('name' + k)) $('name' + k).value = state.names[k]; }
  function buttons() {
    $('play').textContent = vid.paused && !range?.waiting ? 'Play part' : 'Pause';
    $('drill').textContent = drill ? 'Stop drill' : 'Drill slow to fast';
    $('hide').hidden = !solo() || !!take.solo; $('hide').setAttribute('aria-pressed', hide);
    $('drill').setAttribute('aria-pressed', !!drill); $('loop').setAttribute('aria-pressed', loop); $('lines').setAttribute('aria-pressed', lines);
    $('flip').setAttribute('aria-pressed', $('stage').classList.contains('flip'));
    document.querySelectorAll('[data-r]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.r === rate));
  }

  // ---------- Playing ----------
  let audio;
  function tick(high) {
    try { audio ||= new AudioContext(); audio.resume(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = high ? 1320 : 880; g.gain.setValueAtTime(.25, audio.currentTime); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .09); o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .1); } catch { }
  }
  const setRate = r => { rate = r; vid.playbackRate = r; buttons(); };
  function stop() { run++; range = null; drill = null; vid.pause(); buttons(); }
  async function start(s, e, countIn = true) {
    if (busy) return;
    const me = ++run; vid.pause(); range = { s: s + take.offset, e: e + take.offset, waiting: true }; vid.currentTime = range.s; vid.playbackRate = rate; buttons();
    // Starting then pausing inside the press lets phones play sound after the count-in.
    try { const p = vid.play(); vid.pause(); await p; } catch { }
    if (countIn) for (let i = 0; i < 4; i++) { if (me !== run) return; $('count').textContent = 4 - i; tick(i === 0); await wait(dance.beat * 1000 / rate); }
    if (me !== run) return;
    range.waiting = false; vid.currentTime = range.s;
    try { await vid.play(); $('msg').textContent = ''; } catch { if (me === run) { $('msg').textContent = 'The video could not play. Press play again.'; stop(); } }
    buttons();
  }
  function go(i, play) { if (busy) return; cur = i; stop(); vid.currentTime = secs[i].s + take.offset; document.activeElement?.blur?.(); drawNow(); drawList(); if (play) start(secs[i].s, secs[i].e); }
  function startDrill() { drill = { steps: [.5, .5, .75, .75, 1, 1], at: 0 }; setRate(.5); const d = drill; start(secs[cur].s, secs[cur].e); drill = d; $('msg').textContent = ''; buttons(); }
  function ended() {
    if (drill) {
      if (++drill.at >= drill.steps.length) { stop(); $('msg').textContent = 'Drill done. If it felt easy, tick this part off.'; return; }
      setRate(drill.steps[drill.at]); vid.currentTime = range.s; if (vid.paused) vid.play().catch(stop); return;
    }
    if (loop) { vid.currentTime = range.s; if (vid.paused) vid.play().catch(stop); } else stop();
  }
  vid.onended = () => { if (range && !range.waiting) ended(); }; vid.onpause = vid.onplay = buttons;

  let cover = .55;
  function paint() {
    requestAnimationFrame(paint);
    if (busy) return;
    const t = vid.currentTime, song = t - take.offset;
    if (range && !range.waiting && !vid.seeking && t >= range.e) ended();
    if (!range?.waiting) $('count').textContent = song >= first - .1 && song <= last ? ((Math.floor((song - state.one) / dance.beat + .1) % 8 + 8) % 8) + 1 : '';
    const h = $('head'), pos = Math.max(0, Math.min(1, (song - first) / (last - first)));
    if (h) h.style.left = pos * 100 + '%'; $('bar').setAttribute('aria-valuenow', Math.round(pos * 100));
    if (!vid.paused && range?.whole) { const i = secs.findIndex(s => song < s.e); if (i >= 0 && i !== cur) { cur = i; drawNow(); drawList(); } }
    const d = window.devicePixelRatio || 1, W = ink.clientWidth, H = ink.clientHeight;
    if (ink.width !== Math.round(W * d) || ink.height !== Math.round(H * d)) { ink.width = Math.round(W * d); ink.height = Math.round(H * d); }
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, W, H);
    if (!take.track || !vid.videoWidth) return;
    const k = Math.min(W / vid.videoWidth, H / vid.videoHeight), w = vid.videoWidth * k, hh = vid.videoHeight * k, x0 = (W - w) / 2, y0 = (H - hh) / 2;
    const i = Math.round((t - take.track.t0) * take.track.fps);
    const mine = take.solo || (solo() ? role : null), covering = hide && solo() && !take.solo;
    if (covering) {
      // Cover the side of the picture with the person practising, up to halfway between the two.
      const at = k => { const f = take.clean[k][i] && take.track[k][i]; return f ? (f[2] + f[4] + f[14] + f[16]) / 4 : null; }, a = at('A'), b = at('B');
      if (a !== null && b !== null && b > a) { const m = Math.max(.35, Math.min(.72, (a + b) / 2)); cover += (m - cover) * (vid.paused ? 1 : .15); }
      ctx.fillStyle = '#22040e'; if (role === 'A') ctx.fillRect(x0, y0, cover * w, hh); else ctx.fillRect(x0 + cover * w, y0, (1 - cover) * w, hh);
    }
    if (!lines) return;
    for (const [who, col] of [['A', '#ffb52e'], ['B', '#7fd8ff']]) {
      const f = take.track[who][i], ok = take.clean[who][i]; if (!f || !ok || (covering && who === mine)) continue;
      ctx.globalAlpha = mine && who !== mine && !covering ? .5 : 1;
      ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath();
      for (const [a, b] of E.BONES) { ctx.moveTo(x0 + f[2 * a] * w, y0 + f[2 * a + 1] * hh); ctx.lineTo(x0 + f[2 * b] * w, y0 + f[2 * b + 1] * hh); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const loaded = v => new Promise((r, j) => { if (v.readyState >= 1) return r(); v.onloadeddata = () => r(); v.onerror = () => j(Error('This browser cannot open that video. Try an MP4 file.')); });
  async function show(t) {
    if (busy) return; stop();
    if (!t.src) { const s = await store('readonly', o => o.get(t.id)); if (s) { t.src = URL.createObjectURL(s.blob); t.track = s.track; } }
    take = t; t.clean = t.track && E.prepare(t.track);
    $('msg').textContent = t.src ? '' : 'This practice was added in another browser, so only its scores are here.';
    if (t.src) { vid.src = t.src; vid.load(); try { await loaded(vid); vid.currentTime = secs[cur].s + t.offset; } catch (e) { $('msg').textContent = e.message; } } else vid.removeAttribute('src'), vid.load();
    drawAll(); buttons();
  }

  // ---------- Reading a new practice video ----------
  let lm = null;
  async function bytes(urls, note) {
    for (const u of urls) try {
      const r = await fetch(u); if (!r.ok) continue;
      const rd = r.body.getReader(), parts = []; let n = 0;
      for (; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; note(n); }
      return { url: u, data: new Uint8Array(await new Blob(parts).arrayBuffer()) };
    } catch { }
    throw Error('The body tracker could not load. Check your connection and try again.');
  }
  async function tracker(note) {
    if (lm) return lm;
    const cdn = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/', own = new URL('vendor/', document.baseURI).href;
    const mb = {}, say = k => n => { mb[k] = n; note(Object.values(mb).reduce((a, b) => a + b, 0) / 1e6); };
    const [wasm, model] = await Promise.all([bytes([own + 'vision_wasm_internal.wasm', cdn + 'wasm/vision_wasm_internal.wasm'], say('w')),
      bytes([own + 'pose_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'], say('m'))]);
    let mod, js = own + 'vision_wasm_internal.js';
    try { mod = await import(own + 'vision_bundle.mjs'); } catch { mod = await import(cdn + 'vision_bundle.mjs'); js = cdn + 'wasm/vision_wasm_internal.js'; }
    const files = { wasmLoaderPath: js, wasmBinaryPath: wasm.url };
    const make = () => mod.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: model.data.slice(), delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: .4, minTrackingConfidence: .5 });
    lm = { A: await make(), B: await make(), clock: 0 };
    return lm;
  }
  async function sound(file) {
    const ac = new OfflineAudioContext(1, 22050, 22050), buf = await ac.decodeAudioData(await file.arrayBuffer());
    const x = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / buf.numberOfChannels; }
    return E.envelope(x, buf.sampleRate);
  }
  const seek = (v, t) => new Promise((r, j) => { const to = setTimeout(() => j(Error('The video stopped responding. Try again, or trim it first.')), 15000); v.onseeked = () => { clearTimeout(to); r(); }; v.currentTime = t; });
  const quit = () => { throw Error('cancelled'); };

  // Frames differ in shape between phones, so keep the partner's true proportions.
  let shape = base.aspect;
  const partnerAt = (song, who) => { const f = base[who][Math.round((song - base.t0) * base.fps)]; return f && rehearsal.clean[who][Math.round((song - base.t0) * base.fps)] ? f.map((v, j) => j % 2 ? +(v * base.aspect / shape).toFixed(3) : v) : null; };
  async function track(v, from, to, job, note, only, offset) {
    const fps = 10, n = Math.max(1, Math.floor((to - from) * fps)), out = { fps, t0: from, aspect: v.videoHeight / v.videoWidth, A: [], B: [] };
    const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)), W = Math.round(v.videoWidth * scale), H = Math.round(v.videoHeight * scale), pad = Math.round(W * .1);
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), T = await tracker(m => { note(`Loading the body tracker, ${m.toFixed(0)} MB so far. This happens once per visit.`); if (job.off) quit(); });
    let split = .55; shape = out.aspect;
    for (let i = 0; i < n; i++) {
      if (job.off) quit();
      await seek(v, from + i / fps); T.clock += 100; const got = {};
      for (const who of only ? [only] : ['A', 'B']) {
        const l = only || who === 'A' ? 0 : Math.max(0, split - .06), r = !only && who === 'A' ? Math.min(1, split + .06) : 1, cw = Math.round((r - l) * W);
        c.width = cw + 2 * pad; c.height = H; g.fillStyle = '#777'; g.fillRect(0, 0, c.width, H);
        g.drawImage(v, l * v.videoWidth, 0, (r - l) * v.videoWidth, v.videoHeight, pad, 0, cw, H);
        const p = T[who].detectForVideo(c, T.clock).landmarks[0];
        got[who] = p ? E.KEEP.flatMap(k => [+((p[k].x * c.width - pad) / W + l).toFixed(3), +p[k].y.toFixed(3)]) : null;
      }
      // Alone: the partner comes from the first rehearsal, at the same moment of the song.
      if (only) got[other(only)] = partnerAt(from + i / fps - offset, other(only));
      const x = f => (f[2] + f[4] + f[14] + f[16]) / 4;
      if (!only && got.A && got.B) { const a = x(got.A), b = x(got.B); if (b - a < .1) got[Math.abs(a - split) < Math.abs(b - split) ? 'A' : 'B'] = null; else split += .3 * (Math.min(.75, Math.max(.3, (a + b) / 2)) - split); }
      out.A.push(got.A); out.B.push(got.B);
      if (i % 5 === 0) { note(`Watching ${only ? 'you' : 'you both'} dance, ${Math.round(i / n * 100)}%. Keep this page open.`, i / n); await wait(0); }
    }
    return out;
  }

  let job = null;
  $('cancel').onclick = () => { if (job) { job.off = true; job.pick?.(null); } };
  $('file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file || busy) return;
    stop(); busy = true; job = { off: false }; const me = job, only = solo() ? role : null, before = take, url = URL.createObjectURL(file);
    const note = (t, p) => { $('wtext').textContent = t; if (p === undefined) $('wbar').removeAttribute('value'); else $('wbar').value = p; };
    $('work').hidden = false; $('cancel').hidden = false; $('file').disabled = true; let fresh = null;
    try {
      note('Listening for the song.');
      vid.src = url; vid.load(); await loaded(vid);
      if (!vid.videoWidth) throw Error('That file has no picture in it. Choose a video.');
      let fit = { sure: false };
      try { fit = E.align(music, await sound(file), first, last); } catch { }
      if (me.off) quit();
      let offset = fit.offset;
      if (!fit.sure) {
        note('The song could not be matched. On the video above, find the moment you step in at the very start, then press the button.', 0);
        vid.controls = true; ink.style.pointerEvents = 'none'; $('manual').hidden = false; $('stage').scrollIntoView({ block: 'center' });
        // The button moves next to the video while it is needed.
        $('bar').after($('manual'));
        const t = await new Promise(r => { me.pick = r; $('setstart').onclick = () => r(vid.currentTime); });
        vid.controls = false; if (t === null || me.off) quit(); vid.pause(); offset = t - first; $('work').scrollIntoView({ block: 'center' });
      }
      $('manual').hidden = true;
      const from = Math.max(0, first + offset - .5), to = Math.min(vid.duration, last + offset + .5);
      if (!(to - from > 3)) throw Error('That video does not cover enough of the dance.');
      const tr = await track(vid, from, to, me, note, only, offset), at = Date.now();
      const results = grade(tr, offset);
      if (results.every(r => r.score === null)) throw Error(only ? 'You could not be followed in that video. Film from further back, with your whole body in the picture.' : 'The two of you could not be followed in that video. Film from further back, side by side.');
      fresh = { id: 't' + at, name: 'Practice ' + (takes.reduce((m, t) => Math.max(m, +(/^Practice (\d+)$/.exec(t.name)?.[1] || 1)), 1) + 1), at, offset, results, track: tr, src: url, ...(only && { solo: only }) };
      takes.push(fresh); await store('readwrite', o => o.put({ blob: file, track: tr }, fresh.id));
      write(() => db.doc('takes/' + fresh.id).set(JSON.parse(JSON.stringify(slim(fresh)))));
      const a = average(fresh), b = average(rehearsal), ds = secs.map((s, i) => change(fresh, i)), can = ds.filter(d => d !== null).length, up = ds.filter(d => d > NOISE).length, down = ds.filter(d => d < -NOISE).length;
      note(`Done. ${a}% on average, against ${b}% in the first rehearsal. Of the ${can} parts that can be compared fairly, ${up} got better, ${down} got worse and ${can - up - down} stayed about the same.`, 1);
    } catch (x) { note(x.message === 'cancelled' ? 'Cancelled. Nothing was saved.' : x.message, 0); }
    vid.controls = false; $('manual').hidden = true; $('cancel').hidden = true; $('file').disabled = false; busy = false; job = null;
    await show(fresh || before); if (!fresh) URL.revokeObjectURL(url);
  };

  // ---------- Presses ----------
  $('play').onclick = () => { if (!vid.paused || range?.waiting) { run++; if (range) range.waiting = false; vid.pause(); buttons(); return; }
    if (range && vid.currentTime > range.s + .1 && vid.currentTime < range.e - .1) { vid.playbackRate = rate; vid.play().catch(() => { }); } else start(secs[cur].s, secs[cur].e); };
  $('drill').onclick = () => drill ? stop() : startDrill();
  $('whole').onclick = () => { stop(); setRate(1); start(first, last); if (range) range.whole = true; };
  $('flip').onclick = () => { $('stage').classList.toggle('flip'); buttons(); };
  $('lines').onclick = () => { lines = !lines; buttons(); }; $('loop').onclick = () => { loop = !loop; buttons(); };
  $('hide').onclick = () => { hide = !hide; buttons(); };
  $('roles').onclick = e => { const b = e.target.closest('[data-role]'); if (!b || busy) return; role = b.dataset.role; hide = false; stop();
    try { localStorage.setItem('dance-coach-role', role); } catch { }
    const t = solo() ? dance.soloTop[role] : dance.top; cur = secs.findIndex(s => s.id === t[0].id);
    if (take.solo && take.solo !== role) show(rehearsal); else { vid.currentTime = secs[cur].s + take.offset; drawAll(); buttons(); } };
  $('one').onclick = () => { state.one = vid.currentTime - take.offset; saveState({ one: state.one }); };
  document.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { drill = null; setRate(+b.dataset.r); });
  const jump = song => { if (busy) return; const i = secs.findIndex(s => song < s.e), c = i < 0 ? secs.length - 1 : i; if (c !== cur || range) { cur = c; stop(); drawNow(); drawList(); } vid.currentTime = Math.max(first, Math.min(last, song)) + take.offset; };
  $('bar').onclick = e => { const b = $('bar').getBoundingClientRect(); jump(first + (e.clientX - b.left) / b.width * (last - first)); };
  $('bar').onkeydown = e => { const d = { ArrowLeft: -.5, ArrowRight: .5 }[e.key]; if (d) { e.preventDefault(); jump(vid.currentTime - take.offset + d); } };
  const up = () => $('studio').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  $('list').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { go(+b.dataset.i, true); up(); } };
  $('tops').onclick = e => { const b = e.target.closest('[data-go]'); if (b) { go(+b.dataset.go); startDrill(); up(); } };
  $('takes').onclick = async e => {
    if (busy) return;
    const s = e.target.closest('[data-t]'), d = e.target.closest('[data-d]');
    if (s) { await show(all()[s.dataset.t]); up(); }
    if (d) { if (!d.dataset.sure) { d.dataset.sure = 1; d.textContent = 'Really delete?'; return; }
      const t = all()[d.dataset.d]; takes = takes.filter(x => x !== t); store('readwrite', o => o.delete(t.id)); write(() => db.doc('takes/' + t.id).delete()); if (take === t) await show(rehearsal); else drawAll(); }
  };
  for (const k of ['A', 'B']) $('name' + k).onchange = e => { state.names[k] = e.target.value.trim() || dance.names[k]; saveState({ names: { ...state.names } }); drawAll(); };

  buttons(); paint(); await show(rehearsal);
  try { db = await window.claude?.use?.('db') || null; } catch { }
  if (db) {
    db.doc('coach/state').onSnapshot(s => { if (s.exists) { adopt(s.data()); local.set(); if (!busy) drawAll(); } }, () => { });
    db.collection('takes').onSnapshot(q => {
      const seen = q.docs.map(d => d.data()).filter(d => Array.isArray(d.results) && d.results.length === secs.length);
      if (q.metadata?.fromCache && !seen.length) return;
      takes = seen.map(d => Object.assign(takes.find(t => t.id === d.id) || {}, JSON.parse(JSON.stringify(d)))).concat(takes.filter(t => t.track && !seen.some(d => d.id === t.id))).sort((a, b) => a.at - b.at);
      local.set(); if (!busy) drawAll();
    }, () => { });
  }
})();
