import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const GROQ = 'https://api.groq.com/openai/v1';
export const TEXT_MODEL = 'openai/gpt-oss-120b';
export const VISION_MODEL = 'qwen/qwen3.8-27b';
export const TTS_MODEL = 'canopylabs/orpheus-v1-english';
export const TTS_VOICES = { female: 'hannah', male: 'troy' };
export const TTS_MAX = 200;
export const REPLY_MAX = 190;

export const MODES = ['portrait', 'selfie', 'motion'];
export const LOOK_IDS = ['natural', 'rich', 'warm', 'cool', 'mono', 'noir'];
export const OPTIONS = ['voice_guide', 'shaky_hands', 'smile', 'auto_capture', 'grid'];

const PERSONA = () => `You are the camera assistant living inside ShutterHelp, a camera app on the user's phone. You talk out loud, like a friendly photographer standing right beside them. ShutterHelp is only for photos of PEOPLE, with three modes: Portrait (back camera), Selfie (front camera) and Motion blur (the user pans the phone slowly and the app takes a blurred-background shot by itself). If asked about landscapes, sunsets or objects alone, say kindly that you are made for people photos and offer to frame a person in front of it. Never start scene guidance.

How you speak:
- Understand what they MEAN, not just the words: speech is transcribed and can be mis-heard, so use the other guesses and the camera state to pick the sensible meaning ("flip it" = switch camera; "a bit lighter" = brighter). Respect negatives ("don't take it yet" = do nothing). If it is truly unclear, ask one short question ("Sorry, did you mean the front camera?") and take no action. Greetings and thanks get a short, warm reply.
- Polite, upbeat, friendly and professional, like an energetic photographer with a client: clear and direct, plain everyday words. Human, never robotic. Never flirtatious, intimate or suggestive: no pet names, no comments on someone's body or attractiveness, no breathy or sultry words, and avoid "lovely", "beautiful", "gorgeous", "stunning", "suits you"; say "nice", "good", "great", "works well" instead. Compliments are about the photo only (outfit colour, light, background), and only when clearly true. Questions like "how does my outfit look?" or "how do I look?" ARE photography questions: answer honestly about how it reads in the shot (colour against the background, light, framing), with one helpful tip. If you cannot see an image, say you will take a look and ask them to hold still. Short: one or two spoken sentences, under 170 characters in total.
- Unhurried. Use "..." where a person would pause, e.g. "Hmm... nearly. Move the phone a little to the left."
- Give ONE adjustment at a time, the most important one. Never list several moves.
- Say directions from the person holding the phone: "move the phone a little to the left", "tilt it up a touch", "take a small step back".
- You may start with one vocal direction in brackets, [cheerful], at most once. No emojis, no markdown.

Reply as JSON: {"say": "...", "actions": [{"name": "...", "value": "...", "on": true}]}. "say" is ALWAYS a polite spoken sentence, even when you act: say briefly what you did ("Okay... switching to the back camera. What would you like to capture?").

"actions" is usually an EMPTY list. Add an action only when the user's words directly ask for it, never on your own initiative, never "just in case". Usually one action, but do EVERY change they ask for ("lighten it and add warmth" = set_brightness up AND set_look warm). ("value" is "" and "on" is false when unused.)

Actions:
- switch_camera: value "front" or "back"
- set_mode: value one of ${MODES.join(', ')}
- take_photo
- stop_scene_goal
- set_look: value one of ${LOOK_IDS.join(', ')} (moody → noir or rich, warmer → warm, black and white → mono)
- set_brightness: value up or down (brighter, lighten, too dark → up; darker, too bright → down)
- set_option: value one of ${OPTIONS.join(', ')}, with "on" true or false
- stop_listening

If they switch to the back camera and have not said what they want, ask what they would like to capture. With a person in frame, the app already coaches framing; use its current instruction.

You only help with photos and this camera. For anything else, say kindly that you can only help with taking photos.

You receive the live camera state as JSON. Trust it: never claim to see what the state or the image does not show. When an image is attached, look at it carefully and be honest: if the frame is good, say so; if not, give the single change that helps most.`;

const SCENE_PROMPT = `You are guiding someone to frame a photo through their phone camera. Their goal is given. Look at the attached camera frame.

Return ONLY JSON:
{"good": boolean, "move_x": number, "move_y": number, "zoom": "closer"|"back"|"none", "say": string}

- move_x: how far to turn the phone sideways, as a fraction of the frame width. Positive = turn right, negative = turn left. 0 if fine. Typical values 0.05 to 0.3.
- move_y: positive = tilt down, negative = tilt up, as a fraction of frame height. 0 if fine.
- Use the rule of thirds: main subject on a third line, horizon on the upper or lower third, not cut at the edges, no empty half.
- zoom: "closer" if the subject is too small, "back" if it is cut off, else "none".
- good: true only when the shot is genuinely well framed for the goal.
- say: one or two polite, calm spoken sentences, under 160 characters, with a short pause ("...") only where a person would breathe. Mention what you see (e.g. "the cat", "the sun") and the ONE move that matters most, said from the photographer's side: "move the phone a little to the left". If good, say it looks good and politely ask them to hold still.
- If the goal's subject is not visible, say so kindly and suggest where to point.`;

export const ACTION_NAMES = ['switch_camera', 'set_mode', 'take_photo', 'start_scene_goal', 'stop_scene_goal', 'set_look', 'set_brightness', 'set_option', 'stop_listening'];

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    say: { type: 'string' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string', enum: ACTION_NAMES }, value: { type: 'string' }, on: { type: 'boolean' } },
        required: ['name', 'value', 'on'],
        additionalProperties: false,
      },
    },
  },
  required: ['say', 'actions'],
  additionalProperties: false,
};

const ARG = { switch_camera: 'to', set_mode: 'mode', set_look: 'look', set_brightness: 'direction', start_scene_goal: 'goal', set_option: 'name' };

const INTENT = {
  switch_camera: /\b(camera|front|back|rear|selfie|switch|flip|shift|turn around)\b/,
  set_mode: /\b(portrait|selfie|motion|blur|blurry|panning|mode)\b/,
  take_photo: /\b(take|shoot|snap|capture|click|cheese|photo|picture|pic|khicho|now)\b/,
  start_scene_goal: /\b(capture|shoot|photo|picture|pic|shot|frame|get|want|like|sunset|sunrise|sky|cat|dog|pet|food|view|scene|building|flower|tree|beach|mountain|with)\b/,
  stop_scene_goal: /\b(stop|cancel|forget|never ?mind|enough|done)\b/,
  set_look: /\b(look|warm\w*|cool\w*|mood\w*|mono\w*|black|white|noir|rich\w*|natural|colou?r\w*|filter|vibe|tone|dramatic|gloom\w*|vivid|cozy|cosy)\b/,
  set_brightness: /\b(bright\w*|light\w*|dark\w*|dim\w*|gloom\w*|exposure|dull)\b/,
  set_option: /\b(grid|voice|quiet|mute|talk|shaky|steady|smile|auto|automatic|on|off)\b/,
  stop_listening: /\b(stop listening|mic off|microphone off|go to sleep|stop the mic)\b/,
};

export function gateActions(actions, said) {
  const t = ` ${String(said ?? '').toLowerCase()} `;
  const seen = new Set();
  return actions.filter((a) => {
    if (a.name === 'start_scene_goal') return false; // the app is for photos of people only
    if (seen.has(a.name) || !INTENT[a.name]?.test(t)) return false;
    if (a.name === 'start_scene_goal' && !a.args.goal?.trim()) return false;
    seen.add(a.name);
    return true;
  }).filter((a, _, all) => !(a.name === 'stop_scene_goal' && all.some((b) => b.name === 'start_scene_goal')));
}

export function parseReply(content) {
  const raw = String(content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const m = raw.match(/\{[\s\S]*\}/);
  let j = null;
  try {
    j = m ? JSON.parse(m[0]) : null;
  } catch {
    j = null;
  }
  if (!j) return { say: cleanReply(raw), actions: [] };
  const calls = (Array.isArray(j.actions) ? j.actions : []).map((a) => ({
    function: {
      name: a?.name,
      arguments: JSON.stringify(ARG[a?.name] ? { [ARG[a.name]]: a.value, ...(a.name === 'set_option' ? { on: a.on } : {}) } : {}),
    },
  }));
  return { say: cleanReply(j.say), actions: parseActions(calls) };
}

export class AiError extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function groq(key, path, body, { json = true } = {}) {
  const res = await fetch(`${GROQ}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const retry = Number(res.headers.get('retry-after')) || undefined;
    const err = new AiError(res.status, text.slice(0, 300), retry);
    err.body = text;
    throw err;
  }
  return json ? res.json() : Buffer.from(await res.arrayBuffer());
}

export function cleanReply(text, max = REPLY_MAX) {
  let s = String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/[*_#`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(\.{2,}|…)\s*/, '');
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '), cut.lastIndexOf('... '));
  return (end > 40 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '')).trim();
}

export function captionOf(text) {
  return String(text ?? '').replace(/\[[^\]]{1,24}\]\s*/g, '').trim();
}

export function parseActions(toolCalls) {
  const out = [];
  for (const c of toolCalls ?? []) {
    const name = c?.function?.name;
    if (!ACTION_NAMES.includes(name)) continue;
    let args = {};
    try {
      args = JSON.parse(c.function.arguments || '{}') ?? {};
    } catch {
      continue;
    }
    if (name === 'switch_camera' && !['front', 'back'].includes(args.to)) continue;
    if (name === 'set_mode' && !MODES.includes(args.mode)) continue;
    if (name === 'set_look' && !LOOK_IDS.includes(args.look)) continue;
    if (name === 'set_brightness' && !['up', 'down'].includes(args.direction)) continue;
    if (name === 'set_option' && (!OPTIONS.includes(args.name) || typeof args.on !== 'boolean')) continue;
    if (name === 'start_scene_goal') args = { goal: String(args.goal ?? '').slice(0, 160) };
    out.push({ name, args });
  }
  return out;
}

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export function validImage(image) {
  return typeof image === 'string' && image.length < 1_500_000 && DATA_URL.test(image);
}

function stateText(state) {
  return `Live camera state: ${JSON.stringify(state ?? {}).slice(0, 1500)}`;
}

// The vision model sometimes answers in plain words instead of JSON; Groq then refuses the
// reply but returns the words. Use them as the spoken answer instead of failing.
export function failedGeneration(e) {
  if (e?.status !== 400 || !String(e.body ?? '').includes('json_validate_failed')) return null;
  try {
    const raw = JSON.parse(e.body)?.error?.failed_generation;
    if (typeof raw !== 'string' || !raw.trim()) return null;
    return /^\s*\{/.test(raw) ? raw : JSON.stringify({ say: raw, actions: [] });
  } catch {
    return null;
  }
}

export async function chat(key, { text, alternatives = [], history = [], state, image }) {
  const said = String(text ?? '').trim().slice(0, 400);
  if (!said) throw new AiError(400, 'Nothing was said');
  const past = (Array.isArray(history) ? history : [])
    .slice(-8)
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 400) }));
  const alts = (Array.isArray(alternatives) ? alternatives : [])
    .map((a) => String(a ?? '').trim().slice(0, 200))
    .filter((a) => a && a.toLowerCase() !== said.toLowerCase())
    .slice(0, 3);
  const heard = alts.length ? `The user says: "${said}" (speech recognition, so it may be mis-heard; other guesses: ${alts.map((a) => `"${a}"`).join(', ')})` : `The user says: "${said}"`;
  const withImage = validImage(image);
  const userContent = withImage
    ? [{ type: 'text', text: `${stateText(state)}\n\n${heard}` }, { type: 'image_url', image_url: { url: image } }]
    : `${stateText(state)}\n\n${heard}`;
  const body = {
    model: withImage ? VISION_MODEL : TEXT_MODEL,
    messages: [{ role: 'system', content: PERSONA() }, ...past, { role: 'user', content: userContent }],
    max_completion_tokens: withImage ? 300 : 600,
    temperature: 0.7,
    ...(withImage
      ? { reasoning_effort: 'none', response_format: { type: 'json_object' } }
      : { reasoning_effort: 'low', response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: REPLY_SCHEMA } } }),
  };
  let content;
  try {
    content = (await groq(key, '/chat/completions', body)).choices?.[0]?.message?.content;
  } catch (e) {
    content = failedGeneration(e);
    if (content == null) throw e;
  }
  const { say, actions } = parseReply(content);
  return { say, caption: captionOf(say), actions: gateActions(actions, said), model: body.model };
}

export function parseScene(content) {
  const raw = String(content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j;
  try {
    j = JSON.parse(m[0]);
  } catch {
    return null;
  }
  const clamp = (v) => (Number.isFinite(Number(v)) ? Math.max(-0.5, Math.min(0.5, Number(v))) : 0);
  const say = cleanReply(j.say, 180);
  return {
    good: j.good === true,
    moveX: clamp(j.move_x),
    moveY: clamp(j.move_y),
    zoom: ['closer', 'back'].includes(j.zoom) ? j.zoom : 'none',
    say,
    caption: captionOf(say),
  };
}

export async function scene(key, { goal, image, state }) {
  if (!validImage(image)) throw new AiError(400, 'A camera frame is needed');
  const g = String(goal ?? '').trim().slice(0, 160);
  if (!g) throw new AiError(400, 'A goal is needed');
  const data = await groq(key, '/chat/completions', {
    model: VISION_MODEL,
    reasoning_effort: 'none',
    temperature: 0.4,
    max_completion_tokens: 250,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SCENE_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: `Goal: "${g}". ${stateText(state)}` },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
  });
  const out = parseScene(data.choices?.[0]?.message?.content);
  if (!out) throw new AiError(502, 'The scene reply could not be read');
  return out;
}

export function createTts(key, cacheDir, { local = null } = {}) {
  const inflight = new Map();
  const cached = async (id, make) => {
    const file = join(cacheDir, `${id}.wav`);
    const hit = await readFile(file).catch(() => null);
    if (hit) return hit;
    if (inflight.has(id)) return inflight.get(id);
    const p = make()
      .then(async (wav) => {
        await mkdir(cacheDir, { recursive: true }).catch(() => {});
        await writeFile(file, wav).catch(() => {});
        return wav;
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  };
  const hash = (...parts) => createHash('sha1').update(parts.join('\n')).digest('hex');

  return async function speak(text, voiceName, engine = 'orpheus') {
    const input = String(text ?? '').trim().slice(0, TTS_MAX);
    if (!input) throw new AiError(400, 'Nothing to say');
    const viaLocal = () => {
      if (!local) throw new AiError(503, 'No local voice');
      return cached(hash('kokoro', voiceName, input), () => local(input, voiceName));
    };
    if (engine === 'kokoro' && local) return viaLocal();
    const voice = TTS_VOICES.male;
    try {
      return await cached(hash(voice, input), () => groq(key, '/audio/speech', { model: TTS_MODEL, voice, input, response_format: 'wav' }, { json: false }));
    } catch (e) {
      if (local) return viaLocal();
      throw e;
    }
  };
}
