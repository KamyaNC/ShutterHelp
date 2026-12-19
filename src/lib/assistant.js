export const ANSWERS = {
  shaking: 'The phone is moving. Hold it with both hands and keep your elbows in',
  motion: 'It is blurred by movement. Hold the phone still, or set it down on something',
  defocus: 'The camera is not focused on the face. Tap the face, or step back a little',
  haze: 'The lens looks smudged. Wipe it with a soft cloth',
  noise: 'It is too dark for a clean photo. Move toward a window or a lamp',
  sharp: 'It looks sharp right now',
  noFace: 'I cannot see a face yet. Point the camera at the person',
  backlit: 'The light is behind them. Turn them toward the light, or put the sun to one side',
  lowlight: 'It is dark here. Face a window or a lamp, and keep the phone still',
  golden: 'Golden hour light. Keep the sun to the side or behind them, and let me lift the face',
  daylight: 'Bright light. Open shade, like under a tree or by a wall, gives softer skin',
  overcast: 'Soft overcast light. This is good for faces',
  indoor: 'Indoors. Face them toward the window for the nicest light',
  lightGeneric: 'Soft light from a window or open shade is best. Avoid hard light straight overhead',
  pose: 'Turn the shoulders a little away from the camera, chin slightly forward and down, and relax the hands',
  smile: 'Smile mode is on. I will wait for a real smile',
  ready: 'Looks great. Hold it',
  help: 'Say portrait, selfie, full body, headshot, or phone on a stand. Say take it to shoot',
  placed: 'You are well placed. Hold it',
  offtopic: 'I can only help with taking photos',
};

export const ANSWER_LINES = Object.values(ANSWERS);

export function answerFor(topic, s = {}) {
  if (topic === 'blur') {
    if (!s.face) return ANSWERS.noFace;
    if (s.shaking) return ANSWERS.shaking;
    return ANSWERS[s.quality] ?? ANSWERS.sharp;
  }
  if (topic === 'light') return ANSWERS[s.scene] ?? ANSWERS.lightGeneric;
  if (topic === 'move') {
    if (!s.face) return ANSWERS.noFace;
    if (s.ready) return ANSWERS.ready;
    return s.hint ?? ANSWERS.placed;
  }
  if (topic === 'pose') return ANSWERS.pose;
  if (topic === 'smile') return ANSWERS.smile;
  if (topic === 'check') {
    if (!s.face) return ANSWERS.noFace;
    if (s.ready) return ANSWERS.ready;
    return s.hint ?? ANSWERS.noFace;
  }
  if (topic === 'help') return ANSWERS.help;
  return ANSWERS.offtopic;
}
