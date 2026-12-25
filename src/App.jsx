import { useCallback, useEffect, useRef, useState } from 'react';
import { useCamera } from './hooks/useCamera.js';
import { useDeviceTilt } from './hooks/useDeviceTilt.js';
import { useAutoCapture } from './hooks/useAutoCapture.js';
import { useBackButton } from './hooks/useBackButton.js';
import { usePeople } from './hooks/usePeople.js';
import { useVoice } from './hooks/useVoice.js';
import { useSettings } from './hooks/useSettings.js';
import { analyzeFrame, measureRegion, skinBox } from './lib/analyze.js';
import { assessOffThread, captureBurst, cropForQuality, gradeOffThread, gradeOnCpu } from './lib/capture.js';
import { assessQuality, createQualityTracker, QUALITY_TEXT } from './lib/quality.js';
import { burstSize } from './lib/shake.js';
import { useShake } from './hooks/useShake.js';
import { useListen } from './hooks/useListen.js';
import { parseCommand, soundsLikeEcho } from './lib/commands.js';
import { createEarlyCommands, isOwnVoice } from './lib/early-command.js';
import { speakable } from './lib/voice-pick.js';
import { useAssistant } from './hooks/useAssistant.js';
import { createHumanCoach } from './lib/humanize.js';
import { answerFor, ANSWERS } from './lib/assistant.js';
import { DONE } from './lib/assistant-lines.js';
import { ASK_LINE, CONTROL_LINES, createAcks, MISSED_LINE, modeLabel, modeLine, modeOf, modePatch, STEADY_OFF_LINE, STEADY_ON_LINE } from './lib/modes.js';
import { useMotionBlur } from './hooks/useMotionBlur.js';
import { dayPart } from './lib/chat.js';
import { fresh } from './lib/fresh.js';
import { friendLines } from './lib/friend.js';
import { IDEAS, pickIdea, poseLines } from './lib/pose-talk.js';
import { viewLines } from './lib/view-talk.js';
import { usePoseSession } from './hooks/usePoseSession.js';
import ModePicker from './components/ModePicker.jsx';
import { BURST_FRAMES, BURST_GAP_MS, pickBest, sharpness } from './lib/burst.js';
import { createHintStabilizer } from './lib/coach.js';
import { createPersonGate, gateGuidance, summarizePeople } from './lib/person.js';
import { createSubjectLock, poseForFace } from './lib/subject.js';
import { makeSignature } from './lib/signature.js';

import { createEnroller } from './lib/enrol.js';
import { LEARNED_LINE } from './lib/voice-lines.js';
import { buildFeatures, createCameraStabilityMeter, createMotionMeter, createSmileMeter, createSmoother } from './lib/features.js';
import { orientationOf, resolveShot } from './lib/shots.js';
import { evaluatePortrait } from './lib/framing.js';
import { createPlacement, createSetupCoach, createSteadySensor, MOVING_TEXT, STEADY_LINE } from './lib/placed.js';
import { shotProof } from './lib/proof.js';
import { colorStats, classifyScene, sceneParams, createSceneTracker } from './lib/scene.js';
import { buildLut, gradeParams } from './lib/grade.js';
import { applyLut } from './lib/lut-apply.js';
import { createGradeRenderer } from './lib/gl-grade.js';
import { openGallery } from './lib/gallery-db.js';
import { haptic } from './lib/haptics.js';
import Intro from './components/Intro.jsx';
import GridOverlay from './components/GridOverlay.jsx';
import HintArrows from './components/HintBanner.jsx';
import CameraTop from './components/CameraTop.jsx';
import Instruction from './components/Instruction.jsx';
import LookStrip from './components/LookStrip.jsx';
import ShutterRow from './components/ShutterRow.jsx';
import SettingsSheet from './components/SettingsSheet.jsx';
import Viewer from './components/Viewer.jsx';
import AssistantState from './components/AssistantState.jsx';
import { usePageVisible } from './hooks/usePageVisible.js';

const ANALYSIS_WIDTH = 160;
const ANALYSIS_INTERVAL_MS = 100;
const LAST_PHOTO_MS = 600_000; // "how was that one" means a photo of the last ten minutes
const SENTENCE_GAP_MS = 1200;
const FINAL_GAP_MS = 2500; // the browser takes about a second to settle on the final text
const EXPOSURE_STEP_MS = 400;
const STEADY_PAUSE_MS = 2500;
const STEADY_REPEAT_MS = 8000;
const EXPOSURE_SETTLE_MS = 300;
const LUT_SIZE = 33;
const LUT_REBUILD_MS = 400;
const WB_DRIFT = 0.02;
const QUALITY_EVERY_MS = 300;
const QUALITY_BLOCK_MS = 4000;
const REFOCUS_EVERY_MS = 3000;
const SHAKE_TEXT = 'Hold the phone steady';
const SUBJECT_STILL_TEXT = 'Hold still for a moment';
const SELF_HEARING_MS = 1200;
const USER_QUIET_MS = 4000; // nothing unasked for this long after the user or a reply

// From a full photo, or from the live video.
function bitmapCanvas(bitmap, gain = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.videoWidth || bitmap.width;
  canvas.height = bitmap.videoHeight || bitmap.height;
  const ctx = canvas.getContext('2d');
  if (gain !== 1) ctx.filter = `brightness(${gain})`;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return canvas;
}

function detectedPersonBox(pose, faceBox) {
  const points = pose?.filter((p) => (p.visibility ?? 0) >= 0.35 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) ?? [];
  if (points.length < 4) return faceBox;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

const ANSWER_QUIET_MS = 5000;

export default function App() {
  const camera = useCamera();
  const { tilt, orientation: orientationRef, needsPermission, requestPermission } = useDeviceTilt();
  const pageVisible = usePageVisible();
  const [settings, update] = useSettings();

  const [people, setPeople] = useState(null);
  const [guidance, setGuidance] = useState(null);
  const [scene, setScene] = useState({ kind: null, look: 'natural' });
  const [photos, setPhotos] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const viewerDelete = useRef(null);
  const [flash, setFlash] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [gpu, setGpu] = useState(true);
  const [learning, setLearning] = useState(0);
  const [following, setFollowing] = useState(false);
  const forgetRef = useRef(false);

  const live = camera.status === 'live';
  const running = live && !camera.paused;
  const closeTop = useRef(null);
  closeTop.current = () => {
    if (viewing != null) setViewing(null);
    else if (sheetOpen) setSheetOpen(false);
    else if (pickerOpen) setPickerOpen(false);
    else if (live) {
      camera.stop();
      return false;
    } else return null;
    return true;
  };
  useBackButton(live, closeTop);
  const selfie = camera.facing === 'user';
  const detector = usePeople(live && settings.cameraMode === 'auto', { preload: settings.cameraMode === 'auto' });
  const voice = useVoice(settings.voice, settings.voiceName);
  const speaking = useRef({ count: 0, until: 0, endedAt: -Infinity, text: '' });
  const voiceSay = voice.say;
  const utter = useCallback(
    async (text) => {
      speaking.current.count++;
      speaking.current.lineAt = performance.now();
      speaking.current.text = speakable(text);
      try {
        return await voiceSay(text);
      } finally {
        speaking.current.count--;
        speaking.current.endedAt = performance.now();
        speaking.current.until = speaking.current.endedAt + SELF_HEARING_MS;
      }
    },
    [voiceSay],
  );
  const heardAt = useRef(-Infinity);
  // `say` answers the user. `coachSay` is for what nobody asked for, and keeps out of the way
  // while the user talks, while an answer is on its way or playing, and for a while after.
  const answering = useRef({ count: 0, endedAt: -Infinity, turn: 0 });
  const say = useCallback(
    async (text) => {
      const a = answering.current;
      a.count++;
      a.turn++;
      try {
        return await utter(fresh(text));
      } finally {
        a.count--;
        a.endedAt = performance.now();
      }
    },
    [utter],
  );
  const quiet = useCallback(() => {
    const now = performance.now();
    const a = answering.current;
    return a.count > 0 || now - a.endedAt < USER_QUIET_MS || now - heardAt.current < USER_QUIET_MS || latest.current.assistantThinking === true;
  }, []);
  const coachSay = useCallback((text) => (quiet() ? Promise.resolve() : utter(text)), [quiet, utter]);
  const shakeRef = useShake(live);
  const qualityModel = useRef(null);
  const detectorReady = detector.status === 'ready';
  const { warm: warmVoice } = voice;
  useEffect(() => {
    if (detectorReady || settings.cameraMode === 'manual') warmVoice();
  }, [detectorReady, settings.cameraMode, settings.voiceName, warmVoice]);
  useEffect(() => {
    if (!live || qualityModel.current || (!detectorReady && settings.cameraMode !== 'manual')) return;
    import('./lib/quality-model.json')
      .then((m) => {
        qualityModel.current = m.default ?? m;
      })
      .catch(() => {});
  }, [live, detectorReady, settings.cameraMode]);
  const manual = settings.cameraMode === 'manual';
  const manualRef = useRef(manual);
  manualRef.current = manual;
  const look = !manual && settings.autoLook ? scene.look : settings.look;

  useEffect(() => {
    if (!manual) return;
    setGuidance(null);
    setPeople(null);
    setLearning(0);
    setFollowing(false);
    liveFace.current = { faceBox: null, blink: null, smile: null, pose: null };
    voice.stop();
  }, [manual, voice.stop]);

  const liveFace = useRef({ faceBox: null, blink: null, smile: null, pose: null });
  const liveQuality = useRef(null);
  const pendingTap = useRef(null);

  const previewRef = useRef(null);
  const renderers = useRef(null);
  const lutRef = useRef(null);
  const wbRef = useRef({ r: 1, g: 1, b: 1 });
  const liftRef = useRef(0.03);
  const lastLut = useRef({ at: 0, look: null, wb: null, lift: null });

  const rebuildLut = useCallback((nextLook, now = performance.now()) => {
    const wb = wbRef.current;
    const lift = liftRef.current;
    const prev = lastLut.current;
    const drift = prev.wb ? Math.max(Math.abs(prev.wb.r - wb.r), Math.abs(prev.wb.b - wb.b)) : Infinity;
    const changed = prev.look !== nextLook || prev.lift !== lift;
    if (!changed && (drift < WB_DRIFT || now - prev.at < LUT_REBUILD_MS)) return;
    const lut = buildLut(gradeParams({ look: nextLook, wb, lift }), LUT_SIZE);
    lutRef.current = lut;
    renderers.current?.preview.setLut(lut, LUT_SIZE);
    renderers.current?.photo.setLut(lut, LUT_SIZE);
    lastLut.current = { at: now, look: nextLook, wb: { ...wb }, lift };
  }, []);

  useEffect(() => {
    if (!previewRef.current || renderers.current) return;
    const preview = createGradeRenderer(previewRef.current);
    const photo = createGradeRenderer(document.createElement('canvas'));
    renderers.current = { preview, photo };
    setGpu(preview.supported && photo.supported);
    lastLut.current = { at: 0, look: null, wb: null, lift: null };
    rebuildLut(look);
  }, [rebuildLut, look]);

  useEffect(() => rebuildLut(look), [look, rebuildLut]);

  useEffect(() => {
    if (!running || !gpu) return undefined;
    const video = camera.videoRef.current;
    let raf;
    // Draw once per camera frame, not once per screen refresh. The frame callback runs before the
    // animation frame of the same refresh, so nothing is shown later for it. Where it is missing
    // or silent, every refresh draws as before.
    let arrived = 0;
    let drawn = -1;
    let lastArrival = -Infinity;
    let frameCall;
    const onFrame = (now) => {
      arrived++;
      lastArrival = now;
      frameCall = video.requestVideoFrameCallback(onFrame);
    };
    frameCall = video.requestVideoFrameCallback?.(onFrame);
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      if (arrived === drawn && now - lastArrival < 100) return;
      // Read from refs: the mirroring must change on the very frame the new camera shows,
      // and until then the last picture stays as it was.
      if (camera.freshRef.current && video.readyState >= 2 && renderers.current?.preview.draw(video, { mirror: camera.shownRef.current === 'user' })) drawn = arrived;
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      if (frameCall != null) video.cancelVideoFrameCallback?.(frameCall);
    };
  }, [running, gpu, camera.videoRef, camera.freshRef, camera.shownRef]);

  // The camera is turning: forget what was seen through the other one.
  useEffect(() => {
    if (!camera.turning) return;
    setGuidance(null);
    setPeople(null);
    liveFace.current = { faceBox: null, blink: null, smile: null, pose: null };
    liveQuality.current = null;
    pendingTap.current = null;
  }, [camera.turning]);

  const lastEvChange = useRef(0);
  useEffect(() => {
    lastEvChange.current = performance.now();
  }, [camera.exposure.value]);

  const latest = useRef({});
  latest.current = {
    tilt,
    viewing,
    shotId: settings.shotId,
    gain: camera.softGain,
    score: guidance?.score ?? 0,
    detectorStatus: detector.status,
    detect: detector.detect,
    resetDetector: detector.reset,
    say: coachSay,
    refocus: camera.refocus,
    steady: settings.steady,
    guidance,
    hold: pickerOpen,
    selfie,
    look,
    scene,
    expression: settings.expression,
    cameraSetup: settings.cameraSetup,
    // What an early command may change, kept so it can be put back if it was no command after all.
    snapshot: () => ({ ev: camera.exposure.value, patch: { look: settings.look, autoLook: settings.autoLook, grid: settings.grid, cameraSetup: settings.cameraSetup, shotId: settings.shotId }, held: evHeld.current }),
  };

  useEffect(() => {
    if (!running || camera.turning || settings.cameraMode === 'manual') return undefined;
    latest.current.resetDetector?.();
    const video = camera.videoRef.current;
    const w = ANALYSIS_WIDTH;
    const h = Math.max(1, Math.round((w * (video.videoHeight || 9)) / (video.videoWidth || 16)));
    const orientation = orientationOf(video.videoWidth || 16, video.videoHeight || 9);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const personGate = createPersonGate();
    const smooth = createSmoother();
    const motionMeter = createMotionMeter();
    const cameraStability = createCameraStabilityMeter({ stableMs: 3000, pixelDelta: 10, stillFraction: 0.92 });
    const steadySensor = createSteadySensor();
    const placement = createPlacement();
    const setupCoach = createSetupCoach();
    let standOptions = { swapSide: false, acceptSetup: false };
    let lastSteadyAt = -Infinity;
    let steadyPauseUntil = 0;
    const smileMeter = createSmileMeter();
    const stabilize = createHintStabilizer();
    const speech = createHumanCoach();
    const sceneTrack = createSceneTracker();
    let framed; // which checks were fine last time, for framing's hysteresis
    const lock = createSubjectLock();
    const enroller = createEnroller();
    setFollowing(false);
    setLearning(0);
    let wasLearning = false;
    let quietUntil = 0;
    let smilePromptAt = null;
    let smilePromptDone = false;
    let lastFace = null;
    const qCanvas = document.createElement('canvas');
    const qualityTrack = createQualityTracker();
    let lastQualityAt = -Infinity;
    let scoring = false;
    let qualityLabel = null;
    let qualityBlockSince = null;
    let lastRefocusAt = -Infinity;
    liveQuality.current = null;
    const publish = (g, t) => {
      const primary = stabilize(g.primary, t);
      const sp = speaking.current;
      const words =
        t >= quietUntil && !quiet() && !latest.current.hold && !latest.current.motionMode && !latest.current.posing && !latest.current.assistantThinking && t - (latest.current.answeredAt?.current ?? -Infinity) > ANSWER_QUIET_MS && !steadySensor.settling()
          ? speech(primary, { t, score: g.score ?? 0, busy: sp.count > 0, endedAt: sp.endedAt })
          : null;
      if (words) {
        const speaking = latest.current.say(words);
        if (words === 'Lovely. Now smile') {
          smilePromptDone = false;
          Promise.resolve(speaking).then(() => {
            smilePromptDone = true;
          });
        }
      }
      setGuidance({ ...g, primary });
    };

    const placeUpdate = (imageStable, t) => {
      const sensor = steadySensor(orientationRef.current, t);
      const { phase, justPlaced } = placement({ sensor, image: imageStable, setup: latest.current.cameraSetup }, t);
      if (phase !== 'placed' || justPlaced) {
        setupCoach.reset();
        standOptions = { swapSide: false, acceptSetup: false };
      }
      if (justPlaced && t - lastSteadyAt >= STEADY_REPEAT_MS) {
        lastSteadyAt = t;
        steadyPauseUntil = t + STEADY_PAUSE_MS;
        quietUntil = steadyPauseUntil;
        latest.current.say(STEADY_LINE);
      }
      return phase;
    };

    let raf;
    let last = 0;
    let waiting = false;
    let stopped = false;
    let confirming = false; // someone new: the looks that confirm it follow each other at once
    const analyse = async (t) => {
      const { gain, tilt: roll, shotId, detectorStatus, detect, selfie: mirrored, expression } = latest.current;
      ctx.drawImage(video, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      const raw = detectorStatus === 'ready' ? await detect(video, t) : null;
      // The camera changed while it was looking, or it could not look: keep what we had.
      if (stopped || (detectorStatus === 'ready' && !raw)) return;
      let found = null;
      if (raw) {
        const { faces: boxes } = summarizePeople(raw.face, raw.pose, { faceIndex: null, poseIndex: null });
        latest.current.people = boxes.length;
        const faces = boxes.map((f, i) => ({ ...f, signature: makeSignature(pixels, f.box, raw.face.faceLandmarks[i]) }));
        if (forgetRef.current) {
          forgetRef.current = false;
          lock.clearTarget();
        }
        if (!mirrored) {
          const e = enroller.update(faces, t);
          if (e.state === 'learning' || wasLearning) setLearning(e.state === 'learning' ? e.progress : 0);
          wasLearning = e.state === 'learning';
          if (e.state === 'done') {
            lock.setTarget(e.signature);
            setFollowing(true);
            haptic('success');
            latest.current.say(LEARNED_LINE);
            quietUntil = t + 2500;
          }
          if (e.state === 'learning') {
            liveFace.current = { faceBox: null, blink: null, smile: null, pose: null };
            publish(
              {
                primary: { direction: 'wait', text: 'Hold still. Learning who to follow' },
                hints: [],
                score: 0,
                evDelta: 0,
                ready: false,
                person: true,
                guides: { targetX: null },
              },
              t,
            );
            return;
          }
        }
        if (pendingTap.current) {
          lock.tap(pendingTap.current, faces);
          pendingTap.current = null;
        }
        const faceIndex = lock.update(faces, t);
        const subjectBox = faceIndex != null ? faces[faceIndex].box : lock.box;
        const poseIndex = poseForFace(raw.pose?.landmarks ?? [], subjectBox);
        found = { ...summarizePeople(raw.face, raw.pose, { faceIndex, poseIndex }), locked: lock.manual };
      }
      const active = personGate(found?.isPerson ?? false);
      confirming = !active && found?.isPerson === true;

      let features = null;
      let faceMeter = null;
      if (active) {
        features = smooth(buildFeatures({ face: found?.faceLandmarks, blendshapes: found?.blendshapes, pose: found?.pose }));
        const skin = skinBox(features);
        faceMeter = skin ? measureRegion(pixels, skin, { gain }) : null;
        lastFace = features.faceBox ?? lastFace;
      }

      const stats = colorStats(pixels, active ? lastFace : null);
      const kind = sceneTrack(classifyScene(stats, faceMeter), t);
      if (kind === 'lowlight') camera.slowForDark();
      const sp = sceneParams(kind, stats);
      const k = 0.15;
      wbRef.current = {
        r: wbRef.current.r + (sp.wb.r - wbRef.current.r) * k,
        g: wbRef.current.g + (sp.wb.g - wbRef.current.g) * k,
        b: wbRef.current.b + (sp.wb.b - wbRef.current.b) * k,
      };
      liftRef.current = sp.lift;
      if (latest.current.scene.kind !== kind || latest.current.scene.look !== sp.look) setScene({ kind, look: sp.look });
      rebuildLut(latest.current.look);

      if (!active) {
        smooth(null);
        motionMeter(null, t);
        placeUpdate(cameraStability(pixels, null, t), t);
        liveFace.current = { faceBox: null, blink: null, smile: null, pose: null };
        setPeople(null);
        // Someone is there and the gate is only confirming it: do not say the opposite meanwhile.
        if (!found?.isPerson) publish(gateGuidance(null, { active, status: detectorStatus }), t);
        return;
      }

      const phase = placeUpdate(cameraStability(pixels, detectedPersonBox(found?.pose, features?.faceBox), t), t);
      const standMode = phase === 'placed';

      const result = evaluatePortrait({
        features,
        shot: resolveShot(shotId, features, orientation),
        orientation,
        tilt: roll,
        faceMeter,
        frame: analyzeFrame(pixels, { gain }),
        motion: motionMeter(features.eyes, t),
        exposureSettled: performance.now() - lastEvChange.current > EXPOSURE_SETTLE_MS,
        mode: standMode ? 'stand' : mirrored ? 'selfie' : 'rear',
        stand: standOptions,
        was: framed,
      });
      framed = result.state;
      result.standMode = standMode;
      // Scored off the main thread and never queued: while one is out, no other is taken.
      if (qualityModel.current && features.faceBox && !scoring && t - lastQualityAt >= QUALITY_EVERY_MS) {
        lastQualityAt = t;
        const asked = features.faceBox;
        const img = cropForQuality(video, asked, qCanvas);
        const read = (q) => {
          scoring = false;
          // Too late: the camera changed, or the reading belongs to someone else.
          const now = liveFace.current.faceBox;
          if (stopped || (q && (!now || Math.abs(now.x + now.w / 2 - asked.x - asked.w / 2) > asked.w / 2))) return;
          qualityLabel = qualityTrack(q);
          liveQuality.current = q ? { ...q, persistent: qualityLabel } : null;
        };
        if (img) {
          scoring = true;
          const model = qualityModel.current;
          assessOffThread(img)
            .catch(() => assessQuality(model, img))
            .then(read)
            .catch(() => (scoring = false));
        } else read(null);
      }
      const shaking = !standMode && shakeRef.current?.shaking === true;
      const blockMs = latest.current.steady ? QUALITY_BLOCK_MS * 2 : QUALITY_BLOCK_MS;
      const blurBlock = shaking ? 'shake' : qualityLabel === 'motion' ? (standMode ? 'subject' : 'motion') : qualityLabel === 'defocus' ? 'defocus' : null;
      if (blurBlock && result.ready) {
        if (qualityBlockSince == null) qualityBlockSince = t;
        if (t - qualityBlockSince < blockMs) {
          result.ready = false;
          result.primary = {
            direction: blurBlock === 'defocus' ? 'focus' : 'steady',
            text: blurBlock === 'defocus' ? QUALITY_TEXT.defocus.live : blurBlock === 'subject' ? SUBJECT_STILL_TEXT : SHAKE_TEXT,
          };
        }
        if (blurBlock === 'defocus' && t - lastRefocusAt >= REFOCUS_EVERY_MS) {
          lastRefocusAt = t;
          const b = features.faceBox;
          latest.current.refocus?.({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
        }
      } else qualityBlockSince = null;
      result.advice = qualityLabel === 'haze' || qualityLabel === 'noise' ? QUALITY_TEXT[qualityLabel].live : null;
      if (standMode) standOptions = setupCoach.update(t >= quietUntil ? result.hints : [], t);
      if (phase === 'moving' || (standMode && t < steadyPauseUntil)) {
        result.ready = false;
        result.hints = [];
        result.primary = { direction: 'wait', text: phase === 'moving' ? MOVING_TEXT : STEADY_LINE };
      }
      if (expression === 'smile' && result.ready) {
        if (smilePromptAt == null) smilePromptAt = t;
        const smile = smileMeter(features.smile, t);
        if ((!smile.smiling || !smilePromptDone) && t - smilePromptAt < 3000) {
          result.ready = false;
          result.primary = { direction: 'prompt', text: 'Lovely. Now smile' };
        }
      } else {
        smilePromptAt = null;
        smilePromptDone = false;
        smileMeter(null, t);
      }
      liveFace.current = { faceBox: features.faceBox, blink: features.blink, smile: features.smile, yaw: features.yaw, roll: features.roll, pose: found?.pose ?? null };
      setPeople(found ? { ...found, features } : null);
      publish(gateGuidance(result, { active, status: detectorStatus }), t);
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (waiting || (!confirming && t - last < ANALYSIS_INTERVAL_MS) || video.readyState < 2) return;
      last = t;
      waiting = true;
      analyse(t).finally(() => {
        waiting = false;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
  }, [running, camera.turning, settings.cameraMode, camera.videoRef, camera.facing, rebuildLut, orientationRef]);

  const lastAdjust = useRef(0);
  const { exposure, setEv } = camera;
  // The camera the user set the brightness of. Automatic light leaves it alone until the camera turns.
  const evHeld = useRef(null);
  const stepBrightness = useCallback(
    (dir) => {
      evHeld.current = camera.wantedFacing();
      return camera.stepEv(dir);
    },
    [camera.stepEv, camera.wantedFacing],
  );
  useEffect(() => {
    if (!live || evHeld.current !== camera.facing) evHeld.current = null;
  }, [live, camera.facing]);
  useEffect(() => {
    evHeld.current = null;
  }, [settings.autoExposure]);
  useEffect(() => {
    if (evHeld.current || manual || !settings.autoExposure || !guidance || guidance.evDelta === 0) return;
    const now = performance.now();
    if (now - lastAdjust.current < EXPOSURE_STEP_MS) return;
    lastAdjust.current = now;
    setEv(exposure.value + Math.sign(guidance.evDelta) * exposure.step);
  }, [guidance, settings.autoExposure, manual]);

  const wasOk = useRef(false);
  useEffect(() => {
    const ok = guidance?.primary?.direction === 'ok';
    if (ok && !wasOk.current) haptic('tap');
    wasOk.current = ok;
  }, [guidance]);

  const gallery = useRef(null);
  useEffect(() => {
    let cancelled = false;
    openGallery().then(async (g) => {
      gallery.current = g;
      const list = await g.list();
      if (!cancelled) setPhotos(list.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) })));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const removePhoto = useCallback(async (id) => {
    await gallery.current?.remove(id);
    setPhotos((prev) => {
      prev.filter((p) => p.id === id).forEach((p) => URL.revokeObjectURL(p.url));
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  const busy = useRef(false);
  const moreToCome = useRef(false); // "take three photos": the next one follows
  const takePhoto = useCallback(async (opts) => {
    if (opts?.patient) {
      // Asked by voice: the photo matters more than an open list or sheet.
      setPickerOpen(false);
      setSheetOpen(false);
    }
    const given = opts?.canvas instanceof HTMLCanvasElement ? opts.canvas : null;
    moreToCome.current = opts?.more === true;
    // Asked by voice while the camera turns: take it as soon as the new picture is there.
    for (let i = 0; opts?.patient && !camera.freshRef.current && i < 20; i++) await new Promise((r) => setTimeout(r, 100));
    const video = camera.videoRef.current;
    if (busy.current) return undefined; // the photo before it is still being taken
    if (!video || video.readyState < 2 || (!given && !camera.freshRef.current)) return false;
    busy.current = true;
    // Answer the tap at once; the frames are still being taken and saved.
    setShooting(true);
    setFlash(true);
    setTimeout(() => setFlash(false), 180);
    const shotLut = lutRef.current;
    const mirror = camera.shownRef.current === 'user'; // as it was at the tap: the camera may turn during the burst
    const meta = { look: latest.current.look, scene: latest.current.scene.kind, score: latest.current.score };
    const atTapGuidance = latest.current.guidance;
    const model = qualityModel.current;
    const lq = liveQuality.current;
    const frames = given ? 1 : burstSize({ shaking: latest.current.steady || shakeRef.current?.shaking === true || lq?.persistent === 'motion', dark: lq?.persistent === 'noise' }, BURST_FRAMES);
    try {
      // A full photo can fail or never come, and by then the camera may have turned or stopped.
      // So the picture at the moment of the tap is kept, and used instead.
      const full = !given && manualRef.current && camera.canFullPhoto;
      const atTap = full ? bitmapCanvas(video, latest.current.gain) : null;
      const fullBlob = full ? await camera.takeFullPhoto() : null;
      const fullBitmap = fullBlob ? await createImageBitmap(fullBlob).catch(() => null) : null;
      if (given) meta.effect = 'motion-blur';
      const shot = given
        ? { canvas: given, quality: null }
        : fullBitmap
        ? { canvas: bitmapCanvas(fullBitmap, latest.current.gain), quality: null, full: true }
        : atTap
        ? { canvas: atTap, quality: null }
        : await captureBurst(video, {
        gain: latest.current.gain,
        frames,
        assess: model ? (img) => assessOffThread(img).catch(() => assessQuality(model, img)) : undefined,
        gapMs: BURST_GAP_MS,
        getState: () => liveFace.current,
        isLive: () => camera.freshRef.current,
        sharpness,
        pickBest: (list) => pickBest(list, undefined, latest.current.expression),
      });
      const { canvas } = shot;
      if (shot.quality) meta.quality = { label: shot.quality.label, confidence: Math.round(shot.quality.confidence * 100) / 100 };
      if (shot.full) meta.full = true;
      if (!given) meta.proof = shotProof(atTapGuidance, shot.burst && { ...shot.burst, smile: latest.current.expression === 'smile' });
      const onCpu = () => gradeOnCpu(canvas, { lut: shotLut, size: LUT_SIZE, mirror, applyLut });
      // Off the main thread first; then this thread's GPU; then plain pixels.
      const here = () => {
        const photoR = renderers.current?.photo;
        if (!photoR?.supported || !shotLut) return onCpu();
        photoR.setLut(shotLut, LUT_SIZE);
        const done = photoR.toBlob(canvas, { mirror }).catch(onCpu);
        if (lutRef.current !== shotLut) photoR.setLut(lutRef.current, LUT_SIZE);
        return done;
      };
      const blob = shotLut ? await gradeOffThread(canvas, { lut: shotLut, size: LUT_SIZE, mirror }).catch(here) : await here();
      canvas.close?.();
      // A full or blocked storage must not lose the photo: it stays in the roll for this visit.
      const saved = (await gallery.current?.add(blob, meta).catch(() => null)) ?? { id: String(Date.now()), blob, createdAt: Date.now(), ...meta };
      photosNow.current++;
      setPhotos((prev) => [{ ...saved, url: URL.createObjectURL(blob) }, ...prev].slice(0, 60));
      haptic('success');
      return true;
    } catch (err) {
      console.warn('[photo] not saved', err);
      return false;
    } finally {
      busy.current = false;
      setShooting(false);
    }
  }, [camera.videoRef, camera.freshRef, camera.shownRef, camera.canFullPhoto, camera.takeFullPhoto, shakeRef]);

  const switchCamera = useCallback(async () => {
    haptic('tap');
    await camera.switchFacing();
  }, [camera]);
  useEffect(() => {
    if (live && camera.facing !== settings.facing) update({ facing: camera.facing });
  }, [live, camera.facing]);

  const setFacing = useCallback(
    async (facing) => {
      if (camera.wantedFacing() === facing) return;
      haptic('tap');
      await camera.request(facing);
    },
    [camera],
  );

  const applyMode = useCallback(
    async (id, { silent = false, facing = null } = {}) => {
      const m = modePatch(id);
      if (!m) return;
      setPickerOpen(false);
      update(m.patch);
      const want = m.facing ?? facing;
      const turning = want && want !== camera.wantedFacing() ? camera.request(want) : null;
      await Promise.all([turning, silent ? null : say(modeLine(id))]);
    },
    [camera, update, say],
  );

  // Switched on by word: the first thing it says is that it is back.
  const voiceAsked = useRef(false);
  const setVoice = useCallback(
    (on) => {
      if (on && settings.voice) return say(DONE);
      voiceAsked.current = on;
      return update({ voice: on });
    },
    [settings.voice, say, update],
  );
  useEffect(() => {
    if (settings.voice && voiceAsked.current) say(DONE);
    voiceAsked.current = false;
  }, [settings.voice, say]);
  const stopGuiding = useCallback(() => {
    latest.current.stopPose?.();
    update({ voice: false });
  }, [update]);

  const photosNow = useRef(0); // taken since the camera was opened
  const talkTurn = useRef(Math.floor(Math.random() * 6)); // not the same first answer every day
  const acks = useRef(null);
  acks.current ??= createAcks();
  const lastPhoto = photos[0];
  const whatISee = useCallback(() => {
    const g = latest.current.guidance;
    const q = liveQuality.current?.persistent;
    return {
      face: Boolean(liveFace.current.faceBox),
      ready: g?.ready === true,
      score: g?.score ?? 0,
      hint: g?.ready || ['wait', 'noperson', 'ok'].includes(g?.primary?.direction) ? null : g?.primary?.text ?? null,
      hints: g?.hints ?? [],
      light: latest.current.scene?.kind,
      shaking: shakeRef.current?.shaking === true,
      quality: q && q !== 'sharp' ? q : null,
      motionMode: latest.current.motionMode,
      facing: camera.wantedFacing(),
      last: lastPhoto && Date.now() - lastPhoto.createdAt < LAST_PHOTO_MS ? { label: lastPhoto.quality?.label ?? null } : null,
    };
  }, [camera.wantedFacing, lastPhoto, shakeRef]);
  const sayAll = useCallback(
    async (lines) => {
      for (const line of lines) {
        const turn = answering.current.turn + 1;
        await say(line);
        // Something newer was said, or the user cut in: the rest of this answer is stale.
        if (answering.current.turn !== turn || performance.now() - heardAt.current < 300) return;
      }
    },
    [say],
  );
  const localCommand = useCallback(
    (cmd, { silent = false } = {}) => {
      // The change happens first; the words only follow it and never pile up.
      const tell = (line) => (silent ? undefined : say(line));
      const ack = (kind) => {
        const line = silent ? null : acks.current(kind, performance.now());
        return line ? say(line) : undefined;
      };
      const g = latest.current.guidance;
      if (cmd.action === 'back') {
        if (latest.current.viewing != null) setViewing(null);
        else if (sheetOpen) setSheetOpen(false);
        else if (pickerOpen) setPickerOpen(false);
        return undefined;
      }
      if (cmd.action === 'settings') return latest.current.viewing != null ? undefined : (setPickerOpen(false), setSheetOpen(true));
      if (cmd.action === 'close') return latest.current.viewing != null ? setViewing(null) : camera.stop();
      if (cmd.action === 'photos') {
        if (cmd.value === 'delete') return latest.current.viewing != null ? viewerDelete.current?.remove() : undefined;
        if (photos.length) return setViewing(0);
        return tell(CONTROL_LINES.noPhotos);
      }
      if (latest.current.viewing != null) return undefined;
      if (cmd.action === 'mode') return applyMode(cmd.value, { facing: cmd.facing, silent });
      if (cmd.action === 'shoot') return takePhoto({ patient: true });
      if (cmd.action === 'switch') return switchCamera();
      if (cmd.action === 'menu') {
        setPickerOpen(true);
        return tell(ASK_LINE);
      }
      if (cmd.action === 'steady') {
        update({ steady: cmd.value });
        return tell(cmd.value ? STEADY_ON_LINE : STEADY_OFF_LINE);
      }
      if (cmd.action === 'hush') return undefined;
      if (cmd.action === 'pose') {
        if (!cmd.value) {
          latest.current.stopPose?.();
          update({ poseIdeas: false });
          return tell(CONTROL_LINES.posesOff);
        }
        update({ poseIdeas: true });
        return silent ? undefined : latest.current.talkPose({ ask: 'idea', about: cmd.about });
      }
      if (cmd.action === 'voice') return setVoice(cmd.value);
      if (cmd.action === 'ev') {
        if (!stepBrightness(cmd.value)) {
          // Said once, not for every further "brighter".
          return acks.current(`limit${cmd.value}`, performance.now()) ? tell(cmd.value > 0 ? CONTROL_LINES.brightest : CONTROL_LINES.darkest) : undefined;
        }
        return ack(`ev${cmd.value}`);
      }
      if (cmd.action === 'look') {
        update({ autoLook: false, look: cmd.value });
        return ack(`look:${cmd.value}`);
      }
      if (cmd.action === 'option') {
        if (cmd.name === 'grid') {
          update({ grid: cmd.value ? 'thirds' : 'off' });
          return ack(`grid:${cmd.value}`);
        }
        if (cmd.name === 'autoCapture') {
          update({ autoCapture: cmd.value });
          return tell(cmd.value ? CONTROL_LINES.autoOn : CONTROL_LINES.autoOff);
        }
        if (cmd.name === 'assistant') {
          update({ assistant: cmd.value });
          return tell(cmd.value ? CONTROL_LINES.assistantOn : CONTROL_LINES.assistantOff);
        }
      }
      if (cmd.action === 'listen') return update({ handsFree: false });
      if (cmd.action === 'ask' && (cmd.value === 'check' || cmd.value === 'move')) {
        return silent ? undefined : sayAll(viewLines(whatISee(), talkTurn.current++));
      }
      if (cmd.action === 'ask') {
        if (cmd.value === 'smile') update({ expression: 'smile' });
        return say(
          answerFor(cmd.value, {
            face: Boolean(liveFace.current.faceBox),
            shaking: shakeRef.current?.shaking === true,
            quality: liveQuality.current?.persistent ?? null,
            scene: latest.current.scene?.kind,
            ready: g?.ready === true,
            hint: g?.primary?.text,
          }),
        );
      }
      if (cmd.action === 'offtopic') return say(ANSWERS.offtopic);
      return say(MISSED_LINE);
    },
    [applyMode, takePhoto, switchCamera, stepBrightness, setVoice, update, say, sayAll, whatISee, shakeRef, photos.length, sheetOpen, pickerOpen, camera.stop],
  );
  const ideasUsed = useRef(new Set());
  const talkPose = useCallback(
    async (question) => {
      const { faceBox, pose, yaw, roll, smile } = liveFace.current;
      if (!faceBox && !pose && question.ask === 'judge') return say(CONTROL_LINES.poseNeedsPerson);
      const view = whatISee();
      const lines = poseLines(question, { lm: pose, head: { yaw, roll, smile, tall: camera.videoRef.current?.videoHeight / camera.videoRef.current?.videoWidth || 1 }, people: latest.current.people ?? 1, busy: busy.current || moreToCome.current, hint: view.ready ? null : view.hint, active: latest.current.poseState?.() }, { turn: talkTurn.current++, used: ideasUsed.current });
      const shown = lines.find((l) => IDEAS.some((i) => i.say === l));
      if (shown) latest.current.showPose?.(shown);
      return sayAll(lines);
    },
    [camera.videoRef, say, sayAll, whatISee],
  );
  latest.current.talkPose = talkPose;
  const friend = useCallback(
    (topic) => {
      if (topic.kind === 'pose') return talkPose(topic);
      if (topic.kind === 'light') return localCommand({ action: 'ask', value: 'light' });
      return sayAll(friendLines(topic, whatISee(), talkTurn.current++));
    },
    [localCommand, sayAll, talkPose, whatISee],
  );

  const getState = useCallback(() => {
    const l = latest.current;
    const q = liveQuality.current?.persistent;
    const facing = camera.wantedFacing();
    return {
      camera: facing === 'user' ? 'front (selfie)' : 'back',
      facing,
      time: dayPart(new Date().getHours()),
      mode: modeLabel(settings, facing),
      personInFrame: l.guidance?.person === true,
      coachInstruction: l.guidance?.person ? l.guidance?.primary?.text ?? null : null,
      frameReady: l.guidance?.ready === true,
      light: l.scene?.kind ?? null,
      photoIssue: shakeRef.current?.shaking ? 'phone shaking' : q && q !== 'sharp' ? q : null,
      look: l.look,
      autoCapture: settings.autoCapture,
      voiceGuide: settings.voice,
      chat: { person: l.guidance?.person === true, ready: l.guidance?.ready === true, front: facing === 'user', photos: photosNow.current, chosen: facing === 'user' },
    };
  }, [settings, shakeRef, camera.wantedFacing]);

  const assistant = useAssistant({
    enabled: settings.assistant,
    openTalk: settings.openTalk,
    live,
    videoRef: camera.videoRef,
    selfie,
    say,
    coachSay,
    quiet,
    speaking,
    getState,
    act: {
      takePhoto,
      seriesOver: () => (moreToCome.current = false),
      setFacing,
      applyMode,
      local: localCommand,
      setLook: (id) => update({ autoLook: false, look: id }),
      setBrightness: stepBrightness,
      setOption: (name, value) => {
        if (name === 'voice_guide') setVoice(value);
        else if (name === 'shaky_hands') update({ steady: value });
        else if (name === 'smile') update({ expression: value ? 'smile' : 'natural' });
        else if (name === 'auto_capture') update({ autoCapture: value });
        else if (name === 'grid') update({ grid: value ? 'thirds' : 'off' });
      },
      stopListening: () => update({ handsFree: false }),
      stopGuiding,
      friend,
      sayAll,
      sinceHeard: () => performance.now() - heardAt.current,
    },
  });
  const motionMode = settings.cameraSetup === 'motion';
  latest.current.motionMode = motionMode;
  const motion = useMotionBlur({
    active: live && !camera.turning && pageVisible && motionMode && viewing == null && !pickerOpen && !sheetOpen,
    selfie,
    videoRef: camera.videoRef,
    say: coachSay,
    quiet,
    getFaceBox: () => liveFace.current.faceBox,
    getGain: () => latest.current.gain ?? 1,
    onShot: (canvas) => takePhoto({ canvas }),
  });
  const poses = usePoseSession({
    enabled: live && pageVisible && !motionMode && settings.poseIdeas && viewing == null && !pickerOpen && !sheetOpen && !manual,
    getPose: () => liveFace.current.pose,
    seen: () => Boolean(liveFace.current.faceBox),
    moreIdeas: (lm) => pickIdea(lm, { people: latest.current.people ?? 1, used: ideasUsed.current }),
    say: coachSay,
    answer: say,
    quiet,
    onAchieved: () => {
      if (latest.current.autoCapture) takePhoto();
    },
  });
  latest.current.posing = poses.active;
  latest.current.autoCapture = settings.autoCapture;
  latest.current.showPose = poses.show;
  latest.current.poseState = poses.state;
  latest.current.stopPose = poses.stop;
  // After each photo in Portrait or Selfie, suggest the next pose, like a photographer would.
  const photoCount = photos.length;
  const lastCount = useRef(photoCount);
  useEffect(() => {
    const grew = photoCount > lastCount.current;
    lastCount.current = photoCount;
    if (!grew || !settings.poseIdeas || motionMode || !live) return undefined;
    // Wait for the reply about the photo to be over before suggesting anything.
    let id = setTimeout(function suggest() {
      if (quiet()) id = setTimeout(suggest, 500);
      else if (!latest.current.posing) poses.start({ lead: true });
    }, 1800);
    return () => clearTimeout(id);
  }, [photoCount, settings.poseIdeas, motionMode, live, poses.start, quiet]);
  latest.current.assistantThinking = assistant.thinking;
  latest.current.answeredAt = assistant.answeredAt;
  const { notice } = assistant;
  useEffect(() => {
    if (guidance?.person && guidance?.ready && !manual) notice();
  }, [guidance?.person, guidance?.ready, manual, notice]);

  const early = useRef(null);
  early.current ??= createEarlyCommands();
  const earlyTimer = useRef(null);
  latest.current.handle = assistant.handle;
  const runHeard = useCallback(
    (text, alternatives) => {
      // In the viewer the microphone only hears "show", "delete" and "go back".
      if (latest.current.viewing != null && !['photos', 'back'].includes(parseCommand(text)?.action)) {
        const said = /^\W*(?:(yes|yeah|yep|sure|confirm|do it|okay|ok)|(no|nope|cancel|never ?mind|don'?t|keep it|stop))\b(?:\W+(?:please|it|delete|that|this|do|keep|don'?t))*\W*$/i.exec(text);
        if (said) viewerDelete.current?.answer(Boolean(said[1]));
        return;
      }
      if (latest.current.handle(text, { before: voice.stop, alternatives })) haptic('tick');
    },
    [voice.stop],
  );
  const sentence = useRef({}); // the one being heard: when it began, its first word, when it last grew
  const beganAt = useCallback((text, now, gap = SENTENCE_GAP_MS) => {
    const word = text.trim().split(/\s+/)[0].toLowerCase();
    const s = sentence.current;
    // Some sentences never get a final result. What follows them is a new one.
    const same = s.word === word && now - s.grewAt < gap;
    sentence.current = { at: same ? s.at : now, word, grewAt: now };
    return sentence.current.at;
  }, []);
  const ownVoice = useCallback(
    (alternatives, startedAt) => {
      const s = speaking.current;
      const now = performance.now();
      return (s.count > 0 || now < s.until) && isOwnVoice(alternatives, s.text, camera.wantedFacing(), undefined, { startedAt, endedAt: s.endedAt, playing: s.count > 0, lineAt: s.lineAt });
    },
    [camera.wantedFacing],
  );
  const onSpeech = useCallback(
    (alternatives) => {
      clearTimeout(earlyTimer.current);
      // Without live text nobody knows when it began.
      const known = alternatives.some((a) => a.trim().split(/\s+/)[0].toLowerCase() === sentence.current.word);
      const own = ownVoice(alternatives, known ? beganAt(sentence.current.word, performance.now(), FINAL_GAP_MS) : null);
      sentence.current = {};
      if (own) return early.current.reset();
      heardAt.current = performance.now();
      const heard = early.current.final(alternatives, heardAt.current);
      if (heard.type === 'undo') {
        update(heard.state.patch);
        // A camera that was turned back starts at normal brightness, so that comes last.
        Promise.resolve(camera.request(heard.facing)).then(() => {
          if (heard.state.ev !== latest.current.snapshot().ev) camera.setEv(heard.state.ev);
          evHeld.current = heard.state.held;
        });
      } else if (heard.type === 'pass' && heard.text) runHeard(heard.text, alternatives);
      return undefined;
    },
    [ownVoice, beganAt, runHeard, camera.request, camera.setEv, update],
  );
  const onPartial = useCallback(
    (partial) => {
      if (!partial.trim() || latest.current.viewing != null) return;
      const now = performance.now();
      if (ownVoice([partial], beganAt(partial, now))) return;
      heardAt.current = now;
      // Once this sentence has been acted on, the rest of it must not cut off the reply.
      const acted = early.current.acted();
      clearTimeout(earlyTimer.current);
      const wait = early.current.partial(partial, now);
      if (wait != null) {
        earlyTimer.current = setTimeout(() => {
          const text = early.current.due(performance.now(), camera.wantedFacing(), latest.current.snapshot());
          if (text) runHeard(text, [text]);
        }, wait + 4);
      }
      const s = speaking.current;
      if (acted || s.count === 0 || partial.trim().split(/\s+/).length < 2) return;
      if (soundsLikeEcho(partial, s.text)) return;
      voice.stop(); // an answer still on its way comes once the user has finished
    },
    [ownVoice, beganAt, runHeard, voice.stop, camera.wantedFacing],
  );
  const hearing = live && pageVisible && settings.handsFree;
  useEffect(() => {
    if (hearing) return undefined;
    clearTimeout(earlyTimer.current);
    early.current.reset();
    return undefined;
  }, [hearing]);
  const listen = useListen({ onText: onSpeech, onPartial, active: hearing });
  const micBlocked = listen.state === 'denied';
  useEffect(() => {
    if (live && micBlocked) say(CONTROL_LINES.micBlocked);
  }, [live, micBlocked, say]);
  // Camera refused: the greeting that began with the tap must not go on.
  useEffect(() => {
    if (!camera.error) return;
    heardAt.current = performance.now();
    voice.stop();
  }, [camera.error, voice.stop]);
  const toggleHandsFree = useCallback(async () => {
    haptic('tap');
    if (micBlocked) return setPickerOpen(true); // it says how to allow the microphone
    if (settings.handsFree) return update({ handsFree: false });
    if (await listen.enable()) update({ handsFree: true });
  }, [settings.handsFree, listen, update, micBlocked]);

  const start = useCallback(
    (facing) => {
      photosNow.current = 0;
      if (facing && facing !== settings.facing) update({ facing });
      camera.start(facing ?? settings.facing); // before the voice, which can hold the page up
      voice.prime();
      if (settings.assistant && listen.supported && !settings.handsFree) listen.enable().then((ok) => ok && update({ handsFree: true }));
      if (facing !== 'user' && settings.askMode) setPickerOpen(true);
      if (settings.assistant) assistant.greet();
      else if (facing !== 'user' && settings.askMode) say(ASK_LINE);
    },
    [voice, camera, settings.facing, settings.askMode, settings.assistant, settings.handsFree, update, say, listen, assistant],
  );

  const holdProgress = useAutoCapture({
    score: guidance?.score,
    enabled: !manual && !motionMode && !poses.active && settings.autoCapture && running && viewing == null && !sheetOpen && !pickerOpen && guidance?.person === true && guidance?.ready === true,
    onCapture: takePhoto,
  });

  // What the assistant is doing, for the small indicator. Speech is counted in a ref, so look.
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => setTalking(speaking.current.count > 0), 150);
    return () => clearInterval(id);
  }, [live]);
  const assistantState = talking ? 'speaking' : assistant.thinking ? 'thinking' : settings.handsFree && listen.listening ? 'listening' : null;

  const isViewing = viewing != null;
  const { suspend, resume } = camera;
  const stopVoice = voice.stop;
  useEffect(() => {
    if (isViewing || !pageVisible) {
      stopVoice();
      suspend();
    } else {
      resume();
    }
  }, [isViewing, pageVisible, live, suspend, resume, stopVoice]);

  const chooseLook = useCallback(
    (id) => {
      haptic('tick');
      if (id === 'auto') update({ autoLook: true });
      else update({ autoLook: false, look: id });
    },
    [update],
  );

  const ratio = camera.size.width / camera.size.height;

  return (
    <>
      {!live && <Intro onStart={start} status={camera.status} error={camera.error} />}

      <main className={ratio < 1 ? 'cam cam-tall' : 'cam'} style={{ '--ratio': ratio }} hidden={!live} aria-label="Camera">
        <div
          className="stage"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width;
            pendingTap.current = { x: selfie ? 1 - x : x, y: (e.clientY - r.top) / r.height };
            camera.refocus(pendingTap.current);
            haptic('tap');
          }}
        >
          <div className={camera.turning ? 'feed turning' : 'feed'}>
          <video
            ref={camera.videoRef}
            className={gpu ? 'source' : `fallback ${selfie ? 'mirrored' : ''}`}
            style={!gpu && camera.softGain !== 1 ? { filter: `brightness(${camera.softGain})` } : undefined}
            playsInline
            muted
            autoPlay
          />
          <canvas
            ref={previewRef}
            className="preview"
            hidden={!gpu}
            style={exposure.mode === 'software' && camera.softGain !== 1 ? { filter: `brightness(${camera.softGain})` } : undefined}
          />
          </div>
          {live && (
            <div className={selfie ? 'overlay-wrap mirrored' : 'overlay-wrap'}>
              <GridOverlay grid={settings.grid} guides={guidance?.guides} people={people} tilt={tilt} ready={guidance?.ready === true} />
            </div>
          )}
          {live && <HintArrows guidance={guidance} />}
          {flash && <div className="flash" />}
        </div>

        <CameraTop
          onBack={camera.stop}
          mode={modeLabel(settings, camera.facing)}
          onMode={() => setPickerOpen(true)}
          scene={scene.kind}
          onSettings={() => setSheetOpen(true)}
          mic={{ supported: listen.supported || micBlocked, blocked: micBlocked, on: settings.handsFree && listen.state === 'ready', onToggle: toggleHandsFree }}
          assistant={{ on: settings.assistant, onToggle: () => { haptic('tap'); update({ assistant: !settings.assistant }); } }}
        />

        <ModePicker
          open={pickerOpen}
          current={modeOf({ ...settings, facing: camera.facing })}
          onPick={applyMode}
          onClose={() => setPickerOpen(false)}
          steady={settings.steady}
          onSteady={(v) => update({ steady: v })}
          listen={listen}
          handsFree={settings.handsFree}
          onHandsFree={toggleHandsFree}
        />

        {!sheetOpen && !manual && !pickerOpen && (motionMode
          ? <Instruction guidance={{ primary: { direction: 'prompt', text: motion.text } }} tag="Motion blur" face={people?.face?.box} />
          : poses.active
          ? <Instruction guidance={{ primary: { direction: 'prompt', text: poses.text } }} tag="Pose" face={people?.face?.box} />
          : <Instruction guidance={guidance} progress={learning} loaded={detector.progress} stand={guidance?.standMode === true} face={people?.face?.box} />)}

        <div className="deck">
          <AssistantState state={assistantState} />
          {!manual && following && (
            <button
              type="button"
              className="glass following"
              onClick={() => {
                forgetRef.current = true;
                setFollowing(false);
                haptic('tap');
              }}
              aria-label="Stop following this person"
            >
              Following one person
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
          <LookStrip value={!manual && settings.autoLook ? 'auto' : settings.look} autoLook={scene.look} onChange={chooseLook} />
          <ShutterRow
            onShutter={takePhoto}
            holdProgress={holdProgress}
            ready={manual || guidance?.ready === true}
            latest={photos[0]}
            onOpenLatest={() => photos.length && setViewing(0)}
            canSwitch={camera.canSwitch}
            selfie={camera.aim === 'user'}
            onSwitch={switchCamera}
            shooting={shooting}
          />
        </div>

        <SettingsSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          settings={settings}
          update={update}
          voiceSupported={voice.supported}
          exposure={exposure}
          onEv={setEv}
          tiltNeedsPermission={needsPermission}
          onEnableTilt={requestPermission}
        />

        {viewing != null && photos[viewing] && (
          <Viewer
            photos={photos}
            index={viewing}
            onIndex={setViewing}
            onClose={() => setViewing(null)}
            remote={viewerDelete}
            onDelete={async (id) => {
              await removePhoto(id);
              setViewing((i) => (photos.length <= 1 ? null : Math.min(i, photos.length - 2)));
            }}
          />
        )}
      </main>
    </>
  );
}
