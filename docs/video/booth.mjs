/**
 * A narration booth: record the voice track a sentence at a time, from a
 * browser, anywhere.
 *
 *   node booth.mjs                       → http://0.0.0.0:8088
 *   node booth.mjs --spec scenes.deepdive.json --port 9000
 *
 * Borrowed wholesale from the way the Jawwal guide films are narrated, because
 * that approach solves the thing that makes recorded narration miserable: a
 * person reading a four minute script in one take fluffs a word at three
 * minutes and starts again. Here each sentence is its own clip. A fluff costs
 * one sentence, and the good ones are kept.
 *
 * Why this serves plain HTTP when the equivalent tool serves HTTPS: a browser
 * will not hand a page the microphone except over a secure context, so a tool
 * served directly on a LAN has to carry a certificate, and a self-signed one
 * makes every device object once. Behind a tunnel the certificate is the
 * tunnel's, already trusted, and the origin can stay plain. So:
 *
 *   node booth.mjs
 *   cloudflared tunnel --url http://localhost:8088
 *
 * and the printed https://…trycloudflare.com address can be sent to whoever is
 * reading. On this machine http://localhost:8088 is a secure context already.
 *
 * Clips land in build/<spec>/audio-human/<scene>-<n>.mp3, one per sentence.
 * build.mjs wants one file per scene, in build/<spec>/audio/, so the pieces
 * have to be joined before a build will use them. That join is not done here
 * on purpose: a scene is only finished when every one of its sentences has a
 * take worth keeping, and deciding that is the reader's job, not the
 * recorder's.
 */

import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, writeFile, unlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { networkInterfaces } from 'node:os'
import path from 'node:path'

const run = promisify(execFile)
const HERE = import.meta.dirname

function arg(flag, fallback) {
  const i = process.argv.indexOf(flag)
  return i === -1 ? fallback : process.argv[i + 1]
}

const SPEC_FILE = arg('--spec', 'scenes.json')
// Strip the extension first: the other way round leaves "scenes.json" as
// "json", which would put the clips under build/json.
const SPEC_NAME =
  SPEC_FILE.replace(/\.json$/, '').replace(/^scenes\.?/, '') || 'walkthrough'
const PORT = Number(arg('--port', '8088'))

const spec = JSON.parse(await readFile(path.join(HERE, SPEC_FILE), 'utf8'))
const CLIPS = path.join(HERE, 'build', SPEC_NAME, 'audio-human')
await mkdir(CLIPS, { recursive: true })

/**
 * Split a scene's narration the same way tts.mjs does, so a human reads
 * exactly the pieces the synthetic voice would have spoken and the two are
 * interchangeable. Kept deliberately simple and duplicated rather than
 * imported: tts.mjs owns synthesis, and a booth that quietly stopped matching
 * it would be worse than one that never did.
 */
function sentences(text) {
  const out = []
  let buf = ''
  for (const ch of (text || '').trim()) {
    buf += ch
    if ('.؟!:؛'.includes(ch)) { out.push(buf.trim()); buf = '' }
  }
  if (buf.trim()) out.push(buf.trim())
  // Fragments shorter than a breath belong to the sentence before them.
  const merged = []
  for (const s of out) {
    if (merged.length && s.length < 12) merged[merged.length - 1] += ' ' + s
    else merged.push(s)
  }
  return merged
}

/** Roughly how long a piece should take, so the reader can pace themselves. */
function target(words) {
  // Measured against the synthesised takes: Arabic explainer narration at the
  // rate these films use runs near 2.3 words a second.
  return Math.max(1.5, words / 2.3)
}

const PACK = spec.scenes
  .filter((s) => (s.narration || '').trim())
  .map((s) => {
    const pieces = sentences(s.narration).map((text, i) => ({
      i, text, seconds: Number(target(text.split(/\s+/).length).toFixed(1)),
    }))
    return { id: s.id, title: s.card?.title ?? s.id, pieces }
  })

async function recorded() {
  const have = {}
  for (const f of await readdir(CLIPS).catch(() => [])) {
    const m = /^(.+)-(\d+)\.mp3$/.exec(f)
    if (m) (have[m[1]] ??= []).push(Number(m[2]))
  }
  return have
}

const PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>أمان — booth</title><style>
:root{--green:#2a8a51;--dark:#0d4526;--ink:#17211b;--muted:#4d5a52;--line:#d8e2db;
--bg:#eff4f0;--card:#fff;--red:#b3261e;--gold:#b5811a}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,sans-serif}
header{background:var(--dark);color:#fff;padding:14px 20px;display:flex;gap:14px;align-items:center}
header b{font-size:18px}header span{opacity:.75;font-size:14px}
main{max-width:56rem;margin:0 auto;padding:20px 20px 60px}
select{font:inherit;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card)}
.piece{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin-bottom:12px}
.piece.done{border-color:var(--green)}
.piece.rec{border-color:var(--red)}
.piece .top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px}
.piece .n{color:var(--muted);font-size:13px}
.piece p.txt{margin:0 0 12px;font-size:21px;line-height:1.85}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
button{font:inherit;padding:9px 16px;border-radius:999px;border:1px solid var(--line);
background:var(--card);cursor:pointer;display:inline-flex;align-items:center;gap:8px}
button:hover{border-color:var(--green)}
button.primary{background:var(--green);color:#fff;border-color:var(--green)}
button.stop{background:var(--red);color:#fff;border-color:var(--red)}
button.ghost{color:var(--muted)}
button.danger{color:var(--red);border-color:#e7cdcb}
button:disabled{opacity:.45;cursor:default}
.dot{width:9px;height:9px;border-radius:50%;background:currentColor;display:inline-block}
.rec .dot{animation:blink 1s steps(2,start) infinite}
@keyframes blink{50%{opacity:.25}}
.timer{font-variant-numeric:tabular-nums;color:var(--muted);font-size:14px}
.timer.over{color:var(--gold)}
.timer.way{color:var(--red)}
canvas.wave{width:100%;height:54px;display:block;background:#f3f7f4;border:1px solid var(--line);
border-radius:10px;margin:10px 0}
audio{height:34px;vertical-align:middle}
.hint{color:var(--muted);font-size:13px}
</style></head><body>
<header><b>أمان</b><span id="hint">اختر المشهد، ثم سجّل جملة جملة</span></header>
<main>
  <p><select id="scene"></select></p>
  <div id="list"></div>
</main>
<script>
const PACK = __PACK__;
let have = {};
const $ = function (s) { return document.querySelector(s); };

async function refresh() {
  have = await (await fetch('/api/clips', { cache: 'no-store' })).json();
}

/* One recorder at a time. Holding the state here rather than on the element
   keeps a second piece from starting while the first is still live, which
   otherwise leaves two MediaRecorders writing and the mic open after both. */
var live = null;

function fmt(s) { return s.toFixed(1) + 'ث'; }

function render() {
  var g = PACK[$('#scene').selectedIndex];
  var done = have[g.id] || [];
  $('#list').innerHTML = '';
  g.pieces.forEach(function (p) {
    var saved = done.indexOf(p.i) !== -1;
    var el = document.createElement('div');
    el.className = 'piece' + (saved ? ' done' : '');
    el.id = 'p' + p.i;
    el.innerHTML =
      '<div class="top"><span class="n">' + (p.i + 1) + ' / ' + g.pieces.length + '</span>' +
      '<span class="timer" id="t' + p.i + '">هدف ' + fmt(p.seconds) + '</span></div>' +
      '<p class="txt">' + p.text.replace(/[&<>]/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }) + '</p>' +
      '<div class="row" id="c' + p.i + '"></div>';
    $('#list').appendChild(el);
    idle(g, p, saved);
  });
}

/* ---- the three states a piece can be in ---------------------------------- */

function idle(g, p, saved) {
  var row = $('#c' + p.i);
  row.innerHTML = '';
  var rec = button(saved ? 'إعادة التسجيل' : 'تسجيل', saved ? '' : 'primary');
  rec.prepend(Object.assign(document.createElement('span'), { className: 'dot' }));
  rec.onclick = function () { start(g, p); };
  row.appendChild(rec);
  if (saved) {
    var a = document.createElement('audio');
    a.controls = true; a.preload = 'none';
    a.src = '/clips/' + g.id + '-' + p.i + '.mp3?t=' + Date.now();
    row.appendChild(a);
    var del = button('حذف', 'danger');
    del.onclick = async function () {
      await fetch('/api/clip?scene=' + encodeURIComponent(g.id) + '&i=' + p.i, { method: 'DELETE' });
      await refresh(); render();
    };
    row.appendChild(del);
  }
}

async function start(g, p) {
  if (live) return;
  var stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(
      { audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false } });
  } catch (e) {
    $('#hint').textContent = 'لم يُسمح باستخدام المايك';
    return;
  }
  var el = $('#p' + p.i);
  el.classList.add('rec');
  var row = $('#c' + p.i);
  row.innerHTML = '';

  var cv = document.createElement('canvas');
  cv.className = 'wave';
  el.insertBefore(cv, row);

  var stop = button('إيقاف', 'stop');
  stop.prepend(Object.assign(document.createElement('span'), { className: 'dot' }));
  row.appendChild(stop);
  var cancel = button('إلغاء', 'ghost');
  row.appendChild(cancel);

  /* The meter is drawn from an AnalyserNode on the same stream the recorder is
     using, so what is on screen is what is being written, not an approximation
     of it. */
  var ac = new (window.AudioContext || window.webkitAudioContext)();
  var src = ac.createMediaStreamSource(stream);
  var an = ac.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  var buf = new Uint8Array(an.fftSize);
  var ctx = cv.getContext('2d');
  var bars = [];
  var raf = 0;
  function draw() {
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * 2) { cv.width = w * 2; cv.height = h * 2; ctx.scale(2, 2); }
    an.getByteTimeDomainData(buf);
    var peak = 0;
    for (var k = 0; k < buf.length; k++) peak = Math.max(peak, Math.abs(buf[k] - 128) / 128);
    bars.push(peak);
    var max = Math.floor(w / 3);
    if (bars.length > max) bars.shift();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#2a8a51';
    for (var b = 0; b < bars.length; b++) {
      var bh = Math.max(2, bars[b] * (h - 8));
      ctx.fillRect(b * 3, (h - bh) / 2, 2, bh);
    }
    raf = requestAnimationFrame(draw);
  }
  draw();

  var chunks = [];
  var media = new MediaRecorder(stream);
  media.ondataavailable = function (e) { chunks.push(e.data); };
  var t0 = Date.now();
  var out = $('#t' + p.i);
  var tick = setInterval(function () {
    var s = (Date.now() - t0) / 1000;
    out.textContent = fmt(s) + ' / هدف ' + fmt(p.seconds);
    out.className = 'timer' + (s > p.seconds * 1.6 ? ' way' : s > p.seconds * 1.15 ? ' over' : '');
  }, 100);

  function teardown() {
    clearInterval(tick); cancelAnimationFrame(raf);
    stream.getTracks().forEach(function (t) { t.stop(); });
    ac.close();
    el.classList.remove('rec');
    live = null;
  }

  var abandoned = false;
  media.onstop = function () {
    teardown();
    cv.remove();
    if (abandoned) { out.textContent = 'هدف ' + fmt(p.seconds); idle(g, p, (have[g.id] || []).indexOf(p.i) !== -1); return; }
    review(g, p, new Blob(chunks, { type: 'audio/webm' }), (Date.now() - t0) / 1000);
  };

  stop.onclick = function () { if (media.state === 'recording') media.stop(); };
  cancel.onclick = function () { abandoned = true; if (media.state === 'recording') media.stop(); };
  live = media;
  media.start();
}

/* Nothing is sent until it has been listened to. The old booth posted on stop,
   so a fluffed take was saved and had to be recorded over rather than thrown
   away. */
function review(g, p, blob, secs) {
  var row = $('#c' + p.i);
  row.innerHTML = '';
  var a = document.createElement('audio');
  a.controls = true;
  a.src = URL.createObjectURL(blob);
  row.appendChild(a);

  var len = document.createElement('span');
  len.className = 'timer';
  len.textContent = fmt(secs) + ' / هدف ' + fmt(p.seconds);
  row.appendChild(len);

  var keep = button('احفظ', 'primary');
  keep.onclick = async function () {
    keep.disabled = true; keep.textContent = 'يحفظ…';
    await fetch('/api/clip?scene=' + encodeURIComponent(g.id) + '&i=' + p.i,
                { method: 'POST', body: blob });
    URL.revokeObjectURL(a.src);
    await refresh(); render();
  };
  row.appendChild(keep);

  var again = button('سجّل مرة أخرى', '');
  again.onclick = function () { URL.revokeObjectURL(a.src); start(g, p); };
  row.appendChild(again);

  var drop = button('تجاهل', 'danger');
  drop.onclick = function () {
    URL.revokeObjectURL(a.src);
    $('#t' + p.i).textContent = 'هدف ' + fmt(p.seconds);
    $('#t' + p.i).className = 'timer';
    idle(g, p, (have[g.id] || []).indexOf(p.i) !== -1);
  };
  row.appendChild(drop);
}

function button(label, cls) {
  var b = document.createElement('button');
  b.className = cls || '';
  b.appendChild(document.createTextNode(label));
  return b;
}

PACK.forEach(function (g) {
  var o = document.createElement('option');
  o.textContent = g.title + '  (' + g.pieces.length + ')';
  $('#scene').appendChild(o);
});
$('#scene').onchange = render;
refresh().then(render);
<\/script></body></html>`

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  const send = (code, type, body) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
    res.end(body)
  }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    return send(200, 'text/html; charset=utf-8',
      PAGE.replace('__PACK__', JSON.stringify(PACK)))
  }

  if (url.pathname === '/api/clips') {
    return send(200, 'application/json', JSON.stringify(await recorded()))
  }

  // Discarding a take is a first class action, not a matter of recording over
  // it: a reader who knows a bad take can be thrown away will do more takes.
  if (url.pathname === '/api/clip' && req.method === 'DELETE') {
    const scene = url.searchParams.get('scene')
    const i = url.searchParams.get('i')
    if (!/^[\w-]+$/.test(scene || '') || !/^\d+$/.test(i || '')) {
      return send(400, 'text/plain', 'bad name')
    }
    await unlink(path.join(CLIPS, `${scene}-${i}.mp3`)).catch(() => {})
    console.log(`  discarded ${scene}-${i}.mp3`)
    return send(200, 'application/json', JSON.stringify({ deleted: true }))
  }

  if (url.pathname === '/api/clip' && req.method === 'POST') {
    const scene = url.searchParams.get('scene')
    const i = url.searchParams.get('i')
    if (!/^[\w-]+$/.test(scene || '') || !/^\d+$/.test(i || '')) {
      return send(400, 'text/plain', 'bad name')
    }
    const parts = []
    for await (const c of req) parts.push(c)
    const webm = path.join(CLIPS, `${scene}-${i}.webm`)
    const mp3 = path.join(CLIPS, `${scene}-${i}.mp3`)
    await writeFile(webm, Buffer.concat(parts))
    // Converted on arrival rather than at build time: build.mjs reads
    // durations from whatever audio it finds, and it should not have to know
    // that some of it came from a browser.
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm,
      '-ac', '1', '-ar', '48000', '-b:a', '128k', mp3])
    await unlink(webm).catch(() => {})
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries',
      'format=duration', '-of', 'csv=p=0', mp3])
    console.log(`  saved ${scene}-${i}.mp3  ${Number(stdout).toFixed(1)}s`)
    return send(200, 'application/json', JSON.stringify({ saved: true }))
  }

  if (url.pathname.startsWith('/clips/')) {
    const name = path.basename(url.pathname)
    const file = path.join(CLIPS, name)
    if (!existsSync(file)) return send(404, 'text/plain', 'no clip')
    return send(200, 'audio/mpeg', await readFile(file))
  }

  send(404, 'text/plain', 'not found')
})

server.listen(PORT, '0.0.0.0', () => {
  const lan = Object.values(networkInterfaces()).flat()
    .find((n) => n && n.family === 'IPv4' && !n.internal)
  const pieces = PACK.reduce((n, g) => n + g.pieces.length, 0)
  console.log(`booth: ${PACK.length} scenes, ${pieces} pieces to read`)
  console.log(`  http://localhost:${PORT}`)
  if (lan) console.log(`  http://${lan.address}:${PORT}   (LAN, no microphone: not a secure context)`)
  console.log(`\nTo send it to someone else:`)
  console.log(`  cloudflared tunnel --url http://localhost:${PORT}`)
  console.log(`\nClips land in ${path.relative(process.cwd(), CLIPS)}`)
})
