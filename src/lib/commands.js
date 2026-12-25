const MODE_WORDS = [
  ['motion', /\b(motion|motion blur|blur effect|blurry effect|blur mode|panning|pan shot|long exposure)\b/],
  ['selfie', /\b(selfie|selfies|front camera)\b|\b(photo|picture|pic|shot|click|capture)\b.*\b(of me|of myself|myself)\b|^ (of me|myself) $/],
  ['portrait', /\b(portrait|photo of (him|her|them)|picture of (him|her|them)|head ?shot|full body|half body)\b/],
];

// Words the recogniser gets wrong, or writes in more than one way.
const HEARD = [
  [/\b(camra|kamera)\b/g, 'camera'], [/\bfrond\b/g, 'front'], [/\b(front|rear|back)[ -]facing\b/g, '$1'], [/\bselfy\b/g, 'selfie'], [/\bpotrait\b/g, 'portrait'], [/\bfoto\b/g, 'photo'],
  [/\b(black n white|b and w)\b/g, 'black and white'], [/\bgray scale\b/g, 'grayscale'], [/\bauto-/g, 'auto '], [/\b(gridlines|grid lines)\b/g, 'grid'],
  [/\bway too\b/g, 'too'], [/\ba (?:touch|notch|tad)\b/g, 'a bit'], [/\b(?:lose|get rid of|i (?:don't|dont) want) (?=(?:the |a )?grid\b)/g, 'remove '], [/\ba couple(?: of)? (?=(?:more )?(?:photos|pictures|pics|shots)\b)/g, 'two '],
];
// Politeness at either end says nothing about what is asked.
const LEAD = /^ (?:(?:um|uh|hmm|so|hey|just|okay|ok|and|now|please|kindly|yaar|bro|yes|go ahead|(?:can|could|would|will|can't|won't|couldn't) you|why don't you) )+(?=\S)/;
const TAIL = /(?<=\S)(?: (?:please|now|thanks|thank you|for me|again|only|once|quickly|na|yaar|bro|ji|sir|madam|mate|boss))+ $/;

// A command is about the camera, the picture or a setting. One word about anything else
// ("this coffee is too dark", "mute the television") makes the sentence talk, not a command.
const VOCAB = new Set(`a an the to it its it's this that that's these those is are am be i i'm im me my myself we our us you your he she they them their him her
make turn switch flip change swap reverse use go ahead move try give show put set get want wanna need like have can could would will may might do does did don't dont not no never cannot
can't won't couldn't why let let's lets open take click snap shoot capture photograph say apply add remove hide enable disable start stop cancel forget keep leave stay
increase raise boost bump decrease reduce lower bring dim brighten suggest suggesting mute unmute talk listen listening hold wait hang shake shaking tremble display come came comes got getting
bright brighter dark darker light lighter dimmer warm warmer cool cooler cold colder rich vivid vibrant moody moodier noir dramatic natural normal mono monochrome grayscale greyscale
black white blur blurry blurred blurring sharp soft fuzzy focus shaky steady stable still good better best okay ok fine alright right nice quick ready far near close closer centered centred
quiet silence silent shut mind nevermind new next other another different any some all more less much little bit very so too super quite really just only slightly even again now then also instead
camera cameras cam view side sides front back rear main selfie selfies portrait motion panning pan long exposure shot photo photos picture pictures pic pics image
grid lines auto autocapture automatic automatically filter look looks looking colour color colours colors tone effect style mode modes option options menu brightness voice mic off on sleep
assistant smart ai extra hands hand face eyes head headshot half full body frame framing composition angle lighting sun shadow window background pose poses posing idea ideas suggestions commands help
two three four five 2 3 4 5 showing
scene guide guiding guidance smile smiling position placed exposure shift without properly out stand work working think see near hi hello buddy dude guys everyone everybody thing clear visible about time higher talking yourself
and or of in at for with from up down over around round left middle here there what whats what's how hows how's where which when who should isn't
um uh er hmm so hey yes yeah oh well actually sorry mean rather thanks thank please kindly enough once quickly yet one sec second cheese
first yaar na ji bhai bro sir madam mate boss thoda zara karo kar lo le khicho kheecho khinch`.split(/\s+/));

const BRIGHTER = /\b(brighter|brighten|(make (it|this|the (picture|photo))( a bit| a little| much)?|a bit|a little) lighter|more (light|brightness|exposure|bright)|higher (brightness|exposure)|(increase|raise|turn up|up|boost|bump up) (the )?(brightness|exposure)|(brightness|exposure) up|too dark)\b/;
const DARKER = /\b(darker|dim|dimmer|less (light|brightness|exposure|bright)|(decrease|reduce|lower|turn down|down) (the )?(brightness|exposure)|(brightness|exposure) down|too bright)\b/;
// [id, words that can stand alone, words that only count next to a verb or "look"/"filter"]
const LOOK_WORDS = [
  ['mono', 'black and white|mono|monochrome|grayscale|greyscale'],
  ['noir', 'noir|moody|moodier|dramatic'],
  ['warm', 'warm|warmer'],
  ['cool', 'cooler|colder', 'cool|cold'],
  ['rich', 'rich|vivid|vibrant|more colou?r'],
  ['natural', 'natural|normal colou?rs?|no filter|filter off|(?:remove|turn off) (?:the )?filter'],
];
const LOOK_END = '(?= $| (?:look|filter|tone|effect|style|mode|colou?rs?|one|please|now|and|instead|too|again|thanks|for me|no)\\b)';
const LOOK_FILLER = '(?: (?:it|this|that|the|me|us|a|an|to|bit|little|more|much|slightly|some|look|colou?rs?|photo|picture|image|into|of)){0,4}';
const LOOK_VERB = `\\b(?:make|turn|use|apply|switch|change|set|try|give|go|put|want|show|add|how about|what about|let's|lets)${LOOK_FILLER} `;
// A look can stand alone at the start, or right after a correction: "warmer, no, black and white".
const LOOK_ALONE = '(?:^|\\b(?:no|actually|sorry|wait|i mean|rather|instead)) (?:(?:please|ok|okay|and|now|no|actually|sorry|back to|a|an|the|bit|little|more|much|slightly|even) )*';
const LOOKS = LOOK_WORDS.map(([id, alone, needsContext]) => {
  const all = needsContext ? `${alone}|${needsContext}` : alone;
  return [id, new RegExp(`(?:${LOOK_ALONE}(?:${alone})|${LOOK_VERB}(?:${all})|\\b(?:${all})(?= (?:look|filter|tone|effect|style)\\b))${LOOK_END}`)];
});
// The last look named wins: "warmer... no, black and white".
const lookIn = (t) => {
  let best = null;
  for (const [id, re] of LOOKS) {
    const m = re.exec(t);
    if (m && (!best || m.index + m[0].length > best.end)) best = { id, end: m.index + m[0].length };
  }
  return best?.id;
};
const OFF = /\b(off|stop|disable|no|without|hide|remove|close|clear)\b/;
const ON_OFF = /\b(on|off|show|hide|remove|close|clear|disable|enable|stop|start)\b/;
// "grid off, no, keep it on": the last part that says on or off decides.
const switchedOn = (t) => !OFF.test(t.split(/\b(?:no(?! (?:grid|more|filter|auto))|actually|sorry|wait|instead|i mean)\b/).findLast((p) => ON_OFF.test(p)) ?? t);

const CAMERA = /\b(back|rear|main|normal|front|selfie)[ -]?(?:camera|cam|side)\b|\b(?:switch|flip|change|turn|go|move)(?: it| over| back| round| around| the camera)* to (?:the )?(back|rear|front)\b(?= $| please| now| one| view| no\b| for\b| thanks| na\b| once| yaar| quickly)|\bcamera to (?:the )?(back|rear|front)\b|(?:\b(?:use|want|give me)|^(?: (?:please|okay|ok|hey|um|uh|yaar|bro|so|and))*) the (back|rear|front) one\b/g;
const CAMERA_CORRECTION = /\b(?:no|actually|i mean|rather|sorry|wait|make that)(?: (?:the|to|use|go|stay|keep|on|it))* (back|rear|front|selfie)(?: one)?\b(?= $| camera| please| side)/g;
// The last camera named wins: "front camera... no, back".
const cameraIn = (t) => {
  const named = [...t.matchAll(CAMERA)];
  if (!named.length) return null;
  const fixes = [...t.matchAll(CAMERA_CORRECTION)];
  const last = [named.at(-1), fixes.at(-1)].filter(Boolean).sort((a, b) => a.index - b.index).at(-1);
  const word = last[1] ?? last[2] ?? last[3] ?? last[4];
  return word === 'front' || word === 'selfie' ? 'user' : 'environment';
};
const SWITCH = /\b(?:switch|flip|swap)(?: (?:it|over|around|round))*(?= $| please\b| now\b| (?:(?:the|my) )?(?:cameras?|cam|view|sides?)\b)|\b(?:other camera|camera switch|change(?: the| my)? cameras?|turn(?: the| my)? (?:camera|cam)(?: a?round)?(?= $| please\b| now\b)|turn(?: the)? camera a?round|reverse(?: the| my)? cameras?)\b/;
// A wish to photograph something, said to the app: it opens the sentence.
const GOAL_VERB = /^ (?:(?:hey|ok|okay|please|so|and|now|um|uh|yaar|i want to|i want|i wanna|i would like to|i'd like to|i need to|help me to|help me|can you|could you|can we|can i|how (?:do|can|should) i|let's|lets|let us|just|properly) )*(?:(?:take|click|get|have) )?(?:(?:a|an) )?(?:capture|shoot|photograph|(?:photo|picture|pic|shot|click|image) of)\b(.*)$/;
const NOT_A_GOAL = /^ *(it|this|that|now|please|me|this one|that one|one more|(a|the|another) (photo|picture|pic|shot|snap)|photo|picture)?( +(now|please|thanks|for me))* *$/;
const STOP_GOAL = /\b(stop|cancel|forget) (guiding|the guide|guidance|the scene|that)\b|\bnever ?mind\b/;

const SWITCH_BACK = /^ (?:(?:switch|flip|swap)(?: (?:it|the camera))? back|turn the camera back)(?: around)? $/;
const CLOSE_CAMERA = /^ (?:close|exit|stop|quit|leave|turn off|switch off|shut)(?: down)? (?:the )?camera $|^ (?:turn|switch|shut) the camera off $/;
const HUSH_NOW = /^ (?:please )?(?:shush|stop (?:speaking|talking)(?: to me)?|sh+|zip it|enough talking|no more (?:talking|voice)|(?:don't|dont) (?:speak|talk)|stop telling me things|chup(?: karo| raho| ho jao)?)(?: now)* $/;
const SPEAK_AGAIN = /^ (?:you can|you may|start) (?:talk|speak|talking|speaking)(?: again| now)* $/;
const SHOOT = /^ (?:(?:ok|okay|and|now) )*(?:one more|another)(?: one)?(?: (?:photo|picture|pic|shot|snap))? $|\b(?:take|click|snap|shoot|capture) (?:it|this|that|one|another|another one|one more|now)(?: (?:now|please|thanks|yet|again|for me))* $|\b(?:take|click|snap|shoot|capture) (?:(?:a|the|my|our|another|one more) )?(?:(?:nice|good|quick) )?(?:photo|picture|pic|shot|snap)\b|^ (?:(?:ok|okay|and|yes|please|now|go on|come on|go) )*(?:take|click|snap|shoot|capture|now|do it now)(?: (?:now|please))* $|^ (?:(?:say|ok|okay|and|now) )*cheese(?: please)? $|\b(?:photo|pic|picture) (?:khicho|kheecho|khinch|le lo|lo)\b|\bclick karo\b/;
// Said by a friend who is ready: only as the whole sentence.
const FIRE = /^ (?:(?:ok|okay|alright|all right|right|fine|yes|yeah|and|now|dear|ready|back|hmm|well|so|i'm|we're|all|set) )*(?:fire away|click|shoot|(?:can|could|shall|let's|lets) (?:we |you |i )?(?:do|take|get|have|try) (?:one more|another one|another)|ready go|ready set go|go for it|cheese|do take it|(?:ab |haan |chalo )?(?:le lo|khicho|kheecho|click karo))(?: (?:now|please|then|dear|yaar|na))* $/;
const COUNT = { two: 2, three: 3, four: 4, five: 5, 2: 2, 3: 3, 4: 4, 5: 5 };
const SEVERAL = /\b(?:take|click|snap|shoot|capture) (?:me |us )?(two|three|four|five|[2-5]) (?:more |quick |good |nice )*(?:photos|pictures|pics|shots|snaps)\b/;
const ASK = [
  ['blur', /\b(blur|blurry|blurred|not sharp|out of focus|fuzzy|shaky photo|why is it (soft|blurry))\b/],
  ['pose', /\b(pose|posing|poses|stand like|what should (i|we|they) do with|hands|look good|look better)\b/],
  ['smile', /\b(smile|smiling)\b/],
  ['check', /\b(how (does|do) (it|i|we|they|this) look|is (it|this) (good|ok|okay|fine)|ready|how is it|good to go|can i take|should i take)\b/],
  ['light', /\b(light|lighting|sun|bright|dark|shadow|window|where should (i|we|they) stand)\b/],
  ['move', /\b(should (i|we|they) move|do (i|we|they) need to move|move (a bit|closer|back|left|right|up|down)|too (far|close|near)|am i (centered|centred|in the middle)|where should (i|we|they) (stand|be|move)|(am i|are we|is the) (in frame|in the frame|good position|well placed)|fram(e|ing)( [a-z]+){0,2} (ok|okay|good|fine|right|alright))\b/],
  ['help', /\b(help|what (can|do) (i|you) say|commands)\b/],
];
const VIEW_QUESTION = /\b(is|does|do|how)\b.*\b(view|frame|framing|shot|angle|photo|picture|composition|this|it|that)\b.*\b(good|ok|okay|fine|look|looking|alright|right|work|working)\b|\bhows (this|it|that)\b|\bhow (is|s) (this|it|that|the (view|frame|shot|angle))\b|\bwhat do you think\b|\bhow (is|does) (my|the) (angle|frame|framing|shot|view)\b/;
const ABOUT_THEM = /\b(outfit|hair|dress|shirt|clothes|jacket|makeup|face|smile|pose|eyes)\b/;
const QUESTION = /^ ?(what|whats|who|whos|how|why|when|where|which|is|are|can|could|tell|do|does|will|should|explain|calculate)\b/;
// "can you switch to the front camera" asks for it; "is the front camera better" only asks about it.
const REQUEST = /^ (?:(?:hey|ok|okay|please|so|and) )*(?:(?:can|could|would|will|may|can't|won't|couldn't) (?:you|we|i)\b|how about|what about|why don't (?:you|we)|why not|let's|lets)/;
const ASKING = /^ (?:(?:hey|ok|okay|so|and) )*(?:what|whats|which|why|how|when|where|who|whos|is|are|am|was|were|does|did|has|have|should|would|could|can|will|tell|do (?:you|i|we|they|these|those|this|it(?! (?:a |more |little )*(?:brighter|darker|warmer|cooler)))\b)\b/;
const STATEMENT = /\b(?:was|were) (?:too|very|so) (?:dark|bright)\b|\b(?:brighter|darker) (?:days|times)\b|\b(?:camera|cam|side|one|grid|selfie|portrait|motion|mode|capture|filter) (?:is|was|are|were|isn't|wasn't|has|had|does|doesn't|seems|looks|broke|broken|stopped|works|sucks)\b/;
const BLUR_COMPLAINT = /\b(?:is|are|was|came|comes|looks|look|too|so|very|got)(?: (?:out|a bit|a little))? (?:blur|blurry|blurred)\b/;

const ASKING_FOR = '^ (?:(?:please|ok|okay|hey|um|yaar|can you|could you|would you|let me|i want to|i wanna|let\'s|lets|yes|yeah|sure) )*';
const SHOW_PHOTOS = new RegExp(`${ASKING_FOR}(?:show|open|see|view|display|bring up|go to|take me to)(?: (?:me|my|the|all|last|latest|recent|previous|newest|new|first|one))*(?: (?:photos|pictures|pics|gallery|album|photo|picture|pic))(?: (?:i took|please|now|again))* $`);
const HOW_MANY = /^ how many (?:photos|pictures|pics) (?:do|did|have) (?:i|we) (?:have|take|taken|got|taken so far)(?: so far| now)* $/;
const DELETE_PHOTO = new RegExp(`${ASKING_FOR}(?:delete|remove|erase|trash) (?:this|that|it)(?: (?:one|photo|picture|pic))?(?: (?:please|now))* $`);
const OPEN_SETTINGS = new RegExp(`${ASKING_FOR}(?:open|show|see|go to|bring up)(?: (?:me|the|my|camera))* settings(?: (?:please|now))* $`);
const GO_BACK = new RegExp(`${ASKING_FOR}(?:go back|close(?: (?:it|this|that|settings|the (?:photo|viewer|picker|menu|panel|settings|sheet|window)))?|exit|back to the camera|go to the camera)(?: (?:please|now))* $`);

export const NO_POSES = /^ ?(?:please |sorry |no )?(?:i|we) (?:don't|dont|do not) (?:want|need|like) (?:the |any |more |any more |your |these |those )?(?:poses|posing|pose (?:ideas|suggestions|tips))(?: any ?more| now| please| thanks)? ?$/;
const NEGATIVE = /\b(don't|dont|do not|not|never|no need|stop me|isn't|wasn't|can't|cant|cannot|won't|wont|shouldn't|shouldnt|wouldn't|wouldnt|couldn't|couldnt|didn't|didnt|doesn't|doesnt|aren't|haven't|avoid)\b/;
// "can't you make it brighter" and "why don't you switch" ask for it.
const ASKED_NOT = /^\W*(?:(?:hey|ok|okay|so|and|please|yaar)\W+)*(?:(?:can't|cant|won't|couldn't|wouldn't) (?:you|we)|why (?:don't|dont|can't|not)(?: (?:you|we))?)\b/;
// "the face is not clear" says what is wrong; it forbids nothing.
const COMPLAINT = /\bnot (?:(?:very|so) )?(?:clear|visible|sharp|bright enough)\b/g;
const NO_GRID = /\bi (?:don't|dont) want (?=(?:the |a )?grid)/;
const DONT = /^ (?:(?:um|uh|hmm|hey|so|and|okay|ok|please|no|wait|now|oh|yaar) )*(?:don't|dont|do not|never|no need|not)\b/;
export const isNegative = (text) => NEGATIVE.test(String(text ?? '').toLowerCase().replace(/[’]/g, "'").replace(ASKED_NOT, '').replace(NO_GRID, '').replace(/^\W*(?:please )?(?:don't|dont) (?:speak|talk)\b(?=(?: now| please)*\W*$)/, '').replace(COMPLAINT, ''));

export function parseCommand(transcript) {
  let t = ` ${String(transcript ?? '').toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  for (const [re, to] of HEARD) t = t.replace(re, to);
  if (!t.trim()) return null;
  const bare = t.replace(LEAD, ' ').replace(TAIL, ' ');
  const question = QUESTION.test(t);
  // "Oh shoot" and "oh snap" are not about the camera.
  if (/^ (?:\w+ )?oh (?:shoot|snap)\b/.test(t)) return null;
  // Questions about something, and talk about something, never change anything.
  const act = !STATEMENT.test(t) && (REQUEST.test(t) || !ASKING.test(t));
  const short = t.trim().split(' ').length <= 4;
  if (/^ (wait|hold on|one sec|one second|just a sec|hang on|stop|ok stop|okay stop)( please)? $/.test(t)) return { action: 'hush' };
  if (STOP_GOAL.test(t)) return { action: 'stopgoal' };
  if (/^ what does .* do $|^ no (?:motion )?blur\b/.test(bare)) return { action: 'offtopic' };
  if (HUSH_NOW.test(bare)) return { action: 'voice', value: false };
  const offtopic = question ? { action: 'offtopic' } : null;
  if (NO_POSES.test(t)) return { action: 'pose', value: false };
  // "I can't take a photo here" is talk. "Don't take it" stays a command, so that it is heard as a no.
  if (isNegative(t) && !DONT.test(t)) return offtopic && ASK[0][1].test(t) ? { action: 'ask', value: 'blur' } : offtopic;
  if (SHOW_PHOTOS.test(t) || HOW_MANY.test(t)) return { action: 'photos', value: 'open' };
  if (DELETE_PHOTO.test(t)) return { action: 'photos', value: 'delete' };
  if (GO_BACK.test(t)) return { action: 'back' };
  if (OPEN_SETTINGS.test(t)) return { action: 'settings' };
  if (CLOSE_CAMERA.test(bare)) return { action: 'close' };
  if (SWITCH_BACK.test(bare)) return { action: 'switch' };
  if (SPEAK_AGAIN.test(bare) || SPEAK_AGAIN.test(t)) return { action: 'voice', value: true };
  const goal = t.match(GOAL_VERB);
  const wish = goal && !NOT_A_GOAL.test(goal[1]) ? { action: 'goal', value: String(transcript).trim() } : null;
  const mode = () => MODE_WORDS.find(([, re]) => re.test(t))?.[0];
  if (!t.trim().split(' ').every((w) => VOCAB.has(w))) {
    if (!wish) return offtopic;
    return mode() ? { action: 'mode', value: mode() } : wish;
  }
  if (/\bwhat can you do\b/.test(t) || (/\b(options|modes|menu)\b/.test(t) && (short || /\b(show|open|see|what|give)\b/.test(t)))) return { action: 'menu' };
  if (/\b(be quiet|stay quiet|mute|stop talking|silence|shut up|voice off|turn off (the )?voice|turn (the )?voice off)\b|^ (?:(?:please|ok|okay) )*quiet(?: please)? $/.test(t)) return { action: 'voice', value: false };
  if (/^ (?:\w+ )?(?:(?:start|keep) guiding(?: me)?|guide me)(?: again| now| please)* $/.test(t)) return { action: 'voice', value: true };
  if (/\b(talk to me|start talking|voice on|unmute|turn on (the )?voice|turn (the )?voice on)\b/.test(t)) return { action: 'voice', value: true };
  if (/\b(stop listening|go to sleep|mic off)\b/.test(t)) return { action: 'listen', value: false };
  if (/\b(no more|stop|no|without|enough|turn off|switch off|disable)( suggesting)? (the )?(poses|posing|pose ideas|pose suggestions)\b|\bpose ideas off\b/.test(t)) return { action: 'pose', value: false };
  if (/\b(give me|suggest|show me|another|one more|next|new|different|try|any) (a |an |some )?(pose|poses|posing idea|pose idea)s?\b|\bhow (should|do|can) (i|we|they) pose\b|\bpose (me|ideas?|suggestions?)\b|\bwhat pose\b/.test(t)) return { action: 'pose', value: true };
  if (act) {
    if (/\b(assistant|smart mode|ai)\b/.test(t) && /\b(off|on|stop|start|disable|enable)\b/.test(t)) return { action: 'option', name: 'assistant', value: switchedOn(t) };
    if (/\bgrid\b/.test(t)) return { action: 'option', name: 'grid', value: switchedOn(t) };
    if (/\b(auto ?capture|auto ?shoot|automatic(ally)?( capture| shoot)?)\b/.test(t)) return { action: 'option', name: 'autoCapture', value: switchedOn(t) };
    const brighter = t.search(BRIGHTER);
    const darker = t.search(DARKER);
    if (brighter >= 0 || darker >= 0) return { action: 'ev', value: brighter > darker ? 1 : -1 };
    const look = lookIn(bare);
    if (look) return { action: 'look', value: look };
    const camera = cameraIn(t);
    if (camera) return { action: 'camera', value: camera };
  }
  if (question && !REQUEST.test(t) && ASK[0][1].test(t)) return { action: 'ask', value: 'blur' };
  if (act) {
    if ((!question || REQUEST.test(t)) && !BLUR_COMPLAINT.test(t) && /\b(blur|blurry|blurred|blurring)\b/.test(t) && /\b(selfie|selfies|photo|picture|pic|shot|click|take|capture|mode|effect|background)\b/.test(t)) {
      return { action: 'mode', value: 'motion', ...(/\b(selfie|selfies|front|myself)\b/.test(t) ? { facing: 'user' } : {}) };
    }
    if (mode()) return { action: 'mode', value: mode() };
    if (wish) return wish;
    if (SWITCH.test(t) || SWITCH.test(bare)) return { action: 'switch' };
  }
  if (FIRE.test(t)) return { action: 'shoot' };
  const several = act && !question && t.match(SEVERAL);
  if (several) return { action: 'shoot', count: COUNT[several[1]] };
  if (/\b(shaky|shaking|steady|stable|tremble)\b/.test(t)) return { action: 'steady', value: !/\b(off|no|stop)\b/.test(t) };
  if (VIEW_QUESTION.test(t) && !ABOUT_THEM.test(t)) return { action: 'ask', value: 'check' };
  for (const [id, re] of ASK) if (!(id === 'blur' && REQUEST.test(t)) && re.test(t)) return { action: 'ask', value: id };
  if (act && (SHOOT.test(t) || SHOOT.test(bare))) return { action: 'shoot' };
  return offtopic;
}

// Little words prove nothing: "flip the camera" is not an echo of "Look at the camera".
const FILLER = new Set(['a', 'an', 'the', 'to', 'at', 'of', 'it', 'is', 'and', 'please']);
const words = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w));

export function soundsLikeEcho(heard, spoken) {
  const h = words(heard);
  const said = new Set(words(spoken));
  if (!h.length || !said.size) return false;
  return h.filter((w) => said.has(w)).length / h.length >= 0.6;
}
