const MODE_WORDS = [
  ['motion', /\b(motion|motion blur|blur effect|blurry effect|blur mode|panning|pan shot|long exposure)\b/],
  ['selfie', /\b(selfie|selfies|front camera|of me|myself)\b/],
  ['portrait', /\b(portrait|photo of (him|her|them)|picture of (him|her|them)|head ?shot|full body|half body)\b/],
];

const BRIGHTER = /\b(brighter|brighten|more (light|brightness|exposure)|(increase|raise|turn up|up) (the )?(brightness|exposure)|too dark)\b/;
const DARKER = /\b(darker|dim|dimmer|less (light|brightness|exposure)|(decrease|reduce|lower|turn down|down) (the )?(brightness|exposure)|too bright)\b/;
const LOOK_WORDS = [
  ['mono', /\b(black and white|mono|monochrome|grayscale|greyscale)\b/],
  ['noir', /\b(noir|moody|moodier|dramatic)\b/],
  ['warm', /\b(warm|warmer)\b/],
  ['cool', /\b(cool|cooler|cold)\b/],
  ['rich', /\b(rich|vivid|vibrant|more colou?r)\b/],
  ['natural', /\b(natural|normal colou?rs?|no filter|remove (the )?filter)\b/],
];
const OFF = /\b(off|stop|disable|no|without|hide|remove)\b/;

const BACK_CAMERA = /\b(back|rear|main|normal)[ -]?(camera|cam|side)\b/;
const FRONT_CAMERA = /\b(front|selfie)[ -]?(camera|cam|side)\b/;
const GOAL_VERB = /\b(capture|shoot|photograph|(photo|picture|pic|shot|click|image) of)\b(.*)$/;
const NOT_A_GOAL = /^ *(it|this|that|now|please|me|this one|that one|the photo|a photo|the picture|a picture|photo|picture|a pic|a shot)? *(now|please)? *$/;
const STOP_GOAL = /\b(stop|cancel|forget) (guiding|the guide|guidance|the scene|that)\b|\bnever ?mind\b/;

const SHOOT = /\b(take( it| the photo| a photo| photo| a picture)?|shoot|snap|capture|cheese|click( it| the photo| a photo| photo)?|now)\b|\b(photo|pic|picture) (khicho|kheecho|khinch|le lo|lo)\b|\bclick karo\b/;

const ASK = [
  ['blur', /\b(blur|blurry|blurred|not sharp|out of focus|fuzzy|shaky photo|why is it (soft|blurry))\b/],
  ['pose', /\b(pose|posing|poses|stand like|what should (i|we|they) do with|hands|look good|look better)\b/],
  ['smile', /\b(smile|smiling)\b/],
  ['check', /\b(how (does|do) (it|i|we|they|this) look|is (it|this) (good|ok|okay|fine)|ready|how is it|good to go|take it now|can i take|should i take)\b/],
  ['light', /\b(light|lighting|sun|bright|dark|shadow|window|where should (i|we|they) stand)\b/],
  ['move', /\b(should (i|we|they) move|do (i|we|they) need to move|move (a bit|closer|back|left|right|up|down)|too (far|close|near)|am i (centered|centred|in the middle)|where should (i|we|they) (stand|be|move)|(am i|are we|is the) (in frame|in the frame|good position|well placed)|fram(e|ing)( [a-z]+){0,2} (ok|okay|good|fine|right|alright))\b/],
  ['help', /\b(help|what (can|do) (i|you) say|commands)\b/],
];
const VIEW_QUESTION = /\b(is|does|do|how)\b.*\b(view|frame|framing|shot|angle|photo|picture|composition|this|it|that)\b.*\b(good|ok|okay|fine|look|looking|alright|right|work|working)\b|\bhows (this|it|that)\b|\bhow (is|s) (this|it|that|the (view|frame|shot|angle))\b|\bwhat do you think\b|\bhow (is|does) (my|the) (angle|frame|framing|shot|view)\b/;
const ABOUT_THEM = /\b(outfit|hair|dress|shirt|clothes|jacket|makeup|face|smile|pose|eyes)\b/;
const QUESTION = /^ ?(what|whats|who|whos|how|why|when|where|which|is|are|can|could|tell|do|does|will|should|explain|calculate)\b/;

export function parseCommand(transcript) {
  const t = ` ${String(transcript ?? '').toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  if (!t.trim()) return null;
  const question = QUESTION.test(t);
  if (/^ (wait|hold on|one sec|one second|just a sec|hang on|stop|ok stop|okay stop)( please)? $/.test(t)) return { action: 'hush' };
  if (/\b(options|modes|menu|what can you do)\b/.test(t)) return { action: 'menu' };
  if (/\b(quiet|mute|stop talking|silence|shut up)\b/.test(t)) return { action: 'voice', value: false };
  if (/\b(talk to me|voice on|unmute)\b/.test(t)) return { action: 'voice', value: true };
  if (/\b(stop listening|go to sleep|mic off)\b/.test(t)) return { action: 'listen', value: false };
  if (/\b(no more|stop|no|without|enough) (the )?(poses|posing|pose ideas|pose suggestions)\b|\bpose ideas off\b/.test(t)) return { action: 'pose', value: false };
  if (/\b(give me|suggest|show me|another|next|new|different|try|any) (a |an |some )?(pose|poses|posing idea|pose idea)s?\b|\bhow (should|do|can) (i|we|they) pose\b|\bpose (me|ideas?|suggestions?)\b|\bwhat pose\b/.test(t)) return { action: 'pose', value: true };
  if (STOP_GOAL.test(t)) return { action: 'stopgoal' };
  if (/\b(assistant|smart mode|ai)\b/.test(t) && /\b(off|on|stop|start|disable|enable)\b/.test(t)) return { action: 'option', name: 'assistant', value: !OFF.test(t) };
  if (/\bgrid\b/.test(t)) return { action: 'option', name: 'grid', value: !OFF.test(t) };
  if (/\b(auto ?capture|auto ?shoot|automatic(ally)?( capture| shoot)?)\b/.test(t)) return { action: 'option', name: 'autoCapture', value: !OFF.test(t) };
  if (BRIGHTER.test(t)) return { action: 'ev', value: 1 };
  if (DARKER.test(t)) return { action: 'ev', value: -1 };
  if (!question || /\b(make|turn|set|use|go|switch)\b/.test(t)) for (const [id, re] of LOOK_WORDS) if (re.test(t)) return { action: 'look', value: id };
  if (BACK_CAMERA.test(t)) return { action: 'camera', value: 'environment' };
  if (FRONT_CAMERA.test(t)) return { action: 'camera', value: 'user' };
  if (question && ASK[0][1].test(t)) return { action: 'ask', value: 'blur' };
  for (const [id, re] of MODE_WORDS) if (re.test(t)) return { action: 'mode', value: id };
  const goal = t.match(GOAL_VERB);
  if (goal && !NOT_A_GOAL.test(goal[3])) return { action: 'goal', value: String(transcript).trim() };
  if (/\b(switch|flip|other camera|change camera|change the camera)\b/.test(t)) return { action: 'switch' };
  if (/\b(shaky|shaking|steady|stable|tremble)\b/.test(t)) return { action: 'steady', value: !/\b(off|no|stop)\b/.test(t) };
  if (VIEW_QUESTION.test(t) && !ABOUT_THEM.test(t)) return { action: 'ask', value: 'check' };
  for (const [id, re] of ASK) if (re.test(t)) return { action: 'ask', value: id };
  if (SHOOT.test(t)) return { action: 'shoot' };
  if (question) return { action: 'offtopic' };
  return null;
}

const words = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);

export function soundsLikeEcho(heard, spoken) {
  const h = words(heard);
  const said = new Set(words(spoken));
  if (!h.length || !said.size) return false;
  return h.filter((w) => said.has(w)).length / h.length >= 0.6;
}
