// Talk about poses: is this one good, and what else could we try? Judged on the phone from the body points the
// person detector finds (MediaPipe, 0..1 image coordinates). It says only what these points can show.
import { loadIntent } from './intent.js';
import { bodyView, P, pt } from './pose-coach.js';

// see: what must be in the picture. for: what somebody may ask about.
const idea = (see, say, ...topics) => ({ see, say, topics });
export const IDEAS = [
  idea('head', 'Tilt your head a little to one side... and relax the jaw.', 'face', 'casual'),
  idea('head', 'Chin slightly down, eyes up to the lens.', 'face', 'formal'),
  idea('head', 'Look just past the phone, like someone called you.', 'face', 'casual'),
  idea('head', 'Look down for a second... then up at me.', 'face', 'casual'),
  idea('head', 'Think of something funny, and let the smile come by itself.', 'face', 'smile', 'funny', 'casual'),
  idea('head', 'Try one with a serious face, just the eyes.', 'face', 'formal'),
  idea('head', 'Turn your face toward the light, and keep the eyes here.', 'face'),
  idea('head', 'Show me a little more of one side of your face.', 'face'),
  idea('head', 'Laugh out loud, even a fake one. It turns real.', 'face', 'smile', 'funny'),
  idea('head', 'Breathe out slowly, and let the mouth go soft.', 'face', 'casual'),
  idea('head', 'Raise the eyebrows a touch, like you just heard good news.', 'face', 'funny'),
  idea('head', 'Close your eyes for a moment, then open them slowly.', 'face'),
  idea('shoulders', 'Look back at me over one shoulder.', 'face', 'casual'),
  idea('shoulders', "Lean in a little, like someone is telling you a story.", 'casual', 'funny'),
  idea('shoulders', 'Rest your cheek lightly on the back of one hand.', 'hands', 'face'),
  idea('shoulders', "Touch your collar, or a button, like you're fixing it.", 'hands', 'formal', 'casual'),
  idea('shoulders', 'Fix your hair with one hand, like nobody is watching.', 'hands', 'hair', 'casual'),
  idea('shoulders', 'Hold both hands loosely together, just under the chin.', 'hands'),
  idea('shoulders', 'Drop one shoulder, and let the head follow.', 'casual'),
  idea('shoulders', 'Bring one hand to the back of your neck.', 'hands', 'casual'),
  idea('hips', 'Put one hand in your pocket, and leave the thumb out.', 'hands', 'stand', 'casual'),
  idea('hips', 'Hold one elbow with the other hand, nice and loose.', 'hands', 'stand'),
  idea('hips', 'Both hands in the pockets, shoulders relaxed.', 'hands', 'stand', 'casual'),
  idea('hips', 'Hold something you like, a cup, a book, your bag.', 'hands', 'prop', 'casual'),
  idea('asked', 'Lean one shoulder on the wall, and cross the arms.', 'wall', 'hands', 'stand'),
  idea('asked', 'Put your jacket over one shoulder.', 'prop', 'casual'),
  idea('hips', 'Hands behind your back, and look to the side.', 'hands', 'stand', 'formal'),
  idea('hips', 'Both hands on the hips, and stand tall.', 'hands', 'stand'),
  idea('asked', 'Walk slowly toward me, and look past the phone.', 'legs', 'stand', 'casual'),
  idea('legs', 'Bend one knee, and put your weight on the other leg.', 'legs', 'stand'),
  idea('asked', 'Lean back on the wall, with one foot up on it.', 'wall', 'legs', 'stand', 'casual'),
  idea('asked', 'Walk away a few steps, then look back.', 'legs', 'casual'),
  idea('legs', 'Feet apart, hands relaxed, like you own the place.', 'legs', 'stand'),
  idea('legs', 'Cross one foot over the other, and lean a little to one side.', 'legs', 'stand', 'casual'),
  idea('asked', 'Sit on the edge of the seat, and lean in with the elbows on the knees.', 'sit', 'formal'),
  idea('asked', 'Sit sideways on the chair, with one arm over the back.', 'sit', 'casual'),
  idea('asked', 'Sit on a step, and let the hands hang between the knees.', 'sit', 'casual'),
  idea('asked', 'Cross one leg over the other, and rest your hands on the knee.', 'sit', 'legs', 'formal'),
  idea('asked', 'Sit on the floor, with one knee up and an arm around it.', 'sit', 'casual'),
  idea('asked', 'Lie on your front, with the chin on both hands.', 'lie'),
  idea('asked', 'Lie on your side, and rest your head on one hand.', 'lie'),
  idea('asked', 'Stand close, and look at each other, not at me.', 'couple'),
  idea('asked', 'Walk together holding hands, and talk while you walk.', 'couple'),
  idea('two', 'One of you looks here, the other one looks at them.', 'couple'),
  idea('two', 'Put your heads together, and relax for a moment.', 'couple'),
  idea('two', 'Come closer together, and turn a little toward the middle.', 'group', 'couple'),
  idea('group', 'Some of you sit or kneel in front, the others stand behind.', 'group'),
  idea('group', 'Everybody look at one person, and let them tell a joke.', 'group', 'funny'),
  idea('group', 'Put your arms around each other, and lean in.', 'group', 'couple'),
  idea('group', 'All walk toward me together, slowly.', 'group'),
  idea('group', 'Mix the heights, so the heads make a wave, not a line.', 'group'),
  idea('asked', 'Get down to their height, and let them play.', 'kids'),
  idea('asked', 'Ask them to show you their favourite toy.', 'kids'),
  idea('asked', 'Hold them close, and look at them, not at the phone.', 'kids'),
  idea('asked', 'Turn your body a little, face toward me, hands together in front.', 'formal'),
  idea('asked', 'Straight back, chin level, and a small smile.', 'formal', 'smile'),
  idea('asked', 'Give me your worst face first, then the real smile.', 'funny', 'smile'),
  idea('asked', 'Point at something outside the picture, and look surprised.', 'funny'),
  idea('asked', 'Pull the glasses down a little, and look over them.', 'glasses', 'funny'),
  idea('asked', 'Take the glasses off, and hold them near your chin.', 'glasses', 'hands'),
  idea('asked', 'Hat on, one hand on the brim.', 'hat'),
  idea('asked', 'Pull the hat down a little, and look out from under it.', 'hat'),
  idea('asked', 'Hold the flowers low, with both hands, and look at me.', 'flowers'),
  idea('asked', 'Turn your shoulders a little, and rest both hands in your lap.', 'wheelchair', 'sit'),
  idea('asked', 'Lean on one armrest, and rest your chin on that hand.', 'wheelchair', 'sit'),
  idea('asked', 'One hand on the wheel, and look back at me.', 'wheelchair'),
  idea('asked', 'Hold the flowers near your face, and look down at them.', 'flowers'),
];

const ABOUT = [
  ['couple', /\b(?:couple|husband|wife|girlfriend|boyfriend|partner|fianc\w*|(?:two|both) of us|(?:me|us) and (?:him|her)|my (?:love|man|wifey|hubby|bae)|the two of)\b/],
  ['group', /\b(?:group|friends|family|everyone|everybody|all of us|(?:three|four|five|six) of us|team|cousins|gang|(?:three|four|five|six|seven|eight|ten) people|(?:our|the) (?:whole )?(?:lot|squad|group))\b/],
  ['kids', /\b(?:kids?|baby|babies|child|children|son|daughter|toddler|little (?:one|ones|boy|girl)|bacch[aei]|newborn)\b/],
  ['wheelchair', /\bwheel ?chair\b/], ['lie', /\b(?:lying|laying|lie|lay|bed)\b/], ['sit', /\b(?:sit|sitting|seated|chair|sofa|couch|bench|stool|stairs?)\b/],
  ['wall', /\b(?:wall|lean|leaning)\b/], ['glasses', /\b(?:glasses|sunglasses|shades|specs|goggles|spectacles)\b/], ['hat', /\b(?:hat|cap)\b/],
  ['flowers', /\b(?:flowers?|bouquet|roses?)\b/], ['prop', /\b(?:holding|bag|cup|coffee|book|jacket|something in my hands?)\b/],
  ['formal', /\b(?:formal|professional\w*|corporate|interview|job|id photo|office|business|linkedin|cv|resume|passport|serious)\b/], ['funny', /\b(?:funny|crazy|silly|fun|goofy|jump|comedy|joke|playful|wacky|masti)\b/],
  ['casual', /\b(?:casual\w*|candid|natural\w*|relaxed|chill|cool|stylish|everyday|laid back|easygoing|not posing)\b/], ['hair', /\bhair\b/], ['hands', /\b(?:hands?|arms?|fingers?)\b/],
  ['legs', /\b(?:legs?|feet|foot|walk|walking|full body|knees?|ankles?)\b/], ['smile', /\b(?:smile|smiling)\b/], ['face', /\b(?:face|head|eyes|chin|close ?up|headshot|expression|jaw|neck)\b/],
  ['stand', /\b(?:stand|standing)\b/],
];

const ONLINE = /\b(?:instagram|insta|facebook|online|upload\w*|share|office|letter|blog|email|sent|man|box|card|code|apply|applied|job|like my|liked|say|said|says|read|comment\w*|wrote|write)\b/; // a real "post"
const POSE = /\b(?:pose|poses|posing|posed)\b/;
const NOT_US = /\b(?:he|she|they|his|her|their) (?:was |is |were |are |has |had )?(?:pos\w+)\b|\byesterday\b|\b(?:post this|to post|new post|queue|traffic|lunch|dinner|breakfast|bleeding|hurts?|hurting|pain|broken|burn\w*|swollen|numb|itch\w*)\b|\bsaid pose\b|\bmy \w+ (?:is|was) posing\b|^ (?:mum|mom|mama|mummy|dad|papa|daddy|bro|bhai|sis) (?!.*\bpose)/;
const JUDGE = /\b(?:is|am|are|was|how|does|do|what about|how about|check|rate|okay|ok|good|right|fine|nice|better|correct|perfect|works?|suits?|theek|thik|sahi|accha|acha|kaisa|kaisi)\b/;
const MORE = /\b(?:different|another|other|more|else|new|next|change|try|trying|suggest\w*|idea|ideas|give|show|tell|teach|surprise|want|need|recommend|some|any|which|what|batao|dikhao|koi|aur|help|fix|have|lets|poses|fresh)\b|\bhow (?:should|do|can|to|shall|could|must)\b|\b(?:should|can|could|shall|do|must) (?:i|we|they) pose\b/;

// The small trained model knows the wordings nobody listed. It runs on the phone and only makes the app talk.
let model = null;
let words = null;
export function setPoseModel(json) {
  model = json && loadIntent(json);
  words = json && new Set(json.words.split(' '));
}
const SURE = 0.45; // lower finds nothing more
const known = (t) => t.split(/[^a-z]+/).every((w) => w.length < 3 || words.has(w));
const BODY = /\b(?:hands?|arms?|legs?|feet|foot|shoulders?|chin|head|neck|back|body|posture|stance|elbows?|knees?|hips?|fingers?|stand|standing|sit|sitting|lean|leaning|pose|poses|posing|stiff|awkward|tense)\b/;
const ME = /\b(?:i|im|me|my|we|us|our|this)\b/;
const THINGS = ['hair', 'glasses', 'hat', 'flowers', 'prop']; // "is my hair okay" is no question about the pose
const FRESH = /^ (?:(?:ok|okay|so|now|and|please|pls|yaar|lets|can (?:you|we|i)|could (?:you|we|i)) )*(?:mix|switch|change|shake) (?:it|things) up\b|\b(?:im|i am) (?:stuck(?: (?:now|here|give me \w+|help(?: me)?))?|bored (?:of|with) this(?: one| pose)?(?: whats next| change it)?) $|\b(?:another|one more|any other|give me an?) (?:option|variety|stance|position|look)\b|^ (?:(?:please|pls|now|ok|okay|and|lets|do|try|give me|gimme|suggest|i want|we want) )+something (?:a bit |more |a little )*(?:cool\w*|stylish|goofy|funny|silly|romantic|cute|professional|elegant|classy|confident|natural|candid|different|new|fresh|bold|relaxed)\b/;
const HOW = /\b(?:how (?:do|should|to|can|shall)|where (?:do|should|to|can)|what (?:do|should|to|can)|which way)\b/;
const CAMERA = /\b(?:camera|phone|light|lights|bright\w*|dark\w*|blur\w*|grid|lens|zoom|photos?|pictures?|pics?|background|dress|shirt|outfit|makeup|filter|closer|further|farther|far|near)\b/;

// { ask: 'judge' | 'idea', about } or null. "Post" is how speech recognition often writes "pose".
export function poseQuestion(text) {
  let t = ` ${String(text ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  if (NOT_US.test(t)) return null;
  if (!ONLINE.test(t)) t = t.replace(/\b(this|that|my|our|the|a|an|another|any|other|some|new|different|next|good|which|what|these|more) (?:post|posts|pause|poise)\b/g, '$1 pose');
  if (NOT_US.test(t) || /^ (?:click|capture|shoot|snap|take)\b/.test(t)) return null;
  if (!/\b(?:another|different|else|other one|give me (?!pos|a pos|some pos|any pos)|how to)\b/.test(t) && /\b(?:no more|stop|without|enough|dont|not|turn off|switch off)\b.*\bpos(?:e|es|ing)\b|\b(?:im|i am|we are|were) (?:just |still |only )?posing\b/.test(t)) return null;
  const about = ABOUT.find(([, re]) => re.test(t))?.[0] ?? null;
  if (THINGS.includes(about) && !POSE.test(t) && JUDGE.test(t)) return null;
  if (POSE.test(t)) {
    if (MORE.test(t) && !/\b(?:is|does|are|do|about|hows|like|check|rate) (?:this|that|my|the|our|it|these|those)\b|\b(?:this|my|our) pose (?:is|looks?|ok|okay|good|fine|right|theek|thik|sahi|kaisa|kaisi)\b/.test(t)) return { ask: 'idea', about };
    if (JUDGE.test(t) || t.trim().split(' ').length <= 3) return { ask: 'judge', about };
    return /\b(?:please|me|us|my|with|for)\b/.test(t) || (about && t.trim().split(' ').length <= 6) ? { ask: 'idea', about } : null;
  }
  if (/^ (?:(?:please|can you|could you|now|so|ok|okay) )*(?:suggest|recommend|give|tell|show) (?:me |us )?(?:something|anything|some ideas?|an idea|ideas|something (?:else|new|different|better))(?: please| now| for me)* $/.test(t)) return { ask: 'idea', about };
  if (/^ (?:so |and |now |ok |okay )*(?:what (?:else|other thing) (?:can|should|could|shall|do) (?:i|we) (?:try|do)|(?:should|shall|can|could) (?:i|we) try (?:something|anything) (?:else|new|different))(?: now| please| as well| too| here| for (?:me|us|this|the (?:photo|picture)))* $/.test(t)) return { ask: 'idea', about };
  if (/^ (?:so |and |ok |okay |hey )*(?:am i|are we) (?:standing|sitting|looking at it) (?:right|good|okay|ok|fine|well|properly|correctly|straight)\b|\b(?:is|are) my (?:body|posture|hands?|arms?|shoulders?|legs?|position) (?:is |are )?(?:okay|ok|good|right|fine|straight|correct)\b/.test(t)) return { ask: 'judge', about };
  return null;
}

// The same for wordings no rule knows. Only a guess: it comes after everything the app knows for certain.
export function poseGuess(text) {
  const t = ` ${String(text ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  if (NOT_US.test(t) || ONLINE.test(t) || /^ (?:please )?(?:dont|do not|stop|never|not)\b|\b(?:dont|do not) (?:want|need|like) (?!this|that|it)/.test(t)) return null;
  if (t.trim().split(' ').length <= 9 && FRESH.test(t)) return { ask: 'idea', about: ABOUT.find(([, re]) => re.test(t))?.[0] ?? null };
  const about = ABOUT.find(([, re]) => re.test(t))?.[0] ?? null;
  // How to hold the legs, lean on a wall, stand for an office photo. Hands and face have their own answers.
  if (about && !['hands', 'face', 'sit', 'stand'].includes(about) && HOW.test(t) && BODY.test(t) && (about === 'formal' || !CAMERA.test(t))) return { ask: 'idea', about };
  const m = model?.(t.trim());
  if (!m || m.label === 'none' || (m.label === 'judge' && THINGS.includes(about))) return null;
  const mine = BODY.test(t) && ME.test(t);
  return m.p >= (CAMERA.test(t) ? 0.9 : SURE) && (mine || known(t)) ? { ask: m.label, about } : null;
}

export const POSE_TALK = {
  good: ['Yes, that pose works.', "That's a good one, stay like that.", 'I like it, the pose is good.', 'Yeah, good pose. Keep it easy.'],
  almost: ['Not quite yet.'],
  unseen: ["I can't see that from here. Step back a little, and I'll tell you."],
  stiff: ['The arms look a little stiff. Let one hand do something.', "Not bad, but the arms just hang there. Give the hands a job."],
  square: ['Good. Turn your shoulders a little, and it gets even better.', "It's fine. A small turn of the body would help."],
  uneven: ['One shoulder is higher than the other. Level them out.'],
  tense: ['The shoulders are a little high. Let them drop, and breathe out.'],
  chin: ['The chin is a bit high. Bring it down slightly.'],
  face: ['From here I mostly see your face, so try this.', "I can't see much of the body from here, so let's work with the face."],
  headGood: ['Yes, the head is good like that. Stay there.', 'That works. Keep the head just like this.'],
  headSmile: ['Yes, that works, and the smile helps. Hold it.', 'Good, hold that expression.'],
  headStraight: ['Good, but very straight on. Turn your head just a touch.', 'It works. A small tilt of the head makes it softer.'],
  headFar: ['The head is turned quite far. Bring it back a little.'],
  headTilted: ['The head leans a lot to one side. Straighten it a little.'],
  yes: ["Yes, let's try something new.", 'Sure, try this.', 'Good idea. How about this.', "Yeah, here's an idea.", 'Of course. Try this one.'],
  busyIdea: ["Hold on, I'm taking this one. After that, try this.", "One second, I'm just getting this one. Then try this."],
  busy: ["Hold on, I'm taking this one.", "One second, I'm just getting this one."],
};
export const POSE_TALK_LINES = [...IDEAS.map((i) => i.say), ...Object.values(POSE_TALK).flat()];

const level = (lm, people) => {
  const v = bodyView(lm);
  const [hip, knee, shoulder] = [P.lHip, P.lKnee, P.lSh].map((i) => pt(lm, i));
  const stands = v.legs && hip && knee && shoulder && knee.y - hip.y > (hip.y - shoulder.y) * 0.5;
  return { head: true, face: true, shoulders: v.shoulders, hips: v.shoulders && v.hips && (!v.legs || stands), legs: stands, two: people > 1, group: people > 2 };
};
// Ideas that fit the question, else what is in the picture. Not one that was used lately.
export function pickIdea(lm, { about = null, people = 1, used = new Set(), random = Math.random } = {}) {
  const see = level(lm, people);
  let fits = about ? IDEAS.filter((i) => i.topics.includes(about)) : [];
  if (!fits.length) fits = IDEAS.filter((i) => see[i.see] && (people < 2 || ['two', 'group'].includes(i.see)));
  let fresh = fits.filter((i) => !used.has(i.say));
  if (!fresh.length) {
    const last = [...used].at(-1);
    fits.forEach((i) => used.delete(i.say));
    fresh = fits.length > 1 ? fits.filter((i) => i.say !== last) : fits;
  }
  const one = fresh[Math.floor(random() * fresh.length)];
  used.add(one.say);
  return one.say;
}

// What the body points say about this pose: a key of POSE_TALK.
export function judgePose(lm) {
  const v = bodyView(lm);
  const [ls, rs, le, re, nose] = [P.lSh, P.rSh, P.lEar, P.rEar, P.nose].map((i) => pt(lm, i));
  if (!v.shoulders) return 'face';
  const w = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  const mid = (ls.y + rs.y) / 2;
  if (le && re && nose && w) {
    const ears = (le.y + re.y) / 2;
    if (mid - ears < w * 0.28) return 'tense';
    if (ears - nose.y > w * 0.09) return 'chin';
  }
  if (Math.abs(ls.y - rs.y) > w * 0.24) return 'uneven';
  if (v.hips) {
    const [lh, rh] = [P.lHip, P.rHip].map((i) => pt(lm, i));
    const torso = Math.abs((lh.y + rh.y) / 2 - mid);
    const hangs = [[P.lSh, P.lEl, P.lWr], [P.rSh, P.rEl, P.rWr]].every((ids) => {
      const [s, e, h] = ids.map((i) => pt(lm, i));
      return s && e && h && h.y > s.y + torso * 0.75 && Math.abs(h.x - s.x) < torso * 0.22 && Math.abs(e.x - (s.x + h.x) / 2) < torso * 0.08;
    });
    if (hangs) return 'stiff';
    if (torso && w > torso * 0.8) return 'square';
  }
  return 'good';
}

// With only the face in the picture: what the head does. yaw 1 is a three-quarter view, roll is in degrees of a square picture, tall its height by width.
export function judgeHead({ yaw, roll, smile, tall = 1 } = {}) {
  if (!Number.isFinite(yaw)) return null;
  if (Math.abs(yaw) > 1.4) return 'headFar';
  const tilt = (Math.atan(Math.tan((roll * Math.PI) / 180) * tall) * 180) / Math.PI;
  if (Math.abs(tilt) > 22) return 'headTilted';
  if (smile > 0.35) return 'headSmile';
  return Math.abs(yaw) < 0.12 && Math.abs(tilt) < 4 ? 'headStraight' : 'headGood';
}

// The sentences to say. s: { lm, head, people, busy, hint, active }, all from what the camera sees now.
export function poseLines({ ask, about }, s, { turn = 0, used, random } = {}) {
  const say = (k) => POSE_TALK[k][turn % POSE_TALK[k].length];
  const next = () => pickIdea(s.lm, { about, people: s.people, used, random });
  if (ask === 'idea') return [say(s.busy ? 'busyIdea' : 'yes'), next()];
  const start = s.busy ? [say('busy')] : [];
  if (s.active && !s.active.done) return [...start, say('almost'), s.active.retry];
  const see = level(s.lm, s.people);
  const hands = [P.lWr, P.rWr].some((i) => pt(s.lm, i));
  if ((about === 'legs' && !bodyView(s.lm).legs) || (about === 'hands' && !hands) || (['sit', 'stand'].includes(about) && !see.shoulders)) return [...start, say('unseen')];
  const verdict = s.active?.done ? 'good' : judgePose(s.lm);
  const head = verdict === 'face' && judgeHead(s.head);
  if (head) return [...start, say(head), ...(head !== 'headStraight' && s.hint ? [s.hint] : [])];
  if (verdict === 'face' || verdict === 'stiff') return [...start, say(verdict), next()];
  return [...start, say(verdict), ...(verdict === 'good' && s.hint ? [s.hint] : [])];
}
