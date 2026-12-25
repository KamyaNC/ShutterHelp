// Trains src/lib/intent-model.json: `node scripts/train-intent.mjs` from the project folder.
// Reads every {label: [sentences]} file in ml/data/derived/intent. `--check` only cross-checks.
// With `command`: src/lib/command-model.json from ml/data/derived/command, wordings of commands.
// With `pose`: src/lib/pose-model.json from ml/data/derived/pose, questions about poses.
// With `mood`: src/lib/mood-model.json from ml/data/derived/mood, the feeling in a remark.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DIM, featuresOf, loadIntent } from '../src/lib/intent.js';

const mood = process.argv.includes('mood');
const command = process.argv.includes('command');
const pose = process.argv.includes('pose');
const kind = mood ? 'mood' : command ? 'command' : pose ? 'pose' : 'intent';
const OUT = `src/lib/${kind}-model.json`;
const read = (dir, data = {}) => {
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) for (const [k, v] of Object.entries(JSON.parse(readFileSync(dir + f)))) (data[k] ??= []).push(...v);
  return data;
};
const data = read(`ml/data/derived/${kind}/`);
// A blurred background is what Motion mode makes; Portrait is about framing.
if (command) {
  const blurred = (t) => /blur|background|backdrop|behind|peech|pich|\bbg\b|dhund|soft|focus|dslr|bokeh/.test(t);
  data.motion.push(...data.portrait.filter(blurred));
  data.portrait = data.portrait.filter((t) => !blurred(t));
}
// Everything the other two models know is no command.
if (pose) for (const [k, v] of Object.entries(read('ml/data/derived/intent/'))) if (['overheard', 'general'].includes(k)) data.none.push(...new Set(v));
if (pose) data.none.push(...read('ml/data/derived/command/').none);
if (command) for (const dir of ['intent', 'mood']) for (const v of Object.values(read(`ml/data/derived/${dir}/`))) data.none.push(...[...new Set(v)].filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 220)) === 0));
// Everything the other model knows has no mood of its own, except what people say about their lives.
if (mood) for (const [k, v] of Object.entries(read('ml/data/derived/intent/'))) if (!['overheard', 'tired', 'occasion', 'introduce', 'nervous', 'happy', 'fine'].includes(k)) data.none.push(...[...new Set(v)].filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 90)) === 0));
// No test sentence may be in the training data.
const test = JSON.parse(readFileSync('../.hambinod/rig/friend-phrases.json'));
const social = JSON.parse(readFileSync('../.hambinod/rig/social-test.json'));
const fresh = JSON.parse(readFileSync('../.hambinod/rig/social-test-2.json'));
const blind = readdirSync('../.hambinod/saved/blind').flatMap((f) => JSON.parse(readFileSync(`../.hambinod/saved/blind/${f}`)).map((x) => x.s ?? x[1]));
const wordings = readdirSync('../.hambinod/saved').filter((f) => /^(?:commands|pose)-blind.*\.json$/.test(f)).flatMap((f) => Object.values(JSON.parse(readFileSync(`../.hambinod/saved/${f}`))).flat()).map((x) => x.t ?? x);
const seen = new Set([...wordings, ...(mood ? blind : []), ...social.single.map((x) => x.t), ...fresh.single.map((x) => x.t), ...fresh.notForApp, ...social.dialogues.flatMap((d) => d.turns.map((x) => x.user)), ...social.notForApp, ...test.photo.map((p) => p.t), ...test.social.map((p) => p.t), ...test.offtopic, ...test.overheard]);
const labels = Object.keys(data);
const rows = [];
let dropped = 0;
for (const [l, name] of labels.entries()) for (const t of new Set(data[name])) seen.has(t) ? dropped++ : rows.push([l, featuresOf(t), t]);

let seed = 7;
const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Softmax regression with AdaGrad, dropout, label smoothing and balanced classes.
function fit(train, { epochs = 25, lr = 0.05, drop = 0.25 } = {}) {
  const K = labels.length;
  const W = new Float32Array(K * DIM), B = new Float32Array(K), G = new Float32Array(K * DIM).fill(1e-3), GB = new Float32Array(K).fill(1e-6);
  const n = Array(K).fill(0);
  for (const [l] of train) n[l]++;
  const weight = n.map((c) => Math.sqrt(train.length / K / Math.max(1, c)));
  for (let e = 0; e < epochs; e++)
    for (const [l, f] of shuffle([...train])) {
      const g = f.filter(() => rnd() > drop).map(([i, v]) => [i, v / (1 - drop)]);
      const z = Array.from({ length: K }, (_, k) => g.reduce((s, [i, v]) => s + v * W[k * DIM + i], B[k]));
      const m = Math.max(...z), ex = z.map((x) => Math.exp(x - m)), sum = ex.reduce((a, b) => a + b, 0);
      for (let k = 0; k < K; k++) {
        const d = (ex[k] / sum - (k === l ? 0.95 : 0.05 / (K - 1))) * weight[l];
        GB[k] += d * d;
        B[k] -= (lr * d) / Math.sqrt(GB[k]);
        for (const [i, v] of g) {
          const j = k * DIM + i, step = d * v;
          G[j] += step * step;
          W[j] -= (lr * 6 * step) / Math.sqrt(G[j]);
        }
      }
    }
  const scale = W.reduce((a, x) => Math.max(a, Math.abs(x)), 0) / 127;
  return { labels, bias: [...B].map((x) => +x.toFixed(4)), scale: +scale.toPrecision(6), weights: Buffer.from(Int8Array.from(W, (x) => Math.round(x / scale)).buffer).toString('base64') };
}

// One fifth is held back, to see how it copes with new sentences.
shuffle(rows);
const cut = Math.floor(rows.length / 5);
const run = loadIntent(fit(rows.slice(cut)));
let right = 0, talk = 0, answered = 0, photo = 0, lost = 0;
for (const [l, , t] of rows.slice(0, cut)) {
  const r = run(t), other = (x) => x === 'overheard' || x === 'general';
  if (r.label === labels[l]) right++;
  if (labels[l] === 'overheard') {
    talk++;
    if (!other(r.label) && r.p >= 0.4) answered++;
  } else if (labels[l] !== 'general') {
    photo++;
    if (other(r.label) || r.p < 0.4) lost++;
  }
}
console.log(`${rows.length} sentences, ${labels.length} labels, ${dropped} test sentences left out`);
if (command || pose) {
  const none = labels.indexOf('none');
  for (const th of [0.5, 0.6, 0.7, 0.8]) {
    let ok = 0, wrong = 0, all = 0, acted = 0, calm = 0;
    for (const [l, , t] of rows.slice(0, cut)) {
      const r = run(t), did = r.label !== 'none' && r.p >= th;
      if (l === none) calm++, (acted += did);
      else all++, (ok += did && r.label === labels[l]), (wrong += did && r.label !== labels[l]);
    }
    console.log(`held back, sure from ${th}: obeyed ${ok}/${all}, wrong command ${wrong}, acted on ${acted}/${calm} sentences that were none`);
  }
} else if (mood) {
  const cheered = rows.slice(0, cut).filter(([l, , t]) => ['sad', 'hard'].includes(labels[l]) && ['news', 'relief'].includes(run(t).label));
  const lostMood = rows.slice(0, cut).filter(([l, , t]) => labels[l] !== 'none' && run(t).label === 'none').length;
  const made = rows.slice(0, cut).filter(([l, , t]) => labels[l] === 'none' && run(t).label !== 'none' && run(t).p >= 0.6).length;
  console.log(`held back: right ${((100 * right) / cut).toFixed(1)} %; bad news taken for good ${cheered.length}; mood missed ${lostMood}; mood seen where there is none ${made}`);
} else console.log(`held back: right ${((100 * right) / cut).toFixed(1)} %; talk to others answered ${answered}/${talk}; questions to the app missed ${lost}/${photo}`);
if (!process.argv.includes('--check')) {
  const fitted = fit(rows, { epochs: 35 });
  if (command || pose) {
    // The words these requests are made of, each used in at least two of them. A sentence with other words is about something else.
    const uses = new Map();
    for (const [l, , t] of rows) if (labels[l] !== 'none') for (const w of new Set(t.toLowerCase().replace(/[’']/g, '').split(/[^a-z]+/))) if (w.length > 2) uses.set(w, (uses.get(w) ?? 0) + 1);
    fitted.words = [...uses].filter(([, n]) => n > 1).map(([w]) => w).sort().join(' ');
  }
  const model = JSON.stringify(fitted);
  writeFileSync(OUT, model);
  console.log(`wrote ${OUT}, ${model.length} bytes`);
}
