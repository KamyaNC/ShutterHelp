export const LOCAL_ACTIONS = new Set(['pose', 'hush', 'camera', 'switch', 'shoot', 'mode', 'voice', 'listen', 'steady', 'menu', 'stopgoal', 'goal', 'ev', 'look', 'option']);
// Answered on the phone from the live framing, light and blur models: instant, no network.
export const LOCAL_ASKS = new Set(['check', 'move', 'blur', 'light', 'smile', 'help']);
export const MAX_LOCAL_WORDS = 8;
const NEGATIVE = /\b(don't|dont|do not|not|never|no need|stop me|wait don't|isn't|wasn't)\b/;
const SMALL_TALK = /\b(hi|hello|hey|thanks|thank you|thank|sorry|good morning|good evening|bye)\b/;

const ADDRESSED = /\b(you|your|make|turn|set|change|give|try|show|lets|let's|can|could|would|please|help|want|wanna|like to|how|what|why|which|where|should|is it|is this|am i|are we|frame|framing|photo|picture|pic|shot|capture|camera|look|looks|move|light|lighting|pose|background|angle|tell me|suggest|idea)\b/;
const LOOK_WORDS = /\b(look|looks|looking|see|seeing|frame|framing|framed|composition|background|angle|good|okay|ok|fine|nice|better|hair|outfit|light|lighting|sunset|sky|scene|shot|photo|picture|what (is|do) (this|that|you see))\b/;
const QUESTION = /^ (is|does|do|did|how|what|whats|should|can|could|would|will|tell|am|are) /;
const LOOK_ASKS = new Set(['check', 'move', 'light', 'pose']);

export const wordCount = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean).length;
const norm = (t) => ` ${String(t ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

export function routeSpeech(text, cmd, { aiOn = false, followUp = false } = {}) {
  const n = wordCount(text);
  if (!n) return 'ignore';
  if (!aiOn || cmd?.action === 'goal') return cmd ? 'local' : 'ignore';
  if (cmd?.action === 'hush') return 'local';
  // "don't switch the camera" must not switch it: let the model read the whole sentence.
  if (cmd && NEGATIVE.test(norm(text)) && cmd.action !== 'ask') return 'ai';
  if (cmd && LOCAL_ACTIONS.has(cmd.action) && n <= MAX_LOCAL_WORDS) return 'local';
  if (cmd?.action === 'ask' && LOCAL_ASKS.has(cmd.value)) return 'local';
  if (cmd) return 'ai';
  if (followUp) return 'ai';
  if (n >= 2 && ADDRESSED.test(norm(text))) return 'ai';
  if (SMALL_TALK.test(norm(text))) return 'ai';
  return 'ignore';
}

export function wantsLook(text, cmd) {
  if (cmd?.action === 'goal') return false;
  if (cmd?.action === 'ask' && LOOK_ASKS.has(cmd.value)) return true;
  const t = norm(text);
  return QUESTION.test(t) && LOOK_WORDS.test(t);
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
