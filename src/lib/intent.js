// A small language model for one job: what does this sentence ask of the camera? It knows words,
// word pairs and word pieces, so it also copes with wording nobody listed. Runs on the phone.
export const DIM = 4096;
const hash = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 15;
  return (h >>> 0) % DIM;
};
export function featuresOf(text) {
  const words = String(text ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\+/g, ' plus ').replace(/\d+/g, ' 0 ').replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, 24);
  const out = new Map();
  const add = (key, v) => out.set(hash(key), (out.get(hash(key)) ?? 0) + v);
  const w = ['^', ...words, '$'];
  for (let i = 1; i < w.length - 1; i++) {
    add(`w ${w[i]}`, 1);
    const p = `<${w[i]}>`;
    for (let k = 0; k + 4 <= p.length; k++) add(`c ${p.slice(k, k + 4)}`, 0.35);
  }
  for (let i = 0; i < w.length - 1; i++) add(`b ${w[i]} ${w[i + 1]}`, 0.8);
  for (let i = 0; i < w.length - 2; i++) add(`t ${w[i]} * ${w[i + 2]}`, 0.5);
  add(`n ${Math.min(6, words.length >> 1)}`, 0.5);
  const len = Math.sqrt([...out.values()].reduce((s, v) => s + v * v, 0)) || 1;
  return [...out].map(([i, v]) => [i, v / len]);
}

// model: { labels, bias: [], scale, weights: base64 of int8 [label][dim] }
export function loadIntent(model) {
  const bytes = Uint8Array.from(atob(model.weights), (c) => c.charCodeAt(0));
  const w = new Int8Array(bytes.buffer);
  return (text) => {
    const f = featuresOf(text);
    const z = model.labels.map((_, l) => f.reduce((s, [i, v]) => s + v * w[l * DIM + i] * model.scale, model.bias[l]));
    const top = Math.max(...z);
    const e = z.map((x) => Math.exp(x - top));
    const sum = e.reduce((a, b) => a + b, 0);
    const best = z.indexOf(top);
    // others: how likely it was said to somebody else
    const of = (name) => (e[model.labels.indexOf(name)] ?? 0) / sum;
    return { label: model.labels[best], p: e[best] / sum, of, others: (e[model.labels.indexOf('overheard')] ?? 0) / sum };
  };
}
