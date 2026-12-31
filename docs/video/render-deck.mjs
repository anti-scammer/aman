/**
 * Film the drawn scenes, silently, so the plan can be watched before a word is
 * recorded.
 *
 *   node render-deck.mjs                 → build/deck/aman-overview.silent.mp4
 *   node render-deck.mjs --lang ar
 *
 * The timings here are placeholders with a purpose: they are roughly what the
 * narration will need, so the cut can be judged for pace now and re-timed
 * against the real voice later without redrawing anything. Every scene is
 * driven by the same window.__ calls the finished film will use, so nothing
 * filmed here is thrown away.
 *
 * Recorded in the browser at the same size and scale as the app footage
 * (1280x720 CSS at 1.5x, giving 1920x1080), so a drawn scene and a recorded
 * screen cut together with nothing to match.
 */

import puppeteer from 'puppeteer-core'
import { execFile } from 'node:child_process'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { promisify } from 'node:util'
import path from 'node:path'

const run = promisify(execFile)
const HERE = import.meta.dirname
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

function arg(flag, fallback) {
  const i = process.argv.indexOf(flag)
  return i === -1 ? fallback : process.argv[i + 1]
}
const LANG = arg('--lang', 'en')

const spec = JSON.parse(await readFile(path.join(HERE, 'scenes.json'), 'utf8'))
const { width: W, height: H, fps: FPS } = spec
const OUT = path.join(HERE, 'build', 'deck')
await mkdir(OUT, { recursive: true })

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * The running order. `hold` is how long the scene stays after its last stage
 * has landed, which is the part that will be replaced by the narration's real
 * length.
 */
const FILM = [
  { play: (p) => p.evaluate(() => window.__logo()), hold: 6000 },

  { play: (p) => p.evaluate(() => window.__focus({
      icon: 'bank', kicker: 'The problem',
      heading: 'Scams written for here',
      body: 'They borrow the names people already trust: Jawwal, Bank of Palestine, PalPay.',
      at: { art: 0, text: 0.5, cine: 1.1 }, cineMs: 7000,
    })), hold: 7200 },

  { play: (p) => p.evaluate(() => window.__focus({
      icon: 'dialect', kicker: 'The problem',
      heading: 'In Palestinian dialect',
      body: 'Which the global filters were never trained to read, so they pass straight through.',
      at: { art: 0, text: 0.5, cine: 1.1 }, cineMs: 7000,
    })), hold: 7200 },

  { play: (p) => p.evaluate(() => window.__scam({
      title: 'What the platform reads in a message',
      subtitle: 'Every signal is shown, and the score is their sum',
      from: 'JAWWAL-WIN',
      message: 'مبروك! ربحت 5000 شيكل من جوّال. لاستلام جائزتك أرسل رقم بطاقتك ورمز التحقق: http://jawwal-prize.tk/win',
      signals: [
        { icon: 'link', text: 'Lookalike of a Palestinian brand', weight: 30 },
        { icon: 'danger', text: 'Extension used heavily in fraud (.tk)', weight: 22 },
        { icon: 'message', text: 'Prize wording with urgency', weight: 20 },
        { icon: 'siren', text: 'Asks for a card number and an OTP', weight: 20 },
      ],
      verdict: 'Dangerous',
      at: { title: 0, phone: 0.7, message: 1.5, s0: 2.8, s1: 4.4, s2: 6.0, s3: 7.6, verdict: 9.2 },
    })), hold: 12000 },

  // Real screens from here on, interleaved with the drawn explanation.
  { play: (p) => p.evaluate(() => window.__shot({
      device: 'browser', src: '../../demo/img/web-check-url.jpg',
      kicker: 'The web app',
      heading: 'Paste a link, get the reasons',
      body: 'Arabic-first and right to left, with every signal that moved the score listed under it.',
      at: { frame: 0, text: 0.5, cine: 1.2 }, cineMs: 7500,
    })), hold: 8000 },

  // Five stages, each performed rather than labelled. 5s a stage plus the
  // title and a beat at the end.
  { play: (p) => p.evaluate(() => window.__flow({
      title: 'What a check actually does',
      subtitle: 'Nothing hidden: every signal that moved the score is shown',
      step: 5.0,
      steps: [
        { key: 'input', name: 'Input', note: 'A link, a message, an account name or a number. Pasted, or shared straight from WhatsApp.' },
        { key: 'signals', name: 'Signals', note: 'Local heuristics read it: brand lookalikes, the extension, the wording, what it asks you for.' },
        { key: 'community', name: 'Community', note: 'Approved reports from other people are matched against it, never unmoderated ones.' },
        { key: 'score', name: 'Score', note: 'The signals add up to one number out of a hundred, and the number is the sum, not a guess.' },
        { key: 'verdict', name: 'Verdict', note: 'A verdict with every reason listed under it, in Arabic and English.' },
      ],
      at: { title: 0 },
    })), hold: 27500 },

  { play: (p) => p.evaluate(() => window.__shot({
      device: 'phone', src: '../../demo/img/mobile-check-result.jpg',
      kicker: 'The mobile app',
      heading: 'The same answer, in your hand',
      body: 'One API behind both, so a verdict on the phone is the verdict on the web.',
      at: { frame: 0, text: 0.5, cine: 1.2 }, cineMs: 7500,
    })), hold: 8000 },

  { play: (p) => p.evaluate(() => window.__flow({
      title: 'A report does not go straight out',
      subtitle: 'Everything the community submits is moderated first',
      step: 5.0,
      steps: [
        { key: 'reported', name: 'Reported', note: 'Someone submits the number or the link, and says what happened.' },
        { key: 'pending', name: 'Pending', note: 'It is held. Nobody else can see it, and it reaches no phone.' },
        { key: 'reviewed', name: 'Reviewed', note: 'A moderator opens it in the console and reads it against the rest.' },
        { key: 'approved', name: 'Approved', note: 'Approved or refused. Only an approval goes any further.' },
        { key: 'blocklist', name: 'Blocklist', note: 'It joins the list the phone screens calls and messages against.' },
      ],
      at: { title: 0 },
    })), hold: 27500 },

  { play: (p) => p.evaluate(() => window.__shot({
      device: 'phone', src: '../../demo/img/mobile-call-overlay.jpg',
      kicker: 'On the device',
      heading: 'It warns you while the phone is ringing',
      body: 'Android screens incoming calls and SMS against the synced blocklist, on the handset.',
      at: { frame: 0, text: 0.5, cine: 1.2 }, cineMs: 7500,
    })), hold: 8200 },

  { play: (p) => p.evaluate(() => window.__stack({
      title: 'What it is built with',
      subtitle: 'One API behind two applications',
      groups: [
        { name: 'Web', items: [
          { logo: 'react', label: 'React' }, { logo: 'typescript', label: 'TypeScript' },
          { logo: 'vite', label: 'Vite' } ] },
        { name: 'API', items: [
          { logo: 'node', label: 'Node' }, { logo: 'express', label: 'Express' },
          { logo: 'prisma', label: 'Prisma' }, { logo: 'postgres', label: 'PostgreSQL' } ] },
        { name: 'Mobile', items: [
          { logo: 'flutter', label: 'Flutter' }, { logo: 'dart', label: 'Dart' },
          { logo: 'kotlin', label: 'Kotlin' }, { logo: 'android', label: 'Android' } ] },
        { name: 'Delivery', items: [
          { logo: 'docker', label: 'Docker' }, { logo: 'nginx', label: 'nginx' },
          { logo: 'actions', label: 'Actions' } ] },
      ],
      at: { title: 0, g0: 0.9, g1: 2.0, g2: 3.1, g3: 4.2 },
    })), hold: 8200 },

  { play: (p) => p.evaluate(() => window.__road({
      title: 'Where it stands, and where it goes',
      subtitle: 'Built and tested, with the next stage already scoped',
      doneLabel: 'Built', nextLabel: 'Next',
      done: [
        'Four checkers, with every reason shown',
        'Moderated community reports',
        'On-device call and SMS screening',
        'Bilingual awareness hub and quiz',
        '151 tests: 85 API, 52 web, 14 mobile',
      ],
      next: [
        'Catching a link as it is opened in WhatsApp, not only when it is pasted',
        'An Arabic model tuned on Palestinian dialect',
        'Scoring that learns from moderator decisions',
        'Explanations written by the model, in plain Arabic',
        'Shared intelligence across reporting users',
      ],
      at: { title: 0, done: 0.9, next: 3.6 },
    })), hold: 11000 },
]

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  timeout: 60000,
  userDataDir: '/tmp/shotter/chrome-deck',
  defaultViewport: {
    width: Math.round(W / 1.5),
    height: Math.round(H / 1.5),
    deviceScaleFactor: 1.5,
  },
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars',
         `--window-size=${Math.round(W / 1.5)},${Math.round(H / 1.5)}`],
})
const page = await browser.newPage()
// A scene that throws inside a setTimeout fails silently otherwise: the film
// keeps recording, the stage never changes, and the fault only shows up as a
// still frame in the finished cut.
page.on('pageerror', (e) => console.error(`  ! page error: ${e.message}`))
page.on('error', (e) => console.error(`  ! renderer crashed: ${e.message}`))
await page.goto(`file://${path.join(HERE, 'deck/index.html')}?lang=${LANG}`,
                { waitUntil: 'networkidle0' })
await page.evaluate(() => document.fonts.ready)
await wait(400)

const raw = path.join(OUT, 'overview.webm')
const recorder = await page.screencast({ path: raw, fps: FPS })
const started = Date.now()

for (const [i, scene] of FILM.entries()) {
  await scene.play(page)
  await wait(scene.hold)
  if (scene.then) await scene.then(page)
  // Clear between scenes so the next one arrives on a clean stage rather than
  // fading through the last one's cards.
  if (i < FILM.length - 1) { await page.evaluate(() => window.__clear()); await wait(700) }
  console.log(`  ✓ scene ${i + 1}/${FILM.length}`)
}
await wait(900)
await recorder.stop()
await browser.close()

const seconds = (Date.now() - started) / 1000
const mp4 = path.join(OUT, `aman-overview.silent.${LANG}.mp4`)
await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw,
  '-vf', `fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
         `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0xeff4f0`,
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-movflags', '+faststart', mp4])
await rm(raw, { force: true })

// Round to whole seconds before splitting, not after: 59.6s split first
// floors to 0 minutes and rounds to 60 seconds, and prints "0:60".
const whole = Math.round(seconds)
console.log(`\n${path.relative(process.cwd(), mp4)}  ` +
  `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`)
