export const ON_TARGET = 0.035;
export const LITTLE = 0.12;
export const SCENE_OK_TEXT = "That's it. Hold it right there";
export const LOOKING_LINE = 'Let me have a look...';
export const HOLD_LOOK_LINE = 'Hold it right there... let me look.';

const TEXT = {
  right: (l) => `Pan right${l ? ' a little' : ''}`,
  left: (l) => `Pan left${l ? ' a little' : ''}`,
  up: (l) => `Tilt the phone up${l ? ' a little' : ''}`,
  down: (l) => `Tilt the phone down${l ? ' a little' : ''}`,
};

export function sceneLines() {
  const out = [SCENE_OK_TEXT];
  for (const f of Object.values(TEXT)) out.push(f(false), f(true));
  return out;
}

export function scenePrimary(plan, pan) {
  if (!plan) return null;
  const rx = plan.moveX - pan.x;
  const ry = plan.moveY - pan.y;
  const total = Math.hypot(plan.moveX, plan.moveY);
  const left = Math.hypot(rx, ry);
  const score = total > 0 ? Math.max(0, Math.min(1, 1 - left / total)) : 1;
  if (Math.abs(rx) < ON_TARGET && Math.abs(ry) < ON_TARGET) {
    return { primary: { direction: 'ok', check: 'scene', text: SCENE_OK_TEXT }, score: 1, remaining: { x: rx, y: ry } };
  }
  const horizontal = Math.abs(rx) >= Math.abs(ry);
  const amount = horizontal ? Math.abs(rx) : Math.abs(ry);
  const direction = horizontal ? (rx > 0 ? 'right' : 'left') : ry > 0 ? 'down' : 'up';
  return {
    primary: { direction, check: 'scene', text: TEXT[direction](amount < LITTLE) },
    score,
    remaining: { x: rx, y: ry },
  };
}
