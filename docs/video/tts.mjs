/**
 * Arabic narration for the videos, via Gemini text-to-speech.
 *
 * Each scene is sent as a whole, not a sentence at a time. Gemini paces a
 * paragraph itself, with pauses of half a second to a second between
 * sentences, and one request per scene keeps the tone consistent across the
 * scene and stays well inside the TTS rate limits. Only scenes longer than
 * CHUNK_CHARS are split, at sentence boundaries, because delivery drifts on
 * very long inputs.
 *
 * Direction goes in as an inline audio tag ("[calm]"). Measured on this
 * script: a written instruction such as "Read aloud in a calm voice:" is
 * spoken out loud as part of the narration, in Arabic or in English, and
 * the TTS models do not accept a system instruction.
 *
 * Each scene becomes one .mp3 whose duration then drives the scene's length in
 * the finished video, so the picture follows the voice rather than the reverse.
 * A scene whose text, voice and model are unchanged since the last run is not
 * synthesised again.
 *
 * Needs GEMINI_API_KEY in the environment. The narration text is sent to
 * Google to synthesise it; the text is the project's own explainer copy,
 * nothing sensitive.
 *
 *   GEMINI_API_KEY=... node tts.mjs           all scenes, voice from scenes.json
 *   node tts.mjs --voice Kore                 another prebuilt Gemini voice
 *   node tts.mjs --only 04-url                re-record one scene after an edit
 *   node tts.mjs --force                      ignore the cache
 */

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import path from 'node:path'

/** Which scene file to build, and where its artefacts go. */
function specArg() {
  const i = process.argv.indexOf('--spec')
  return i === -1 ? 'scenes.json' : process.argv[i + 1]
}
const SPEC_FILE = specArg()
// Strip the extension first: doing it the other way round leaves "scenes.json"
// as "json", which would send the default video to build/json.
const SPEC_NAME =
  SPEC_FILE.replace(/\.json$/, '').replace(/^scenes\.?/, '') || 'walkthrough'

const run = promisify(execFile)
const HERE = import.meta.dirname
const OUT = path.join(HERE, 'build', SPEC_NAME, 'audio')

const MODEL = 'gemini-3.8-flash-tts'
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`
/** Spoken style. An audio tag, not a sentence: see the note above. */
const STYLE_TAG = '[calm]'
/** Scenes longer than this are split at sentence ends. */
const CHUNK_CHARS = 600
/** Silence between the chunks of one split scene (seconds). */
const CHUNK_GAP = 0.5
/** Gemini answers with 16-bit mono PCM at this rate. */
const SAMPLE_RATE = 24000

/** Split text into pieces of at most CHUNK_CHARS, ending on sentence marks. */
function chunks(text) {
  const sentences = text.trim().match(/[^.؟!؛]+[.؟!؛]*/g) ?? [text]
  const out = []
  let buf = ''
  for (const s of sentences) {
    if (buf && (buf + s).length > CHUNK_CHARS) {
      out.push(buf.trim())
      buf = ''
    }
    buf += s
  }
  if (buf.trim()) out.push(buf.trim())
  return out
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Synthesise one piece of text to a WAV file. Retries on 429 and 5xx, which
 * the TTS models return often under load, with a growing wait.
 */
async function speak(text, voice, file, key) {
  const body = JSON.stringify({
    contents: [{ parts: [{ text: `${STYLE_TAG} ${text}` }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  })

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body,
    })
    if (res.ok) {
      const data = await res.json()
      const audio = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData
      if (!audio) throw new Error(`no audio in the response for: ${text.slice(0, 40)}…`)
      const pcm = Buffer.from(audio.data, 'base64')
      // The mime type has said both audio/wav and audio/L16 for the same model;
      // a RIFF header is the reliable test.
      const raw = pcm.subarray(0, 4).toString() === 'RIFF' ? null : pcm
      if (raw) {
        await writeFile(file + '.pcm', raw)
        await run('ffmpeg', [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', file + '.pcm', file,
        ])
        await rm(file + '.pcm')
      } else {
        await writeFile(file, pcm)
      }
      return
    }

    const retryable = res.status === 429 || res.status >= 500
    const detail = (await res.text()).slice(0, 200)
    if (!retryable || attempt >= 6) {
      throw new Error(`Gemini TTS ${res.status}: ${detail}`)
    }
    const wait = Math.min(60, 5 * 2 ** (attempt - 1))
    console.log(`    ${res.status}, retrying in ${wait}s`)
    await sleep(wait * 1000)
  }
}

async function silence(seconds, file) {
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `anullsrc=r=${SAMPLE_RATE}:cl=mono`,
    '-t', String(seconds), file,
  ])
}

async function duration(file) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file,
  ])
  return Number(stdout.trim())
}

const args = process.argv.slice(2)
const argOf = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}

const key = process.env.GEMINI_API_KEY
if (!key) {
  console.error('GEMINI_API_KEY is not set')
  process.exit(1)
}

const spec = JSON.parse(await readFile(path.join(HERE, SPEC_FILE), 'utf8'))
const voice = argOf('--voice') ?? spec.voice
const only = argOf('--only')
const force = args.includes('--force')

await mkdir(OUT, { recursive: true })
const parts = path.join(OUT, 'parts')
await rm(parts, { recursive: true, force: true })
await mkdir(parts, { recursive: true })

console.log(`model: ${MODEL}   voice: ${voice}`)

// Merge rather than replace: re-recording one scene with --only must not
// discard the timings of the others, which the build depends on.
const timingsFile = path.join(OUT, 'timings.json')
let timings = {}
try {
  timings = JSON.parse(await readFile(timingsFile, 'utf8'))
} catch {
  // First run.
}

/** What each scene's audio was made from, so unchanged scenes are skipped. */
const cacheFile = path.join(OUT, 'sources.json')
let sources = {}
try {
  sources = JSON.parse(await readFile(cacheFile, 'utf8'))
} catch {
  // First run.
}

for (const scene of spec.scenes) {
  if (only && scene.id !== only) continue
  if (!scene.narration?.trim()) continue

  const out = path.join(OUT, `${scene.id}.mp3`)
  const source = createHash('sha256')
    .update([MODEL, voice, STYLE_TAG, scene.narration].join('\n'))
    .digest('hex')
  if (!force && sources[scene.id] === source && scene.id in timings) {
    console.log(`  ${scene.id.padEnd(18)} unchanged    ${timings[scene.id]}s`)
    continue
  }

  const pieces = chunks(scene.narration)
  const list = []
  for (const [i, text] of pieces.entries()) {
    const speech = path.join(parts, `${scene.id}-${i}.wav`)
    await speak(text, voice, speech, key)
    list.push(speech)
    if (i < pieces.length - 1) {
      const quiet = path.join(parts, `${scene.id}-${i}-gap.wav`)
      await silence(CHUNK_GAP, quiet)
      list.push(quiet)
    }
  }

  const manifest = path.join(parts, `${scene.id}.txt`)
  await writeFile(manifest, list.map((f) => `file '${f}'`).join('\n'))
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'concat', '-safe', '0', '-i', manifest,
    '-c:a', 'libmp3lame', '-q:a', '2', out,
  ])

  timings[scene.id] = Number((await duration(out)).toFixed(2))
  sources[scene.id] = source
  // Saved per scene, so a run stopped by a quota error keeps what it made.
  await writeFile(cacheFile, JSON.stringify(sources, null, 2) + '\n')
  await writeFile(timingsFile, JSON.stringify(timings, null, 2) + '\n')
  console.log(`  ${scene.id.padEnd(18)} ${pieces.length} request(s)  ${timings[scene.id]}s`)
}

// Keep the file in scene order so it reads as a running order.
const ordered = Object.fromEntries(
  spec.scenes.filter((s) => s.id in timings).map((s) => [s.id, timings[s.id]]),
)
await writeFile(timingsFile, JSON.stringify(ordered, null, 2) + '\n')
const total = Object.values(ordered).reduce((a, b) => a + b, 0)
console.log(`\nnarration total: ${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, '0')}`)
