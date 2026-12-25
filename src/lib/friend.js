// Talk like a friend who is good at photography. Everyday questions about the photo are answered
// on the phone, from what the camera sees now. Nothing here goes to the cloud.
import { staysPrivate } from './chat.js';
import { poseGuess, poseQuestion, setPoseModel } from './pose-talk.js';
import { setCommandModel } from './command-model.js';
import { loadIntent } from './intent.js';
import { viewLines } from './view-talk.js';

// The rules below are sure of what they know. The trained model covers all other wordings.
let model = null;
export const setTalkModel = (json) => (model = json && loadIntent(json));
let loading = null;
// A second small model: the feeling in a remark (sad, hard, relief, news, miss, worry, none).
let mood = null;
export const setMoodModel = (json) => (mood = json && loadIntent(json));
export const moodModel = (text) => mood?.(text) ?? null;
export const loadTalkModel = () =>
  (loading ??= Promise.all([import('./intent-model.json'), import('./mood-model.json'), import('./command-model.json'), import('./pose-model.json')])
    .then(([m, f, c, p]) => (setPoseModel(p.default ?? p), setTalkModel(m.default ?? m), setMoodModel(f.default ?? f), setCommandModel(c.default ?? c)))
    .catch(() => (loading = null)));
const SURE = 0.4;
const VERY_SURE = 0.6; // for small talk and for turning something down: silence is better than a wrong word
const PICTURE_SURE = 0.7; // this one sends a picture
// Small talk is chat.js.
const SOCIAL = new Set(['greet', 'howareyou', 'fine', 'bye', 'thanks', 'sorry', 'nervous', 'tired', 'happy', 'occasion', 'introduce', 'praise', 'who', 'there']);
export const talkModel = (text) => model?.(text) ?? null;

const norm = (t) => ` ${String(t ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\+/g, ' plus ').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const LEAD = /^ (?:(?:hey|hi|ok|okay|so|and|but|um|uh|hmm|well|now|please|wait|yaar|bro|buddy|man|dude|(?:kindly )?tell me|be honest|just|do you think|you think|what do you think) )+/;

// Said to somebody else, or about another time or place.
const ELSEWHERE = /\b(yesterday|tomorrow|tonight|last (?:night|week|month|year)|office|meeting|school|work|dinner|lunch|kitchen|car|bus|train|traffic|he|she|they|his|her|their|mom|dad|sofa|table|chair|tv|fridge|door|shop|store|money|call|email|message|project|report|garage|garden|hotel|bathroom|hall|house|home|battery|charge)\b/;
// About the app's own cameras and settings: a word on the framing would be the wrong answer.
const SETTING = /\b(?:front|back|rear|main|other|which|selfie) (?:camera|cam|mode)\b|\b(?:portrait|motion|manual|auto) mode\b|\b(?:grid|filter|zoom|mode|modes|settings?|black and white|a selfie)\b|\b(?:switch|flip|change|turn)(?:ed)? the (?:camera|cam)\b/;
const ASKS = /^ (?:should|shall|do|does|did|am|are|is|was|were|have|can|could|would|will|how|hows|how's|what|whats|what's|which|where|when|who|need|too|any|got|ready|good|okay|far|near|closer|higher|lower|like|this|better|sit|chin|left|right)\b/;

// Things people ask a machine that have nothing to do with a photo.
const GENERAL = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|fifty|hundred) (?:plus|minus|times|x|into|multiplied by|divided by) (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|fifty|hundred)\b|\bwhat(?:'s| is) \d+ \d+ $|\b(?:square root|percent of|equation|algebra|calculus|integral|python|javascript|java|html|css|sql|c plus plus|algorithm|debug|compile|function that|(?:write|fix|explain) (?:me )?(?:a |some |the |this |my )*(?:code|program|script|function|essay|poem|story|email|letter|bug)|homework|capital of|president of|prime minister of|population of|translate|tell me a (?:joke|story)|sing (?:me )?a song|meaning of life|who invented|recipe for|stock price|bitcoin|exchange rate)\b/;

// Which way does the user suggest to go?
const FAR = /\b(far|farther|further|away|back|backward|backwards|behind|distance|arm'?s length)\b/;
const NEAR = /\b(near|nearer|close|closer|forward|forwards|come in|step in|move in|zoom)\b/;
const UP = /\b(higher|raise|up|upward|upwards|eye level|above)\b/;
const DOWN = /\b(lower|down|downward|downwards|below)\b/;
const TILT = /\b(tilt|tilted|angle|height|straight|level|crooked|slanted)\b/;
const MOVER = /\b(phone|camera|mobile|cam|i|we|me|it|myself|this|hold|keep|step|move|stand|go|come|bring|put)\b/;

function toward(t) {
  // "too close" asks about going back, "too far" about coming closer.
  if (/\btoo (?:close|near)\b|\b(?:very|so) (?:close|near)\b/.test(t)) return 'far';
  if (/\btoo (?:far|small|distant)\b|\b(?:very|so) far\b|\b(?:far|close) enough\b/.test(t)) return /\bfar enough\b/.test(t) ? 'far' : 'near';
  if (/\btoo high\b/.test(t)) return 'down';
  if (/\btoo low\b/.test(t)) return 'up';
  if (/\bcloser\b|\bnearer\b|\bforward\b/.test(t)) return 'near';
  if (/\b(?:sit|lie|calm|put it) down\b|\bcome back\b|\bgo back to\b|\bhow far\b.*\b(?:is|from here)\b/.test(t)) return null;
  if (UP.test(t)) return 'up';
  if (DOWN.test(t)) return 'down';
  if (FAR.test(t)) return 'far';
  if (NEAR.test(t)) return 'near';
  if (TILT.test(t)) return 'tilt';
  return null;
}

const RULES = [
  // "Am I looking fat": the usual "yes, nearly there" would be cruel.
  ['worry', /\b(?:look|looking|looks|is|are|too)\b.*\b(?:fat|big|ugly|old|tired|bad|awful|terrible|weird|chubby|thin|skinny|short|dull|pale|silly|stupid|double chin|wrinkl\w*|pimples?|dark circles)\b/],
  ['smile', /\b(?:should|shall|do|can) (?:i|we) smile\b|\bsmile or\b|\bwith (?:a )?smile\b|\bshow (?:my )?teeth\b/],
  ['sit', /\b(?:sit|sitting|stand|standing)\b.* or .*\b(?:sit|sitting|stand|standing)\b|\b(?:should|can|shall) (?:i|we) sit\b|\bbetter (?:sitting|standing)\b/],
  ['stand', /\bhow (?:should|do|can|to)(?: (?:i|we))? stand\b/],
  ['last', /\b(?:did|have) you (?:just )?(?:take|taken|took|get|got|click|clicked|capture|captured|snap|save|saved|shoot|shot)\b|\b(?:how|was|did|is) (?:that|the last|the previous|this last|my last)(?: one| photo| picture| pic| shot| click)*(?: one)? (?:good|okay|ok|fine|sharp|clear|blurry|come out|came out|turn out|look|nice|any good|better|alright|saved|clean)\b|\b(?:how|was) (?:was |did )?(?:that|the last|the previous|this last)(?: one| photo| picture| pic| shot| click)*(?: one)? $|\bhow did (?:that|it|the photo|the picture|the last one|this one)(?: one| photo| picture| shot)? (?:come out|turn out|go|look)\b|\bdid (?:it|that|the photo|the picture)(?: one)? (?:come out|turn out|work|save|get saved|click|go through)\b|\bwere my eyes (?:open|closed)\b|\bdid i blink\b|\bis it (?:saved|done|clicked|taken)\b/],
  ['hands', /\b(?:hands?|arms?|fingers|elbows?)\b|\b(?:sit|sitting|stand|standing|lean)\b.* or .*\b(?:sit|sitting|stand|standing|lean)\b|\b(?:should|can|shall|do) (?:i|we) (?:sit|lean|cross|fold|walk)\b|\bbetter (?:sitting|standing)\b|\bhow (?:should|do|can) (?:i|we) (?:stand|sit)\b/],
  ['turn', /\b(?:turn|rotate|tilt|move|angle|face) (?:my|our) (?:face|head|body|shoulders?|chin)\b|\bwhich (?:side|cheek|profile)\b|\b(?:my|the) chin\b|\bchin (?:up|down)\b|\b(?:left|right) or (?:left|right)\b|\b(?:side|front) (?:face|profile|pose|angle)\b|\bshoulders?\b|\b(?:turn|face) (?:sideways|to the side|a little|a bit|slightly|more|left|right|around|towards?)\b/],
  ['gaze', /\b(?:where|what|which way|which direction)\b.*\b(?:look|looking|stare|see|eyes)\b.*(?:at|into)?|\b(?:look|looking|stare) (?:at|into|in|towards?|straight|away|to|up|down|directly|here|there|somewhere)\b|\b(?:my|the) eyes\b|\beye contact\b|\blook (?:left|right)\b/],
  ['light', /\b(?:light|lighting|lights|dark|bright|sun|sunlight|shadow|shadows|shade|window|lamp|dim|backlit|flash)\b/],
  ['next', /\bwhat (?:now|next|should i do|do i do|should we do|do we do|am i supposed to do|else)\b|\b(?:now|next) what\b|\b(?:are|we|you|am i|is it|is everything) (?:we |you |i |all )*(?:ready|done|set|good to go)\b|\bcan (?:i|we) (?:move|relax|go|stop|breathe|blink|rest|start)\b|\bshould (?:i|we) (?:wait|stay|hold|keep still|stay still|start|be still|freeze|continue)\b|\bhow (?:long|much longer|many more)\b|\bare (?:you|we) (?:taking|going to take|starting|shooting)\b|\bwhen (?:will|are|do) you\b|\bdo (?:i|we) (?:need to|have to) (?:wait|stay|hold|do)\b/],
  ['look', /\bhow (?:am i|are we|do i|do we|does it|does this|is it|is this|is the|is my)\b|\b(?:am i|are we) (?:looking|in|inside|cut|visible|centered|centred|fully|properly|positioned|placed|well|good|okay|ok|fine|alright|getting cut)\b|\bdo (?:i|we) look\b|\b(?:is|are) (?:my|our|the|this|it|everything|that)\b.*\b(?:frame|framing|cut|good|okay|ok|fine|right|visible|center|centre|centered|straight|nice|looking|alright|better|angle|background)\b|\b(?:frame|framing|picture|photo|shot|horizon) (?:is|looks?) (?:good|okay|ok|fine|right|straight|level|centered|centred|nice|alright)\b|\bcan you see\b|\bwhat do you think\b|\b(?:looking|look) (?:good|okay|ok|fine|alright|nice)\b|\b(?:good|okay|nice) (?:frame|angle|position|spot|shot)\b|\bwhat (?:am i doing wrong|should i change|can i improve|is wrong|needs)\b/],
];
// These need the picture itself, which only the cloud model can judge.
const NEEDS_EYES = /\b(outfit|dress|shirt|jacket|clothes|hair|makeup|background|backdrop|glasses|hat|scarf|tie|collar|colou?r|wear|wearing)\b/;

const MOVES = new Set(['far', 'near', 'up', 'down', 'tilt']);
// The model is certain that this was said to somebody else, or has nothing to do with photos.
export function isOtherTalk(text) {
  const m = model?.(text);
  return Boolean(m) && (m.label === 'overheard' || m.label === 'general') && m.p >= VERY_SURE;
}
// Both models must be there before everyday words may go anywhere.
export const knowsFeelings = () => Boolean(mood && model);
export const tender = (text) => staysPrivate(text, [], moodModel?.(text));
// Before words leave the phone: any sign of general knowledge is enough to keep them here.
export function staysHere(text) {
  const m = model?.(text);
  return Boolean(m) && (m.label === 'general' || m.others >= 0.5);
}

// The app has no zoom. Saying nothing would look broken.
const ZOOM = /\bzoom(?:ing)?(?: (?:it|me|us|the camera|a|bit|little|more))* (in|out)\b/;
const CHECK_IF = /^ (?:(?:can|could|will) you )?(?:please )?(?:check|see|tell me|make sure) (?:if|whether|that) /;
const FLAWED = /\b(?:glare|reflections?|sticking|messy|crooked|wrinkled|creased|smudged|untidy|stains?|wash(?:ing|es)? me out)\b/;

// General answers that a real look at the pose, or a fresh idea, beats.
const WEAK = new Set(['general', 'next', 'last', 'needs_picture', 'worry', 'hands', 'stand', 'move']);
const ON_BODY = /\b(?:pos\w*|stiff|tense|awkward|weird|stand\w*|sit\w*|lean\w*|slouch\w*|hunch\w*|legs?|feet|foot|ankles?|knees?|back|posture|stance|statue|natural|relaxed|hands?|arms?|elbows?|shoulders?|head|neck|chin|hips?)\b/;
export function friendTopic(text) {
  const pose = poseQuestion(text);
  if (pose) return { kind: 'pose', ...pose };
  const topic = knownTopic(text);
  const handy = topic?.kind === 'hands' && !/\b(?:legs?|feet|foot|ankles?|knees?)\b/i.test(text);
  const guess = poseGuess(text);
  // "Is my head tilted too much" wants a judgement; "chin up or down" wants the direction.
  const judged = guess?.ask === 'judge' && ON_BODY.test(String(text).toLowerCase()) && (topic?.kind === 'look' || (topic?.kind === 'turn' && !/ or /.test(text)));
  if (topic && !handy && !WEAK.has(topic.kind) && !judged) return topic;
  if (guess && !(handy && guess.ask === 'idea')) return { kind: 'pose', ...guess };
  return topic;
}
function knownTopic(text) {
  const zoom = ZOOM.exec(norm(text));
  if (zoom && norm(text).trim().split(' ').length <= 10) return { kind: zoom[1] === 'in' ? 'zoomin' : 'zoomout' };
  if (SETTING.test(norm(text)) || /\bon (?:your|his|her|their) (?:end|side)\b|\b(?:hurts?|hurting|pain|ache|aching|headache|hungry|sleepy)\b|\b(?:pass|fetch|hand|bring|buy|give) (?:me |us |him |her )?(?:the|that|a|some|my) (?!moment|minute|second)/.test(norm(text))) return null;
  const byRule = ruleTopic(text);
  // Unsure about their looks: reassure first.
  const feels = moodModel(text);
  if (feels?.label === 'worry' && feels.p >= 0.6 && /\b(?:i|i'm|im|my|me|we|our)\b|\bthese\b/.test(norm(text)) && byRule?.kind !== 'general') return { kind: 'worry' };
  const m = model?.(text);
  if (!m) return byRule;
  // "What should I wear for a photo at the beach" is an open question, but one about the photo.
  if (m.label === 'general' && /\b(?:should|shall|can|do) (?:i|we) (?:wear|stand|pose|sit|bring|hold|put on)\b/.test(norm(text)) && /\b(?:photos?|pictures?|pics?|shoot|shot|frame)\b/.test(norm(text))) return null;
  if (byRule) return byRule.kind !== 'general' && isOtherTalk(text) ? null : byRule;
  if (m.label === 'general' && /^ (?:what a|such a|how (?:nice|lovely|pretty|beautiful)) /.test(norm(text))) return null; // a remark, not a question
  if (m.label === 'general' && !byRule && !ASKS.test(norm(text)) && /^ (?:i|i'm|im|i've|my|we|our|they|he|she|a|the) .*\b(?:i|i'm|me|my|we|us|our)\b|^ (?:i|i'm|im|i've|my|we|our) /.test(norm(text)) && !/^ (?:i|we) (?:want|need|would like)\b/.test(norm(text))) return null; // their news, not a request
  // "The kids are still asleep": about somebody or something else.
  if (/^ (?:the|his|her|their) \w+ (?:is|are|was|were) /.test(norm(text)) && !/\b(?:i|me|my|we|us|you|photos?|pictures?|pics?|shot|frame|camera|phone|light|sun|background|angle)\b/.test(norm(text))) return null;
  if (m.label === 'overheard' || m.others >= 0.4 || SOCIAL.has(m.label) || m.p < (m.label === 'needs_picture' ? PICTURE_SURE : m.label === 'general' ? VERY_SURE : SURE)) return null;
  return MOVES.has(m.label) ? { kind: 'move', to: m.label } : { kind: m.label };
}

// null, or { kind, to }. kind: general, or a question about the photo.
function ruleTopic(text) {
  let t = norm(text);
  const n = t.trim().split(' ').length;
  if (!t.trim()) return null;
  if (GENERAL.test(t)) return { kind: 'general' };
  const check = CHECK_IF.test(t);
  t = t.replace(CHECK_IF, ' ').replace(LEAD, ' ');
  if ((check || ASKS.test(t)) && NEEDS_EYES.test(t) && FLAWED.test(t) && /\b(?:my|me)\b/.test(t) && !ELSEWHERE.test(t)) return { kind: 'needs_picture', plain: true };
  if (/\b(?:don'?t|not|never) know (?:how|what) to (?:pose|do|stand)\b/.test(t)) return { kind: 'stand' };
  if (n > 16 || !(check || ASKS.test(t)) || ELSEWHERE.test(t) || NEEDS_EYES.test(t)) return null;
  const rule = (name) => RULES.find(([k]) => k === name)[1].test(t);
  if (rule('worry') && /\b(?:i|my|me|we|our)\b/.test(t)) return { kind: 'worry' };
  for (const k of ['last', 'smile', 'sit', 'stand', 'hands', 'turn']) if (rule(k)) return { kind: k };
  const to = toward(t);
  if (to && MOVER.test(t) && !rule('gaze') && !rule('light')) return { kind: 'move', to };
  for (const k of ['gaze', 'light', 'next', 'look']) if (rule(k)) return { kind: k };
  return null;
}

export const GENERAL_LINES = ["That one's beyond me, I only do photos.", "I'm no help there, photos are my thing.", "I'll leave that to someone else. I'm just here for the photos."];
const MOVE = {
  yes: ['Yes, that would help.', 'Yeah, good idea.'],
  no: ['Actually, the other way.', 'Not that way, the opposite.'],
  far: ["No need, the distance is good.", "You're fine right there, the distance works."],
  height: ['No need, the height is good.', "It's good at this height, keep it there."],
  first: ["That's fine as it is. One other thing.", "That part's fine. Just one other thing."],
};
const GAZE = {
  user: ['Look just above the screen, right into the lens.', 'Right into the lens, not at yourself on the screen.'],
  environment: ['Have them look right into the lens, or just past it for a relaxed feel.', 'Ask them to look at the lens, with soft eyes.'],
};
const TURN = {
  user: ['Turn your face a touch to one side, with the chin slightly down.', 'Give me a small turn, toward the side with more light.'],
  environment: ['Have them turn a touch to one side, with the chin slightly down.', 'A small turn toward the light usually works best.'],
};
const HANDS = ['Keep the hands busy and loose, like in a pocket or on the other arm.', 'Do what feels easy. Lean on something, and let the hands rest.'];
const OWN = {
  zoomin: ["There's no zoom here, so a step closer does the same."],
  zoomout: ["There's no zoom here, but a step back does the same."],
  worry: ["I wouldn't worry about that. A small turn of the face always helps.", "Don't worry about that. Chin slightly down, and relax your shoulders."],
  smile: ['A small, easy smile usually works best.', 'Try both, one with a smile and one without.'],
  sit: ['Sitting feels relaxed, standing feels open. Pick the one that feels like you.'],
  stand: ['Stand with your weight on one leg, and turn your body slightly to one side.', 'Stand tall, shoulders relaxed, with your weight on one leg.'],
};
const LAST = {
  none: ["Not yet, we're still setting up.", "We don't have one yet."],
  sharp: ['Yes, and it came out sharp.', 'That one is good, nice and clear.'],
  soft: ["We have it, but it's a bit blurry. I'd do one more.", 'It came out a little soft, so one more would be good.'],
  saved: ["Yes, it's saved. Have a look.", "It's in your photos."],
};
const NEXT_READY = ["You're all set. Stay like that and say when.", "Everything's ready. Just hold that."];
const LIGHT_OK = ['The light is good right here.', 'The light works well, stay there.'];

export const FRIEND_LINES = [
  ...GENERAL_LINES, ...Object.values(MOVE).flat(), ...Object.values(GAZE).flat(), ...Object.values(TURN).flat(),
  ...HANDS, ...Object.values(OWN).flat(), ...Object.values(LAST).flat(), ...NEXT_READY, ...LIGHT_OK,
];

const WAY = {
  far: (h) => h.direction === 'back' || /further|step back/i.test(h.text),
  near: (h) => h.direction === 'closer' || /closer/i.test(h.text),
  up: (h) => /^(up|raise|setup-higher)$/.test(h.direction),
  down: (h) => /^(down|lower|setup-lower)$/.test(h.direction),
  tilt: (h) => /^(up|down|raise|lower|cw|ccw|setup-higher|setup-lower)$/.test(h.direction),
};
const OTHER = { far: 'near', near: 'far', up: 'down', down: 'up' };

// The sentences to say, in order. s: { face, ready, score, hint, hints, light, shaking, quality,
// motionMode, facing, last: { agoMs, label } | null }. `turn` moves on with every answer.
export function friendLines({ kind, to }, s = {}, turn = 0) {
  const pick = (list) => list[turn % list.length];
  if (kind === 'general') return [pick(GENERAL_LINES)];
  if (kind === 'gaze') return [pick(GAZE[s.facing] ?? GAZE.environment)];
  if (kind === 'turn') return [pick(TURN[s.facing] ?? TURN.environment)];
  if (kind === 'hands') return [pick(HANDS)];
  if (OWN[kind]) return [pick(OWN[kind])];
  if (kind === 'last') {
    if (!s.last) return [pick(LAST.none)];
    return [pick(s.last.label === 'sharp' ? LAST.sharp : s.last.label ? LAST.soft : LAST.saved)];
  }
  const view = () => viewLines(s, turn);
  if (kind === 'next' && s.face && s.ready && !s.shaking && !s.motionMode) return [pick(NEXT_READY)];
  if (kind !== 'move' || !s.face || s.motionMode) return view();
  const hints = s.hints ?? [];
  const same = hints.find(WAY[to]);
  if (same) return [pick(MOVE.yes), same.text];
  const other = OTHER[to] && hints.find(WAY[OTHER[to]]);
  if (other) return [pick(MOVE.no), other.text];
  if (s.shaking) return view();
  return hints.length && s.hint ? [pick(MOVE.first), s.hint] : [pick(to === 'far' || to === 'near' ? MOVE.far : MOVE.height)];
}
