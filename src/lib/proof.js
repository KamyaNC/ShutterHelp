// Why this photo is a good one: what was measured at the moment it was taken. Shown under the photo.
import { QUALITY_THRESHOLD } from './quality.js';

const CHECKS = {
  level: ['Phone held level', 'Phone a little tilted'],
  distance: ['Right distance', 'Distance could be better'],
  eyes: ['Eyes at the right height', 'Eyes a bit too high or low'],
  horizontal: ['Well placed in the frame', 'A bit off to one side'],
  crop: ['Not cut at a joint', 'Cut at a joint'],
  angle: ['Good camera angle', 'Camera angle could be better'],
  exposure: ['Face well lit', 'Light on the face could be better'],
};

// Full body is judged by the feet and the room above the head; without a face, light is that of the whole picture.
const FULL = { crop: ['Feet in the frame', 'Feet cut off'], eyes: ['Good room above the head', 'Too much or too little room above the head'] };
const SCENE = ['Good light in the picture', 'Light in the picture could be better'];

// Kept with the photo. null when no person was measured: then nothing can be claimed.
export function shotProof(guidance, burst = null) {
  if (!guidance?.state || !(guidance.score > 0)) return null;
  return { score: Math.round(guidance.score * 100), state: guidance.state, full: guidance.shotId === 'full', faceLit: guidance.faceLit !== false, ...(burst && { burst }) };
}

export function proofRows({ proof, quality }) {
  if (!proof) return [];
  const words = { ...CHECKS, ...(proof.full && FULL), ...(proof.faceLit === false && { exposure: SCENE }) };
  const rows = Object.entries(words).flatMap(([id, [yes, no]]) => (proof.state[id] ? [{ ok: proof.state[id] === 'ok', text: proof.state[id] === 'ok' ? yes : no }] : []));
  if (proof.burst?.eyesOpen != null) rows.push({ ok: proof.burst.eyesOpen, text: proof.burst.eyesOpen ? 'Eyes open' : 'Eyes closed' });
  if (quality) {
    const flawed = quality.label !== 'sharp' && quality.confidence >= QUALITY_THRESHOLD;
    if (quality.label === 'sharp' || flawed) rows.push({ ok: !flawed, text: flawed ? { motion: 'A little shaken', defocus: 'Out of focus', haze: 'Hazy', noise: 'Grainy' }[quality.label] : 'Sharp' });
  }
  return rows;
}

export const burstText = ({ burst } = {}) => (burst?.of > 1 ? `Picked from ${burst.of} pictures: ${burst.eyesOpen == null ? '' : 'open eyes first, then '}${burst.smile ? 'the best smile that is not blurred' : 'the clearest one'}.` : null);
