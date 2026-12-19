const EXACT = {
  'Perfect. Hold it': 'Perfect... hold it right there.',
  'Looks great. Hold it': 'That looks great... hold it right there.',
  'You are well placed. Hold it': "You're well placed... just hold it there.",
  'Great. Hold that pose': 'Great... hold that pose.',
  'Good. The phone is steady now': "Good... the phone's steady now.",
  'The face is too dark': 'A little more light on the face, please.',
  'The face is too bright': 'The face is a bit bright.',
  'Too dark': "It's a little dark.",
  'Too bright': "It's a little bright.",
  'Raise the phone to eye level': 'Bring the phone up to eye level.',
  'Lower the phone a little': 'Lower the phone... just a little.',
  'Step closer': 'Take a step closer.',
  'Step a little closer': 'Step in... just a little.',
  'Step back': 'Take a step back.',
  'Step back a little': 'Step back... just a little.',
  'Step back to fit the feet in': 'Step back a little... so the feet fit in.',
  'Tilt the phone down to include the feet': 'Tilt the phone down... so the feet are in.',
  'Tilt the phone up: leave room above the head': 'Tilt the phone up a touch... leave some room above the head.',
  'Rotate the phone left to level it': 'Turn the phone slightly left... to make it level.',
  'Rotate the phone right to level it': 'Turn the phone slightly right... to make it level.',
  'Hold the phone steady': 'Hold the phone nice and steady.',
  'Hold still for a moment': 'Hold still... just for a moment.',
  'Lovely. Now smile': 'Nice... now a smile, please.',
  'Sorry, I did not catch that': "Sorry... I didn't quite catch that.",
  "That's it. Hold it right there": "That's it... hold it right there.",
  'I can only help with taking photos': "Sorry... I can only help with taking photos.",
};

const RULES = [
  [/^(Pan|Move) (left|right)( a little)?, leave space where (they|you) look$/, (_, v, d, l, who) => `${v === 'Pan' ? 'Move the phone' : 'Move'}${l ? ' a little' : ''} to the ${d}... leave some room where ${who === 'they' ? "they're" : "you're"} looking.`],
  [/^Pan (left|right)( a little)?$/, (_, d, l) => `Move the phone${l ? ' a little' : ''} to the ${d}.`],
  [/^Move (left|right)( a little)?$/, (_, d, l) => `Move${l ? ' a little' : ''} to the ${d}.`],
  [/^Tilt the phone (up|down) a little$/, (_, d) => `Tilt the phone ${d}... just a little.`],
  [/^(Bring the phone|Hold the phone) a little (closer|further away)$/, (_, v, d) => `${v} ${d}... just a little.`],
  [/^The frame cuts at the (\w+): (.+)$/, (_, j, rest) => `The frame cuts at the ${j}... ${rest}.`],
  [/^Backlit: (.+)$/, (_, rest) => `The light's behind... ${rest}.`],
  [/^Out of focus: (.+)$/, (_, rest) => `It's a bit out of focus... ${rest}.`],
];

export function spokenForm(text) {
  if (!text) return text;
  if (EXACT[text]) return EXACT[text];
  for (const [re, to] of RULES) if (re.test(text)) return text.replace(re, to);
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}
