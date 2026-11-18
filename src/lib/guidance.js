// Rule engine: turns an analysis into one primary hint and a 0–1 score.
// Priority: tilt → horizon → sun → exposure. Hints describe what the photographer does.

export const MIN_HORIZON_CONFIDENCE = 0.25;
export const TILT_TOLERANCE = 1.5; // degrees
const POSITION_TOLERANCE = 0.04; // fraction of the frame
const EXPOSURE_TOLERANCE = 0.08;

const nearest = (value, targets) =>
  targets.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));

// 1 when on target, falling to 0 at `range` away.
const closeness = (err, range) => Math.max(0, 1 - Math.abs(err) / range);

export function evaluate({ analysis, tilt, genre }) {
  const hints = [];
  const parts = {};

  if (tilt != null) {
    parts.tilt = closeness(tilt, 10);
    if (Math.abs(tilt) > TILT_TOLERANCE) {
      hints.push(
        tilt > 0
          ? { direction: 'ccw', text: 'Rotate camera left to level' }
          : { direction: 'cw', text: 'Rotate camera right to level' },
      );
    }
  }

  if (analysis.horizon.confidence >= MIN_HORIZON_CONFIDENCE) {
    const target = nearest(analysis.horizon.y, genre.horizonTargets);
    const err = analysis.horizon.y - target;
    parts.horizon = closeness(err, 0.25);
    if (Math.abs(err) > POSITION_TOLERANCE) {
      // Horizon above its line → tilt up, which moves the horizon down in the frame.
      hints.push(
        err < 0
          ? { direction: 'up', text: 'Tilt camera up' }
          : { direction: 'down', text: 'Tilt camera down' },
      );
    }
  }

  if (genre.sunTargets && analysis.sun.found) {
    const target = nearest(analysis.sun.x, genre.sunTargets);
    const err = analysis.sun.x - target;
    parts.sun = closeness(err, 0.25);
    if (Math.abs(err) > POSITION_TOLERANCE) {
      // Sun right of its line → pan right, which moves the sun left in the frame.
      hints.push(
        err > 0
          ? { direction: 'right', text: 'Pan camera right' }
          : { direction: 'left', text: 'Pan camera left' },
      );
    }
  }

  const expErr = analysis.mean - genre.exposureTarget;
  parts.exposure = closeness(expErr, 0.35);
  let evDelta = 0;
  if (Math.abs(expErr) > EXPOSURE_TOLERANCE || analysis.clipHigh > 0.2) {
    evDelta = expErr > 0 || analysis.clipHigh > 0.2 ? -1 : 1;
    hints.push({
      direction: 'exposure',
      text: evDelta < 0 ? 'Decrease exposure' : 'Increase exposure',
    });
  }

  // Weighted average over the parts we could measure.
  let total = 0;
  let weight = 0;
  for (const [key, value] of Object.entries(parts)) {
    const w = genre.weights[key] ?? 0;
    total += w * value;
    weight += w;
  }
  const measuredHorizon = parts.horizon != null;
  const score = weight > 0 && measuredHorizon ? total / weight : 0;

  let primary = hints[0];
  if (!primary) {
    primary = measuredHorizon
      ? { direction: 'ok', text: 'Hold steady' }
      : { direction: 'wait', text: 'Point the camera at the horizon' };
  }

  return { primary, hints, score, evDelta };
}
