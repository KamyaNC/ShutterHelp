import { poseQuestion } from './pose-talk.js';
import { NO_POSES, isNegative } from './commands.js';
import { chatTopic, forOthers, painful } from './chat.js';
import { friendTopic, isOtherTalk, knowsFeelings, moodModel, staysHere, talkModel, tender } from './friend.js';

export const LOCAL_ACTIONS = new Set(['pose', 'hush', 'camera', 'switch', 'shoot', 'mode', 'voice', 'listen', 'steady', 'menu', 'stopgoal', 'goal', 'ev', 'look', 'option', 'photos', 'back', 'settings', 'close']);
// Answered on the phone from the live framing, light and blur models: instant, no network.
export const LOCAL_ASKS = new Set(['check', 'move', 'blur', 'light', 'smile', 'help']);
export const MAX_LOCAL_WORDS = 8;
export const smallTalk = (text, c) => chatTopic(text, { ...c, model: talkModel, feel: moodModel });

// Nothing leaves the phone unless the app is meant: a question or request about the picture.
const PICTURE = /\b(photos?|pictures?|pics?|shot|selfie|camera|frame|framing|framed|composition|in focus|out of focus|horizon|posture|distracting|pose|poses|posing|background|backdrop|how (?:do|does) (?:i|we|it|this|that|he|she|they) look|(?:do|does) (?:i|we|he|she|they) look|make (?:this|it|me|us) look|what (?:do|can) you see(?= $))\b/;
// "My jacket" or "the window" alone is ordinary talk. It is about the picture when it is judged.
const THING = /\b(angle|light|lighting|shadow|outfit|dress|clothes|shirt|jacket|hair|makeup|smile|sunset|sky|scene|view|filter|window|stand)\b/;
const JUDGED = /\b(look|looks|suit|suits|good|better|best|nice|okay|ok|fine|right|match|matches|work|works|flattering|harsh|thoughts|think of|too (?:dark|bright|much|harsh|strong|messy)|should (?:i|we) (?:stand|wear|face|turn|sit))\b/;
const topic = (t) => PICTURE.test(t) || (THING.test(t) && JUDGED.test(t));
const ASKS = /^ (?:(?:um|uh|hmm|hey|so|and|ok|okay|yaar|bro) )*(?:what|whats|what's|how|hows|where|which|why|is|are|am|does|do|should|can|could|would|will|tell|suggest|help|give|show|check|look|rate|see|i want|i need|please|any|make|switch|change|try|let's|lets|thoughts)\b/;
const ELSEWHERE = /\b((?:old|last|first|baby|wedding|private) (?:photos?|pictures?|pics?) (?:of|with|from)|show you|did|was|were|wash|washing|laundry|iron|ironing|dinner|lunch|office|meeting|tonight|yesterday|tomorrow|last (?:week|night|month|year)|(?:your|his|their) (?:photos|pictures|pics|phone|camera|end|side|place|house|home)|(?:to|at|for) (?:work|school|college)|charg\w+|charge|battery|(?:hang|send|print|post|email|buy|sell|delete|find) \w+)\b/;
const meant = (t) => topic(t) && ASKS.test(t) && !ELSEWHERE.test(t);
// The trained model alone may never send a picture: the words must name something to look at.
const WORN = /\b(?:outfit|dress|clothes|shirt|t shirt|jacket|suit|tie|saree|sari|kurta|lehenga|dupatta|scarf|hat|cap|hair|fringe|makeup|lipstick|beard|glasses|specs|sunglasses|earrings?|necklace|jewell?ery|bindi|collar|colou?rs?|background|backdrop|behind (?:me|us)|clutter|messy)\b/;
const PLAN = /\bwhat should (?:i|we) (?:wear|bring|put on)\b.*\b(?:photos?|pictures?|pics?|shoot)\b/;
const looksAtMe = (t, plain) => (WORN.test(t) || PICTURE.test(t)) && !ELSEWHERE.test(t) && (plain || !staysHere(t)); // plain: "is my tie crooked"
// A picture is only worth sending when the question is about what the camera sees now.
const HERE = /\b(this|that|these|my|the (?:frame|framing|composition|background|angle|light|lighting|sky|sunset|scene|view|shot|photo|picture)|here|now|look|looks|looking|see|seeing|am i|are we)\b/;
// An answer to a question is short and names someone or something: "my little sister", "a birthday
// party". "I will call you back" and "the bus is late" were said to somebody else.
const ANSWER_WORDS = 5;
const ANSWER = /^ (?:(?:um|uh|hmm|so|well|maybe|probably|okay|ok) )*(?:yes|yeah|yep|no|nope|sure|just|only|some|a|an|the|my|our|me|us|him|her|them|this|these|i want|i'd like|i would like|we want|let's|outside|inside|outdoors|indoors|flowers|food|people|friends|family|birthday|wedding|party|sunset|nature|myself|everyone)\b/;
const CLAUSE = /\b(is|are|am|was|were|will|won't|has|have|had|did|does|do|don't|can|can't|said|told|says|call|called|coming|going|gone|left|leaves|need|needs|you|he|she|they|it's|that's|dead|died|late|later|hurts|way|god|thanks|please|minutes?|seconds?|too|there|down|not|turn|kidding|problem|forever|know|think|guess|mean|heard|see|love|hate|hope|told|gave|wants?(?= (?:to|a new))|because|if|when|where|why|got|went|lost|won|broke|sent|came|fell|took|made|ran|paid|\w{3,}ed)\b/;
const answers = (t) => ANSWER.test(t) && !CLAUSE.test(t);
// The app's own "what would you like to capture?" comes at every start, so its answer never leaves
// the phone: a person, "me", or something this camera is not made for.
const PERSON = /\b(sister|brother|mom|mum|mother|dad|father|parents|grand\w+|son|daughter|wife|husband|cousin|aunt|uncle|friends?|family|kids?|child|children|baby|girl|boy|girlfriend|boyfriend|man|woman|couple|bride|groom|people|person|group|everyone|someone|him|her|them|us|birthday|wedding|party|graduation|portrait|partner|team|colleagues?|classmates?|class|students?|teacher|boss|model)\b/;
const NOT_PERSON = /\b(sunset|sunrise|sky|dog|cat|pet|bird|food|cake|flowers?|trees?|garden|car|building|mountain|beach|landscape|nature|moon|products?|shoes?|bag|watch)\b/;
const ONLY_ME = /^ (?:(?:just|only) )?(?:me|myself) $/;
// Without "Open conversation" an answer leaves the phone only when every word is a photo subject or a plain little word.
const PLAIN = new Set('yes yeah yep no nope sure okay ok just only me myself my our a an the some this these that and with at in on of for outside inside outdoors indoors little big old new please um uh so well maybe probably whole group table all together both two three four five couple from by near next to under over there here front'.split(' '));
const subjectOnly = (t) => t.replace(/^ (?:i|we) (?:want|would like|'d like) /, ' ').trim().split(' ').every((w) => PLAIN.has(w) || [PERSON, NOT_PERSON, PICTURE, WORN, THING].some((re) => re.test(w)));
// "My friend Rahul" is an answer, "my friend drinks" is not. Few names end in s.
const WITH_NAME = / (friend|friends|colleague|classmate|teacher) (?!(?!(?:james|thomas|chris|lucas|nicholas|vikas|tejas|srinivas) )[a-z]*s |(?:quit|drank|ate|knew|cried|lied|died|again|alone|today|tomorrow) )[a-z]+ $/;
const answerKind = (t) => (ONLY_ME.test(t) ? 'me' : !answers(t) || !(subjectOnly(t) || subjectOnly(t.replace(WITH_NAME, ' $1 '))) ? null : PERSON.test(t) ? 'person' : NOT_PERSON.test(t) ? 'notperson' : null);
const FRIEND_ASKS = new Set(['check', 'move', 'light', 'pose']);
const LOOK_ASKS = new Set(['check', 'move', 'light', 'pose']);

const OTHER_ASSISTANT = /\b(?:siri|alexa|(?:hey|ok|okay|hi) google|bixby|cortana)\b/;
// The room, not the picture.
const HOUSE = /\b(?:(?:turn|switch|put) (?:on|off) (?:the|that|this) (?:lights?|lamp|fan)|(?:turn|switch|put) (?:the|that|this) (?:lights?|lamp|fan) (?:on|off)|(?:open|close|shut|lock) (?:the|that|this) (?:window|door|gate|curtains?|fridge|tap)|window (?:open|closed|shut))\b/;

// Politeness does not make a command a long request.
const POLITE = /\b(um|uh|hmm|hey|so|just|okay|ok|now|please|kindly|yaar|thanks|thank you|for me|can you|could you|would you|will you|can't you|why don't you|go ahead(?: and)?)\b/gi;
export const wordCount = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean).length;
const norm = (t) => ` ${String(t ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

// chat: the assistant is switched on, also when its server cannot be reached. talking, asked: see chat.js.
// Everyday words may only leave the phone as a light question about nobody here. A list of private words
// always misses some; what people tell about themselves is hardly ever such a question.
const LIGHT_QUESTION = /^ (?:(?:so|well|hey|and|okay|ok|by the way) )*(?:(?:do|did|are|were|can|could|will|would|have) you|(?:is|are|was|does|do|can|could|will|would|should) (?:it|there|people|the|a|an|this|that)|what|what's|whats|who|who's|whos|where|when|why|how|which|sing|tell me an?)\b/;
const SOMEBODY = /\b(?:i|i'm|im|i've|ive|i'll|i'd|me|my|mine|myself|we|we're|we've|our|ours|us|he|he's|she|she's|him|his|her|hers|they|they're|them|their|someone|somebody|anyone|anybody|nobody|everyone|husband|wife|mom|mum|dad|mother|father|son|daughter|brother|sister|baby|boss)\b/;
const lightQuestion = (text) => LIGHT_QUESTION.test(norm(text)) && !SOMEBODY.test(norm(text)) && !tender(text);

export function routeSpeech(text, cmd, { aiOn = false, chat = aiOn, followUp = false, talking = false, asked = false, openTalk = false } = {}) {
  const n = wordCount(text);
  if (!n) return 'ignore';
  if (HOUSE.test(norm(text)) || OTHER_ASSISTANT.test(norm(text))) return 'ignore';
  if (cmd?.action === 'hush' || cmd?.guess) return 'local';
  // Poses never go to the AI. Another command in the sentence ("brighter for this pose") comes first.
  if (cmd?.action === 'pose') return isNegative(text) && !NO_POSES.test(norm(text)) ? 'ignore' : 'local';
  if ((!cmd || ['ask', 'offtopic', 'goal'].includes(cmd.action)) && poseQuestion(text)) return 'friend';
  if (cmd?.action === 'ask' && cmd.value === 'pose' && isNegative(text)) return 'ignore';
  // A question about something else is talk like any other.
  const real = cmd?.action === 'offtopic' ? null : cmd;
  // "Take it, I have been crying all night": the phone obeys, the rest of the sentence stays here.
  if (real && real.action !== 'ask' && tender(text)) return isNegative(text) ? 'ignore' : 'local';
  // "don't switch the camera" must not switch it: let the model read the whole sentence.
  if (real && !['ask', 'stopgoal'].includes(real.action) && isNegative(text)) return aiOn ? 'ai' : 'ignore';
  // Everyday questions a friend behind the camera would answer. A reply to the app's own question
  // and "thanks" come first.
  const answer = norm(text).replace(/ please $/, ' ');
  const reply = n <= ANSWER_WORDS && ((followUp === 'app' && answerKind(answer)) || (followUp === true && answers(norm(text)) && subjectOnly(norm(text))));
  const small = chat && !reply && !real ? smallTalk(text, { talking, asked }) : null;
  // "Open conversation" (off unless the user wants it): in the middle of a talk the AI may answer what
  // the phone has no real answer for. Words only.
  const open = openTalk && knowsFeelings() && aiOn && talking && !real && n <= 16 && !forOthers(text);
  const vague = small?.kinds[0] === 'okay'; // heard, but not understood: any real answer is better
  if (small && !vague) return 'smalltalk';
  if (!real && painful(text)) return vague ? 'smalltalk' : 'ignore';
  if (!reply && (!real || (real.action === 'ask' && FRIEND_ASKS.has(real.value)))) {
    const { kind, plain } = friendTopic(text) ?? {};
    if (kind === 'general') return 'general';
    if (kind && kind !== 'needs_picture') return 'friend';
    if (kind && aiOn && looksAtMe(norm(text), plain)) return 'ai';
  }
  if (!aiOn || real?.action === 'goal') return real || (cmd && !isNegative(text) && meant(norm(text))) ? 'local' : 'ignore';
  if (real && LOCAL_ACTIONS.has(real.action) && wordCount(String(text).replace(POLITE, ' ')) <= MAX_LOCAL_WORDS) return 'local';
  if (real?.action === 'ask' && LOCAL_ASKS.has(real.value)) return 'local';
  if (real) return real.action === 'ask' && staysHere(text) ? 'ignore' : 'ai';
  if (followUp === 'app' && n <= ANSWER_WORDS && answerKind(answer)) return answerKind(answer);
  if (followUp === true && !tender(text) && n <= ANSWER_WORDS && answers(norm(text)) && subjectOnly(norm(text)) && (PERSON.test(norm(text)) || NOT_PERSON.test(norm(text)) || !staysHere(text))) return 'ai';
  return meant(norm(text)) && (!staysHere(text) || PLAN.test(norm(text))) ? 'ai' : open && lightQuestion(text) && !isOtherTalk(text) ? 'ai' : vague ? 'smalltalk' : 'ignore';
}

export function wantsLook(text, cmd) {
  if (cmd?.action === 'goal') return false;
  if (cmd?.action === 'ask' && LOOK_ASKS.has(cmd.value)) return true;
  const t = norm(text);
  const { kind, plain } = friendTopic(text) ?? {};
  return (meant(t) && HERE.test(t)) || (kind === 'needs_picture' && looksAtMe(t, plain));
}

export function lineForActions(actions, { goal = false, modeLine = () => null } = {}) {
  for (const a of actions ?? []) {
    if (a.name === 'switch_camera') return a.args.to === 'back' ? (goal ? 'BACK_DONE' : 'BACK_ASK') : modeLine('selfie');
    if (a.name === 'set_mode') return modeLine(a.args.mode);
    if (a.name === 'take_photo') return 'TAKEN';
    if (a.name === 'stop_scene_goal') return 'SCENE_STOP';
    if (a.name === 'stop_listening') return 'LISTEN_OFF';
  }
  return actions?.length ? 'DONE' : null;
}
