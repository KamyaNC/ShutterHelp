// Small talk, the way a person does it: it returns your greeting, knows the time of day, follows
// what was just said, and adds one thing that fits the moment. Every reply is put together from
// short recorded sentences, and none of them is used twice in a row, also not at the next visit.
// All on the phone, nothing is sent.
import { pick } from './fresh.js';

export const dayPart = (h) => (h < 4 || h >= 22 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');

const HELLO = {
  plain: ['Hey.', 'Hi there.', 'Hello.', 'Hey, good to hear you.'],
  morning: ['Good morning.', 'Morning.', 'Good morning to you.'],
  afternoon: ['Good afternoon.', 'Good afternoon to you.'],
  evening: ['Good evening.', 'Evening.', 'Good evening to you.'],
  night: ["Hey, you're up late.", 'Hello, night owl.'],
  namaste: ['Namaste.'],
  // Said at another time of day than it is.
  itsmorning: ["Ha, it's still morning, but hello."],
  itsafternoon: ["Ha, it's already the afternoon, but hello."],
  itsevening: ["Ha, it's already the evening, but hello."],
  itsnight: ["Ha, it's pretty late already, but hello."],
};
const FESTIVAL = [
  [/\bchristmas\b|\bxmas\b/, 'Merry Christmas.'],
  [/\b(?:diwali|deepavali)\b/, 'Happy Diwali.'],
  [/\beid\b/, 'Eid Mubarak.'],
  [/\bnew year\b/, 'Happy New Year.'],
  [/\bholi\b/, 'Happy Holi.'],
  [/./, 'Same to you.'],
];
const SAY = {
  meet: ['Nice to meet you too.', 'Good to meet you.'],
  again: ["It's been a while, good to have you back.", 'Good to have you back.'],
  back: ['Back again, nice.', 'Welcome back.'],
  imgood: ["I'm good, thanks.", 'Doing well, thanks for asking.', 'Pretty good today.', "I'm great, thanks."],
  andyou: ['How about you?', 'How are you doing?', "How's your day going?"],
  good: ['Good to hear.', 'Glad to hear it.', 'Nice.'],
  meh: ['Ah, one of those days.', "That's okay, we'll take it easy."],
  welcome: ['Anytime.', 'Happy to help.', "You're welcome.", 'My pleasure.'],
  sorry: ['No worries at all.', "That's okay, take your time.", 'All good.'],
  bye: ['See you soon.', 'Take care.', 'Bye for now.'],
  goodnight: ['Good night.', 'Good night, sleep well.'],
  goodday: ['You too.', 'Same to you.'],
  saved: ['Your photos are saved here.', "Your photos are here when you want them."],
  nervous: ["That's completely normal.", 'Lots of people feel that way.', "No pressure, we've got time."],
  relax: ['Take a slow breath and let your shoulders drop.', 'Think of something that makes you laugh.', "We can do as many as you like, nobody's counting."],
  tired: ["Fair enough, we'll keep it short.", "Okay, let's be quick."],
  happy: ["Ha, I'm glad.", 'Good, I like that.'],
  keep: ['Let it show in the photo.', 'Good time for a photo, then.'],
  birthday: ['Happy birthday!', 'Oh, happy birthday to you!'],
  congrats: ['Congratulations!', "Oh, that's great, congratulations!"],
  anniversary: ['Happy anniversary!'],
  wedding: ['A wedding, how nice.', 'Ooh, a wedding.'],
  special: ['Oh nice, that sounds special.', 'That sounds like a good day.'],
  remember: ["Let's get a good one.", "Let's take one for today."],
  meetthem: ['Nice to meet them.', 'Good to have them here.', 'Oh nice, the more the merrier.'],
  bringin: ['Bring them into the frame.', "Let's get them in the picture."],
  squeeze: ['Squeeze in close together.', 'Get in close, both of you.'],
  praise: ['Thank you.', "Thanks, that's nice to hear."],
  who: ["I'm a camera app. I help you take good photos of people.", "I'm the camera. I look at the frame and the light, and tell you what to fix."],
  there: ["I'm right here.", "Yep, I'm with you."],
  wait: ['Sure, take your time.', 'No rush.', "Okay, I'll wait."],
  easy: ['See, that was easy.', 'Told you it would be fine.'],
  family: ["Oh, that's sweet.", 'How nice.'],
  together: ['Yes, get in there together.', 'Good idea, both of you in the frame.'],
  flash: ["There's no flash here, so find a bit more light.", "I can't do a flash, but a window or a lamp helps a lot."],
  full: ['For head to toe, step back until I can see the shoes.', 'Step back until your feet are in the picture too.'],
  hard: ["That sounds hard. We'll take it slow.", "That's a lot. No rush at all."],
  relief: ["That's such a relief.", "Oh, that's a relief to hear."],
  miss: ["They'll love getting a photo of you.", "Send them this one, they'll love it."],
  birthdaythem: ['Oh nice, happy birthday to them.'],
  sad: ["Oh no, I'm sorry to hear that.", "I'm so sorry. Take all the time you need."],
  okay: ['Okay, got you.', 'Alright.', "Mm, okay."],
  // What fits the moment.
  whofor: ["So, who's in the picture today?", 'Who are we photographing today?', "Who's this one for?"],
  comein: ['Come into the frame whenever you like.', "Whenever you're ready, step into the frame."],
  spot: ["And you're already in a good spot.", 'And the frame looks good already.'],
  adjust: ["Let's get the frame right.", "Let's find a good spot for it."],
  more: ["Say when you'd like another one.", "I'm ready for the next one."],
};
export const CHAT_LINES = [...new Set([...Object.values(HELLO).flat(), ...FESTIVAL.map(([, l]) => l), ...Object.values(SAY).flat()])];

const norm = (t) => ` ${String(t ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\byoure\b/g, "you're").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const FEST = '(?:merry (?:christmas|xmas)|(?:a )?(?:very )?happy (?:diwali|deepavali|holi|eid|new year|easter|thanksgiving|navratri|onam|pongal|ganesh chaturthi|raksha bandhan|independence day|republic day|holidays)|eid mubarak|season\'?s greetings)';
// Whole phrases. A sentence made of these and of filler words alone is certain.
const PHRASES = [
  ['goodday', /\b(?:have|enjoy) (?:a |your )?(?:good|great|nice|lovely|wonderful) (?:day|one|evening|weekend|night)\b/],
  ['bye', /\b(?:good ?night|goodbye|good bye|bye(?: bye)?|see (?:you|ya)(?: later| soon| tomorrow| around)?|(?:talk|catch) (?:to )?you later|take care|(?:night(?: night)? |then )?(?<!did you )sleep well|that's (?:all|it|enough|me|me done) for (?:today|now|tonight)|that's me done|i'm (?:done|finished) for (?:today|now)|shubh ratri)\b/],
  ['festival', new RegExp(`\\b${FEST}\\b`)],
  ['morning', /\b(?:good )?morning\b|\bshubh prabhat\b/],
  ['afternoon', /\bgood after ?noon\b/],
  ['evening', /\bgood evening\b/],
  ['namaste', /\b(?:namaste|namaskar)\b/],
  ['meet', /\b(?:nice|good|great|pleased|lovely) to meet you\b/],
  ['again', /\blong time(?: no see)?\b|\bit's been (?:a while|ages|so long)\b|\bi'm back(?: again)?\b|\b(?:nice|good) to (?:see|hear) you(?: again)?\b/],
  ['how', /\bhow (?:are|r) (?:you|u|things)(?: doing| feeling| going)?\b|\bhow(?:'s|s| is) (?:it|everything|life|your day)(?: going| been)?\b|\bhow (?:have you been|do you do|was your day|you doing)\b|\bwhat's up\b|\bwhats up\b|\bsup\b|\bare you (?:okay|ok|good|fine|doing (?:well|good|okay))\b|\bkaise ho\b|\bkya haal(?: hai)?\b/],
  ['back', /\b(?:how|what) about you(?:rself)?\b|\band you(?:rself)?\b/],
  ['hello', /\b(?:hi+|hello|hey+|hiya|howdy|yo)\b/],
  ['thanks', /\b(?:thanks|thank you|thank u|cheers|shukriya|dhanyavaad)\b(?: so much| very much| a lot| again| for (?:that|the help|helping(?: me)?|everything|the photos?))*/],
  ['sorry', /\b(?:(?:i'm |am )?(?:so |very |really )?sorry|my bad|apologies|oops)\b(?: about that| for that| i'm late| for being late)?/],
];
const FILLER = /\b(?:there|again|buddy|bud|friend|my|dear|man|mate|dude|bro|bhai|yaar|ji|everyone|everybody|all|guys|camera|app|well|oh|ok|okay|so|and|um|uh|ah|to|you|too|then|now|today|very|a|sir|just|tonight|this)\b/g;

const POSITIVE = /\b(?:good|great|fine|well|okay|ok|not (?:too )?bad|awesome|amazing|excellent|fantastic|wonderful|perfect|happy|alright|all right|can't complain|badhiya|theek)\b/;
// A question about something is not the answer to "how are you".
const ASKS_BACK = /^ (?:(?:and|so|well|um|uh|hmm) )*(?:was|is|are (?!you\b)|does|did|do|can|could|should|will|would|what|which|where|why)\b/;
const LOW = /\bnot (?:so |very |too |really |that )?(?:good|great|well|okay|ok)\b|\b(?:so so|could be better|been better|tired|exhausted|sad|stressed|rough|terrible|awful|sick|meh)\b/;
const OCCASION = [['birthday', /\bbirthday\b/], ['anniversary', /\banniversary\b/], ['wedding', /\b(?:wedding|marriage|reception|engagement|sangeet|mehendi|getting married|shaadi)\b/], ['congrats', /\b(?:graduat\w*|new job|promot\w*|passed|won|engaged|convocation|got (?:the job|married|into))\b/]];
// Cues that are enough while the user is talking with the app.
const CUES = [
  ['nervous', /\b(?:nervous|shy|awkward|camera shy|not photogenic|too old for|look (?:bad|terrible|awful|weird|stiff|stupid|silly) in|never look good|hate (?:having|being|getting|my|how i)|always blink|not (?:very |so |really )?good (?:with|at) (?:this|these|photos|posing))\b/],
  ['tired', /\b(?:tired|exhausted|yawning|sleepy|bored|worn out|knackered|drained|long day)\b/],
  ['happy', /\b(?:excited|having (?:a blast|fun|so much fun)|best (?:day|night|time) ever|(?:this|that) (?:is|was) (?:so |really |such )?(?:fun|cool|funny)|best day|love (?:this|it)|you(?:'re| are) (?:so )?(?:funny|hilarious)|can't stop (?:laughing|smiling)|make me laugh)\b/],
  ['occasion', /\b(?:birthday|anniversary|(?:my|our|the) (?:wedding|engagement|graduation|farewell|reunion|honeymoon|retirement|reception)|graduated|getting married|got (?:engaged|married|promoted|the job)|new job|first day (?:of|at)|just had a baby)\b/],
  ['introduce', /\b(?:this is my|meet my|say (?:hi|hello) to|i(?:'ve| have)? brought (?:my|along)|is (?:here )?with me|is joining (?:me|us)|there are (?:two|three|four|five|six) of us|want you to meet)\b/],
  ['flash', /\bflash(?:light)?\b|\btorch\b/],
  ['full', /\b(?:full (?:length|body|size)|head to toe|whole (?:body|outfit|dress)|my shoes)\b/],
  ['easy', /\b(?:wasn't|was not|isn't|not) (?:so|that|too) (?:bad|hard|difficult|scary)\b|\bthat was (?:easy|quick|fast)\b/],
  ['wait', /\b(?:(?:give me|just|one|hang on|hold on|wait)(?: a| one)? (?:sec|second|seconds|minute|min|moment)|(?:wait|hold on|hang on)\b.*\b(?:let me|i need|i have|someone|my)|let me (?:just )?(?:fix|get|find|put|change|sit|move|grab|check|tie|take off)|i'll be (?:right )?back|ek minute|ruko)\b/],
  ['together', /\b(?:one|photo|picture|pic|frame) (?:with|of) (?:me|us|both)\b|\b(?:both|all) of us\b|\btogether\b|\b(?:everybody|everyone|all) squeeze in\b/],
  ['sorry', /\b(?:sorry|didn't mean to|my fault|my mistake|apologies)\b/],
  ['bye', /\b(?:(?:i'm|im|i am|we're|we are) (?:leaving|heading out)(?: now)?|that (?:will|would) be all|talk to you (?:later|soon|tomorrow)|(?:we|i)(?:'re|'m| are| am) (?:all )?(?:done|off)(?: here| now)?|(?:got to|gotta|have to|need to|must) (?:go|run|leave|dash)|cheerio|that's a wrap|milte hain|chalta hoon|chalti hoon|catch you later|until next time|ta ta)\b/],
  ['praise', /\byou(?:'re| are)? (?:so |such |really |very |a |an |the |being |my |actually )*(?:sweet|sweetheart|kind|nice|angel|star|lifesaver|legend|gem|best|good|great|helpful|genius|pro|amazing|brilliant|awesome|patient|clever|smart|cute)\b/],
  ['how', /\bdid you sleep\b|\byou (?:doing |feeling |keeping )?(?:okay|ok|alright|all right|good|well)\b|\bhope you(?:'re| are)\b|\b(?:had|having) a (?:good|nice|busy|long) (?:day|morning|one|week)\b/],
  ['thanks', /\b(?:thanks|thank you|god bless|kind of you|appreciate)\b/],
  ['low', /^ (?:(?:i'm|im|i am|honestly|well|oh|feeling|doing) )*(?:not (?:so |too |very |that )?(?:great|good|well)|so so|terrible|awful|stressed|a bit (?:low|sad))\b|\b(?:rotten|bad|rough|awful|terrible|horrible|hard) (?:day|week|morning|night)\b|\b(?:shouted|yelled) at me\b|\b(?:crying|upset|overslept)\b/],
  // "My wife hates me" is not sweet: a remark about family needs a warm word, and no sad one.
  ['family', /^(?!.*\b(?:not|never|no|cannot|can't|don't|doesn't|won't|hospital|sick|ill|died|dead|passed|lost|angry|mad|hates?|fight\w*|failed|divorce|owes?|money|cancer|surgery|sad|crying|left)\b).*(?:\bfor (?:my|our) \w+\b|(?=.*\b(?:loves?|adores?|miss|gift|present|surprise|birthday|anniversary|wedding|visit\w*|proud|favou?rite|together|cute|sweet|likes?|photos?|pictures?|pics?|frame|album|wall|send|show|here|joining|came|coming)\b).*\bmy (?:grand\w+|son|daughter|wife|husband|mother|father|mom|mum|dad|parents|baby|kids?|sister|brother|family)(?:'?s)?\b)/],
];
// "Aunty", "mom", "sir": somebody in the room is being spoken to.
const NAMED = /(?<!\b(?:my|our) )\b(?:aunty|auntie|uncle|mom|mum|mummy|mommy|dad|daddy|papa|sir|madam|ma'am|didi|bhaiya|grandma|grandpa|siri|alexa|google|mrs|mr|ms)\b|\bsay (?:thank ?you|thanks|sorry|please|bye) to\b/;
const TO_ROOM = /\bwe (?:should|need to|have to|must) talk\b/;
// The mood comes before every other rule: one happy word ("birthday", "feeling") must not hide bad news.
const THINGS = /\b(?:phone|battery|light|laptop|charger|camera|mobile|wifi|internet|app|screen|flash|bulb|fan)\b/;
const MOOD = [
  ['relief', /\b(?:out of (?:the )?(?:icu|hospital|danger)|came back (?:normal|clear|negative|fine)|recovered|recovering well|all clear|cancer free|(?:surgery|operation) went (?:well|fine|good)|(?:i'm|im|i am|my \w+ is) feeling (?:much )?better)\b/],
  ['sad', /\b(?:passed (?:away|out)|fainted|buried my|(?:didn'?t|did not) make it|malignant|hiv|nicu|lost the baby|(?:heart|kidney|liver) (?:problem|disease|failure)|(?:my|our) late (?:mother|father|mom|mum|dad|husband|wife|son|daughter|brother|sister|grand\w+)|(?:was|were|been) let go|passed away|died|is dead|death|funeral|expired|(?:is|are) no more|miscarriage|suicide|cancer|tumou?r|heart attack|stroke|accident|icu|diagnosed|surgery|in (?:the )?hospital|lonely|(?:so|all|feel|feeling) alone|hopeless|depress\w*|heart ?broken|cr(?:ying|ied)|giv(?:e|ing) up|broke up|break ?up|broken up|divorc\w*|separated|cheated on (?:me|us)|dumped me|left me|hates? me|fired me|(?:got|been|was) (?:fired|laid off)|rejected|(?:didn'?t|did not) get (?:the|that|my|in|into)|failed (?:my|the|his|her|in)|lost (?:my|our) (?:job|mom|mum|dad|mother|father|baby|dog|cat|friend|husband|wife|son|daughter|brother|sister|grand\w+|money)|nobody (?:likes|loves|cares|wants)|forgot (?:my|our) (?:birthday|anniversary)|(?:fought|had a fight|fighting) with|(?:and i|and me|we) (?:are|were) not (?:talking|speaking)|not (?:talking|speaking) to me|(?:everything|nothing) (?:is|was|goes|went|going)?(?: going)? (?:wrong|right)|going wrong|robbed)\b/],
  ['hard', /\b(?:not (?:keeping|feeling) (?:so |very |too )?(?:well|good|great)|feeling (?:\w+ )?(?:low|down|sick|unwell)|(?:very|so|too|really|bit|kind of) (?:low|stressed|anxious|worried|sad|upset|down)|unwell|fever|migraine|headache|(?:haven'?t|havent|not|didn'?t|didnt|couldn'?t|couldnt|cannot|can'?t|cant) (?:slept|sleep)\b|(?:not able to|can'?t|cant|cannot) (?:pay|afford)|scolding|scolded|stressed)\b/],
  ['miss', /^(?!.*\b(?:didn't|don't) miss\b).*(?:\bmiss (?:him|her|them|my|home)\b|\bwish (?:my|our|he|she|they) .*\b(?:here|with (?:me|us)|see (?:this|me))\b|\b(?:sending|send|send it|share|sharing|show) (?:this|it|these|that)(?: one)? (?:to|with) (?:my|our)\b|\b(?:my|our) \w+ (?:is|are|isn't|aren't|could not|couldn't|can't) (?:not )?(?:be )?(?:here|far away|abroad|away)(?: today| now)? $)/],
  ['news', /\b(?:my \w+ (?:is|are) getting (?:married|engaged)|(?:he|she|they) said yes|cleared (?:the|my|an?) (?!table|desk|room|frame|space)\w+|(?:was|were|is|just) born|pregnant|expecting a baby|having a baby|had a baby|(?:got|been|was|were) (?:promoted|selected|accepted|engaged)|got (?:the|my|a) (?:job|visa|promotion|offer|admission)|he proposed|i said yes|(?:passed|aced|topped) (?:my|the|his|her|an?) (?:\w+ ){0,2}(?:exams?|tests?|interview|class|course|finals|boards?|papers?|degree|semester|viva))\b/],
];
// "Is here" does not count as missing.
const MOOD_OF = (t) => {
  if (THINGS.test(t) || /\b(?:photo|picture|pic|shot) (?:is |was )?rejected\b/.test(t)) return null;
  const kind = MOOD.find(([, re]) => re.test(t))?.[0] ?? null;
  if (kind === 'news' && (BROKEN.test(t) || DENIED.test(t))) return null;
  return kind === 'miss' && /\b(?:is|are) here\b/.test(t) && !/\bwish\b/.test(t) ? null : kind;
};
// "Not", "never", "forgot": then no cheerful reply. "Can't stop laughing" and "not bad" are cheerful.
const DENIED = /^(?!.*\b(?:can'?t (?:stop|wait|believe)|not (?:too |so |that )?(?:bad|hard)|never (?:been )?(?:better|happier|this)|why not)\b).*\b(?:not|never|don'?t|dont|doesn'?t|doesnt|didn'?t|didnt|isn'?t|isnt|aren'?t|arent|won'?t|wont|can'?t|cant|cannot|without|forgot|nobody|hate|hates)\b/;
// Sad and hard count together, so do the two kinds of good news. Congratulations need the most certainty.
const BROKEN = /\b(?:smash\w*|crash\w*|broke\w*|stole\w*|robbed|lost|fail\w*|reject\w*|cancel\w*|bull(?:y|ied|ying)|cheat\w*|scam\w*|damag\w*|hurt|injur\w*|sick|loss|worst|bad|worse|forced|had to|problems?|disease|defect|arrested|debts?|fired|died|dead|cr(?:y|ied|ying)|divorc\w*|alone|nobody|without|unfortunately|sadly|ruined|postponed|but|except|then|zero|unemployed|collapsed|fractured?|died|condition|(?:someone|somebody) else|terribl\w*|ex|made me (?!laugh|smile|happy|so happy|proud))\b/;
// Congratulations need a reason that can be named; the model alone is not sure enough.
const GOOD = /\b(?:promot\w*|passed|cleared|cracked|aced|topped|w[io]n|winning|got|scholarship|admission|selected|accepted|approved|came through|engaged|married|pregnant|expecting|baby|twins|born|new|first|bought|graduat\w*|finally|finished|proud|offer|visa|licen[cs]e|said yes|award|medal|home|clear|normal|better)\b/;
const SURE_SAD = 0.85; // without a word that says so; lower, and breakfast sounds sad
const feeling = (m, t) => {
  // About the speaker's own life. "See you at school tomorrow, Jess" is for somebody else.
  if (!/\b(?:i|i'm|im|i've|ive|my|we|we're|we've|our|us|doctor)\b|(?<!\b(?:message|text|call|tell|send|give|show|let|ping) )\bme\b/.test(t)) return null;
  if (!m || ABOUT_PHOTOS.test(t)) return m?.label === 'miss' && m.p >= 0.7 ? 'miss' : null;
  const [sad, hard, news, relief] = ['sad', 'hard', 'news', 'relief'].map(m.of);
  if (sad + hard >= (BROKEN.test(t) ? 0.45 : SURE_SAD)) return sad >= hard ? 'sad' : 'hard';
  if (news + relief >= 0.6 && sad + hard < 0.2 && GOOD.test(t) && !BROKEN.test(t) && !DENIED.test(t)) return news >= relief ? 'news' : 'relief';
  return m.label === 'miss' && m.p >= 0.7 ? 'miss' : null;
};
// What a sentence must contain before the trained model may choose these replies.
const NEEDS = { praise: /\byou(?:'re|r)?\b|\b(?:good|great|nice) (?:job|work|one)\b|\bwell done\b/, nervous: /\b(?:photos?|pictures?|pics?|camera|pos(?:e|ing)|smil(?:e|ing)|nervous|shy|awkward|photogenic|look|looking|weird|stiff|this)\b/ };
// Matters of the heart, health, work and family. They stay on the phone, also with "Open conversation" on.
const FEELINGS = ['sad', 'hard', 'relief', 'miss'];
// Health, money, work, family and law, by name: the mood model does not know all of them.
const PERSONAL = /\b(?:cancer|chemo\w*|tumou?r|lymphoma|leuk\w+|dialysis|palsy|thyroid|diabet\w+|seizures?|stroke|surgery|hospital|treatment|medicines?|tablets|diagnos\w+|therap(?:y|ist)|counsell?or|depress\w+|anxiety|panic attacks?|going blind|losing my (?:sight|hearing)|hearing is going|miscarr\w+|ivf|periods|bruises?|memorial|grave|widow\w*|loans?|debts?|emis?|mortgage|bankrupt\w*|skint|broke this|scam\w*|redundan\w+|laid (?:me|him|her|us) off|fired|resign\w*|unemployed|salary|divorc\w*|separat(?:ed|ion)|custody|my ex|ran away|stopped (?:calling|talking)|abus\w+|court|police|lawyer|visa|green card|deport\w*|ashamed|hate my \w+|crying|cried|drink(?:ing)? too much|for good)\b/;
// m: what the mood model says. A hint is enough here: silence costs less than a private sentence sent out.
export const staysPrivate = (text, kinds = [], m = null) =>
  [...kinds, MOOD_OF(norm(text))].some((k) => FEELINGS.includes(k)) || painful(text) || PERSONAL.test(norm(text)) || (Boolean(m) && FEELINGS.reduce((sum, k) => sum + m.of(k), 0) >= 0.3);
export const painful = (text) => MOOD_OF(norm(text)) === 'sad' || /\bfuneral\b/.test(norm(text));
const GLAD = new Set(['occasion', 'happy', 'family']);
const CHEERFUL = new Set(['happy', 'introduce', 'family', 'occasion', 'praise', 'together']);
const PRESENT = /\b(?:this is|these are|that is|that's|meet|with (?:me|us)|here|brought|came|come|coming|join\w*|together|beside|next to|sitting|standing|both|us|we|two|three|four|five|say (?:hi|hello)|behind me|colleague|in the)\b/;
const ABOUT_OTHERS = /\b(?:he|she|they|his|her|their|him|them)\b/;
const CALLS = new Set(['hello', 'morning', 'afternoon', 'evening', 'how', 'back', 'bye', 'again', 'meet', 'thanks']);
const LABELS = new Set(['greet', 'howareyou', 'fine', 'bye', 'thanks', 'sorry', 'nervous', 'tired', 'happy', 'occasion', 'introduce', 'praise', 'who', 'there']);
// Feelings and news are said between people all the time. Outside a conversation with the app they
// need to be about photos, or very clear.
const PRIVATE = new Set(['fine', 'sorry', 'nervous', 'tired', 'happy', 'occasion', 'introduce', 'bye', 'howareyou', 'praise']);
const ABOUT_PHOTOS = /\b(?:photos?|pictures?|pics?|selfies?|camera|photogenic|pos(?:e|ing)|smil(?:e|ing)|model|shoot)\b/;

// "How about you Priya", "mom look", "tired of this traffic": plainly not for the app.
const BY_NAME = /\b(?:about you|and you) (?!too |then |today |buddy |my |friend |man |mate |bro |yaar |doing )[a-z]+ $/;
export const forOthers = (text) => [NAMED, BY_NAME, /\btired of\b/].some((re) => re.test(norm(text)));

// null, or { kinds: [...], text }. model: (text) => {label, p}. talking: the app and the user are in
// a conversation right now. asked: the app has just asked how they are.
export function chatTopic(text, { model = null, feel = null, talking = false, asked = false } = {}) {
  const t = norm(text);
  if (!t.trim()) return null;
  const introduces = /\b(?:this is|meet|with me|joining|brought|say (?:hi|hello) to)\b/.test(t);
  // The rules know the plain cases, the mood model the ones nobody listed.
  const felt = THINGS.test(t) ? null : feel?.(text);
  const mood = MOOD_OF(t) ?? feeling(felt, t);
  if (felt?.label === 'worry' && felt.p >= 0.6) return null; // friend.js
  const gloomy = felt && felt.of('sad') + felt.of('hard') >= 0.35;
  if (mood) return talking && !BY_NAME.test(t) && !TO_ROOM.test(t) ? { kinds: [mood], text: t } : null;
  if (/\b(?:good|nice|great|lovely) (?:talking|chatting|speaking) (?:to|with) you\b/.test(t)) return { kinds: ['goodday'], text: t };
  if (/\b(?:good|nice|great|lovely) to see you\b/.test(t)) return { kinds: ['again'], text: t };
  if (talking && /^ (?:(?:oh|well|yeah|yes) )*(?:i'm|im|i am|doing|all|pretty|very) .*\bthank(?:s| you)\b/.test(t) && POSITIVE.test(t)) return { kinds: ['fine'], text: t };
  if (talking && /^ (?:can|could|may|should) (?:my|our) \w+(?: \w+)? (?:join|come|be in|get in|stand|sit)\b/.test(t)) return { kinds: ['introduce'], text: t };
  if (talking && /^ (?:it's|its|it is|this is|this one is|this one's|they're|they are) (?:a (?:gift|present|surprise) )?for (?:my|our) \w+(?: \w+)? $/.test(t)) return { kinds: ['family'], text: t };
  if (TO_ROOM.test(t) || (NAMED.test(t) && !introduces)) return null;
  let rest = t;
  const kinds = [];
  for (const [kind, re] of PHRASES) if (re.test(rest)) (rest = rest.replace(re, ' ').replace(re, ' ')), kinds.push(kind); // "goodbye, see you tomorrow"
  if (asked && !ASKS_BACK.test(t) && t.trim().split(' ').length <= 12 && (LOW.test(rest) || POSITIVE.test(rest))) return { kinds: [...kinds.filter((k) => k !== 'how'), 'fine'], text: t };
  const m = model?.(text);
  const left = rest.replace(FILLER, ' ').trim();
  // "Hey Rahul", "how about you Priya": one word that is left over is somebody's name.
  if (/^[a-z]+$/.test(left) && !POSITIVE.test(rest) && !LOW.test(rest) && kinds.some((k) => CALLS.has(k)) && !(m?.p >= 0.8 && m.label !== 'overheard')) return null;
  if (kinds.includes('back') && BY_NAME.test(t)) return null;
  // "Happy Holi, Verma ji, have some sweets": more words, and none about the speaker or a photo.
  if (kinds.includes('festival') && left.split(' ').length > 1 && !ABOUT_PHOTOS.test(t) && !/\b(?:i|i'm|im|me|my|we|we're|our|us|let's)\b/.test(left)) return null;
  if (kinds.includes('festival') && t.trim().split(' ').length <= 9 && !(m?.others >= 0.95)) return { kinds: ['festival'], text: t };
  if (kinds.includes('how') && POSITIVE.test(rest) && /\b(?:i'm|im|i am|doing|all|pretty|very)\b/.test(rest)) return { kinds: [...kinds.filter((k) => k !== 'how'), 'back', 'fine'], text: t };
  if (kinds.includes('back') && POSITIVE.test(rest)) return { kinds: ['fine', 'back'], text: t };
  if (kinds.length && !rest.replace(FILLER, ' ').trim() && !(kinds.length === 1 && kinds[0] === 'back' && !talking)) return { kinds, text: t };
  const cue = talking && t.trim().split(' ').length <= 14 && !(ABOUT_OTHERS.test(t) && !introduces) && !(m?.label === 'overheard' && m.p >= 0.85 && !introduces) && !(m?.others >= 0.4 && !introduces && !ABOUT_PHOTOS.test(t)) && !/\btired of\b/.test(t) && CUES.find(([, re]) => re.test(t))?.[0];
  // A cheerful word in a sentence that says "not", a guest who is not there, a question about oneself.
  const fits = (k, sure = false) => !(CHEERFUL.has(k) && ((gloomy && !(sure && k === 'happy')) || DENIED.test(t) || (GLAD.has(k) && !sure && BROKEN.test(t)) || (k === 'occasion' && BROKEN.test(t)))) && !(NEEDS[k] && !NEEDS[k].test(t)) && !(k === 'occasion' && !OCCASION.some(([, re]) => re.test(t)) && !/\b(?:farewell|reunion|retire\w*|honeymoon|first day|party|celebrat\w*|festival|trip|holiday|vacation|diwali|holi|eid|christmas|new year|puja|dressed up|big day|date night)\b/.test(t)) && !(k === 'introduce' && !PRESENT.test(t)) && !(k === 'there' && !/\b(?:there|here|hear|with me|listening|awake|working|around)\b/.test(t)) && !(/^ (?:am|do) i (?:look|looking)\b/.test(t) && !['nervous'].includes(k));
  if (cue && fits(cue, true) && !(m?.label === 'needs_picture' && m.p > 0.7)) return { kinds: kinds.includes(cue) ? kinds : [...kinds, cue], text: t };
  // Something about themselves, in the middle of a talk: a friend shows that it was heard.
  const heard = talking && !/\btired of\b/.test(t) && t.trim().split(' ').length <= 10 && /\b(?:i|i'm|i've|i'll|im|we|we're|we've|we'll|my|our)\b/.test(t) && !/^ (?:what|where|when|why|how|who|which|is|are|do|does|did|can|could|should|would|will|don't)\b/.test(t) && !ABOUT_OTHERS.test(t) && !(m && ['overheard', 'general'].includes(m.label) && m.p >= 0.5) && !(m?.others >= 0.25) && !gloomy ? { kinds: ['okay'], text: t } : null; // when it may be sad, better silent than "okay"
  if (!m || !LABELS.has(m.label) || !fits({ greet: 'hello', howareyou: 'how' }[m.label] ?? m.label)) return heard;
  const sure = !PRIVATE.has(m.label) || talking || ABOUT_PHOTOS.test(t) ? 0.35 : 0.8;
  if (/\btired of\b/.test(t) || m.p < sure || (PRIVATE.has(m.label) && m.others >= (talking ? 0.3 : 0.2))) return heard;
  const own = { greet: 'hello', howareyou: 'how' }[m.label] ?? m.label;
  const known = kinds.filter((k) => !(k === 'back' && !talking));
  const greeted = own === 'hello' && known.some((k) => ['morning', 'afternoon', 'evening', 'festival', 'namaste', 'hello', 'meet', 'again'].includes(k));
  return { kinds: known.includes(own) || greeted ? known : [...known, own], text: t };
}

// The sentences to say. c: { hour, greeted (they said hello before), howAsked (the app asked how they
// are before), person, ready, front, photos, chosen (it is known who the photo is of) }
export function chatReply({ kinds, text }, c = {}, say = pick) {
  const out = [];
  const add = (name, from = SAY) => out.push(say(name, from[name]));
  const has = (k) => kinds.includes(k);
  const now = dayPart(c.hour ?? 12);
  const moment = () => {
    if (c.photos) return add('more');
    if (c.person) return add(c.ready ? 'spot' : 'adjust');
    return add(c.chosen ? 'comein' : 'whofor');
  };

  for (const k of FEELINGS) if (has(k)) return add(k), out;
  if (has('news')) return add('congrats'), add('remember'), out;
  if (has('bye')) {
    if (has('thanks')) add('welcome');
    add(now === 'night' || /\bgood ?night\b/.test(text) || (c.hour ?? 12) >= 20 ? 'goodnight' : 'bye');
    if (c.photos) add('saved');
    return out;
  }
  if (has('goodday')) return add('goodday'), out;

  const said = ['morning', 'afternoon', 'evening'].find(has);
  if (has('festival')) out.push(FESTIVAL.find(([re]) => re.test(text))[1]);
  else if (said) {
    const fits = said === now || (said === 'evening' && now === 'night') || (said === 'morning' && now === 'night' && (c.hour ?? 12) >= 3 && (c.hour ?? 12) < 12);
    add(fits ? said : `its${now}`, HELLO);
  } else if (has('namaste')) add('namaste', HELLO);
  else if (has('meet')) add('meet');
  else if (has('again')) add('again');
  else if (has('hello') && (kinds.length === 1 || !c.greeted)) add(kinds.length === 1 && now === 'night' && !c.greeted ? 'night' : 'plain', HELLO);

  if (has('sorry')) add('sorry');
  if (has('thanks') && !has('how') && !has('fine')) add('welcome');
  if (has('praise')) return has('thanks') || add('praise'), out;
  if (has('who')) return add('who'), out;
  if (has('there')) return add('there'), out;
  if (has('fine')) {
    add(LOW.test(text) ? 'meh' : 'good');
    if (has('back')) add('imgood');
    moment();
    return out;
  }
  if (/\bi(?:'ve| have)? (?:had|having)\b/.test(text) && has('how')) return add('good'), moment(), out;
  if (has('how') || has('back')) {
    add('imgood');
    if (c.howAsked) moment();
    else add('andyou');
    return out;
  }
  if (has('introduce')) return add('meetthem'), add(c.front ? 'squeeze' : 'bringin'), out;
  if (has('occasion')) {
    const which = OCCASION.find(([, re]) => re.test(text))?.[0] ?? 'special';
    add(which === 'birthday' && !/\b(?:my|our) birthday\b/.test(text) && /\b(?:my|our|his|her|their)\b/.test(text) ? 'birthdaythem' : which);
    add('remember');
    return out;
  }
  for (const k of ['wait', 'easy', 'flash', 'full', 'together', 'okay']) if (has(k)) return add(k), out;
  if (has('low')) return add('meh'), out;
  if (has('family')) return add('family'), add('remember'), out;
  if (has('nervous')) return add('nervous'), add('relax'), out;
  if (has('tired')) {
    add('tired');
    if (c.person && c.ready) add('spot');
    return out;
  }
  if (has('happy')) return add('happy'), add('keep'), out;
  if (!has('thanks') && !has('sorry')) moment();
  return out;
}

// What may be said first at this hour: ready before the camera is.
export const firstLines = (h) => [...HELLO[dayPart(h)], ...SAY.back, ...SAY.whofor];

// The first words at each start. c: as above, and { visits, awayHours }
export function openingLines(c = {}, say = pick) {
  const now = dayPart(c.hour ?? 12);
  const first = !c.visits;
  const hello = c.awayHours < 1 ? say('back', SAY.back) : c.awayHours > 24 * 14 ? say('again', SAY.again) : say(now, now === 'night' && first ? HELLO.plain : HELLO[now]);
  return [hello, say('whofor', SAY.whofor)];
}
