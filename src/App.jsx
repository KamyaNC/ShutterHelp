import { useCallback, useEffect, useRef, useState } from 'react';
import { useCamera } from './hooks/useCamera.js';
import { useDeviceTilt } from './hooks/useDeviceTilt.js';
import { useAutoCapture } from './hooks/useAutoCapture.js';
import { usePeople } from './hooks/usePeople.js';
import { useVoice } from './hooks/useVoice.js';
import { useSettings } from './hooks/useSettings.js';
import { analyzeFrame, measureRegion, skinBox } from './lib/analyze.js';
import { captureBurst, cropForQuality, gradeOnCpu } from './lib/capture.js';
import { assessQuality, createQualityTracker, QUALITY_TEXT } from './lib/quality.js';
import { burstSize } from './lib/shake.js';
import { useShake } from './hooks/useShake.js';
import { useListen } from './hooks/useListen.js';
import { parseCommand, soundsLikeEcho } from './lib/commands.js';
import { useAssistant } from './hooks/useAssistant.js';
import { createHumanCoach } from './lib/humanize.js';
import { answerFor, ANSWERS } from './lib/assistant.js';
import { ASK_LINE, CONTROL_LINES, MISSED_LINE, modeLabel, modeLine, modeOf, modePatch, STEADY_OFF_LINE, STEADY_ON_LINE } from './lib/modes.js';
import { useMotionBlur } from './hooks/useMotionBlur.js';
import { talkAboutView } from './lib/view-talk.js';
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
import { usePageVisible } from './hooks/usePageVisible.js';

const ANALYSIS_WIDTH = 160;
const ANALYSIS_INTERVAL_MS = 100;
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

function bitmapCanvas(bitmap, gain = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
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
  const [flash, setFlash] = useState(false);
  const [gpu, setGpu] = useState(true);
  const [learning, setLearning] = useState(0);
  const [following, setFollowing] = useState(false);
  const forgetRef = useRef(false);

  const live = camera.status === 'live';
  const running = live && !camera.paused;
  const selfie = camera.facing === 'user';
  const detector = usePeople(live && settings.cameraMode === 'auto', { preload: settings.cameraMode === 'auto' });
  const voice = useVoice(settings.voice, settings.voiceName, { live: settings.assistant });
  const speaking = useRef({ count: 0, until: 0, endedAt: -Infinity, text: '' });
  const voiceSay = voice.say;
  const say = useCallback(
    async (text) => {
      speaking.current.count++;
      speaking.current.text = text;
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
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (video.readyState >= 2) renderers.current?.preview.draw(video, { mirror: selfie });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [running, gpu, selfie, camera.videoRef]);

  const lastEvChange = useRef(0);
  useEffect(() => {
    lastEvChange.current = performance.now();
  }, [camera.exposure.value]);

  const latest = useRef({});
  latest.current = {
    tilt,
    shotId: settings.shotId,
    gain: camera.softGain,
    score: guidance?.score ?? 0,
    detectorStatus: detector.status,
    detect: detector.detect,
    say,
    refocus: camera.refocus,
    steady: settings.steady,
    guidance,
    hold: pickerOpen,
    selfie,
    look,
    scene,
    expression: settings.expression,
    cameraSetup: settings.cameraSetup,
    sceneGuiding: false,
  };

  useEffect(() => {
    if (!running || settings.cameraMode === 'manual') return undefined;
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
    let qualityLabel = null;
    let qualityBlockSince = null;
    let lastRefocusAt = -Infinity;
    liveQuality.current = null;
    const publish = (g, t) => {
      const primary = stabilize(g.primary, t);
      const sp = speaking.current;
      const words =
        t >= quietUntil && !latest.current.hold && !latest.current.sceneGuiding && !latest.current.motionMode && !latest.current.posing && !latest.current.assistantThinking && t - (latest.current.answeredAt?.current ?? -Infinity) > ANSWER_QUIET_MS && !steadySensor.settling()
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
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (t - last < ANALYSIS_INTERVAL_MS || video.readyState < 2) return;
      last = t;
      const { gain, tilt: roll, shotId, detectorStatus, detect, selfie: mirrored, expression } = latest.current;
      ctx.drawImage(video, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      const raw = detectorStatus === 'ready' ? detect(video, t) : null;
      let found = null;
      if (raw) {
        const { faces: boxes } = summarizePeople(raw.face, raw.pose, { faceIndex: null, poseIndex: null });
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
                guides: { eyeBand: null, targetX: null },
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
        publish(gateGuidance(null, { active, status: detectorStatus }), t);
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
      });
      result.standMode = standMode;
      if (qualityModel.current && features.faceBox && t - lastQualityAt >= QUALITY_EVERY_MS) {
        lastQualityAt = t;
        const img = cropForQuality(video, features.faceBox, qCanvas);
        const q = img ? assessQuality(qualityModel.current, img) : null;
        qualityLabel = qualityTrack(q);
        liveQuality.current = q ? { ...q, persistent: qualityLabel } : null;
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
      liveFace.current = { faceBox: features.faceBox, blink: features.blink, smile: features.smile, pose: found?.pose ?? null };
      setPeople(found ? { ...found, features } : null);
      publish(gateGuidance(result, { active, status: detectorStatus }), t);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, settings.cameraMode, camera.videoRef, camera.facing, rebuildLut, orientationRef]);

  const lastAdjust = useRef(0);
  const { exposure, setEv } = camera;
  latest.current.cam = { exposure, setEv };
  useEffect(() => {
    if (manual || !settings.autoExposure || !guidance || guidance.evDelta === 0) return;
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
  const takePhoto = useCallback(async (opts) => {
    const given = opts?.canvas instanceof HTMLCanvasElement ? opts.canvas : null;
    const video = camera.videoRef.current;
    if (!video || video.readyState < 2 || busy.current) return;
    busy.current = true;
    const shotLut = lutRef.current;
    const meta = { look: latest.current.look, scene: latest.current.scene.kind, score: latest.current.score };
    const model = qualityModel.current;
    const lq = liveQuality.current;
    const frames = given ? 1 : burstSize({ shaking: latest.current.steady || shakeRef.current?.shaking === true || lq?.persistent === 'motion', dark: lq?.persistent === 'noise' }, BURST_FRAMES);
    try {
      const fullBlob = !given && manualRef.current && camera.canFullPhoto ? await camera.takeFullPhoto() : null;
      const fullBitmap = fullBlob ? await createImageBitmap(fullBlob).catch(() => null) : null;
      if (given) meta.effect = 'motion-blur';
      const shot = given
        ? { canvas: given, quality: null }
        : fullBitmap
        ? { canvas: bitmapCanvas(fullBitmap, latest.current.gain), quality: null, full: true }
        : await captureBurst(video, {
        gain: latest.current.gain,
        frames,
        assess: model ? (img) => assessQuality(model, img) : undefined,
        gapMs: BURST_GAP_MS,
        getState: () => liveFace.current,
        sharpness,
        pickBest: (list) => pickBest(list, undefined, latest.current.expression),
      });
      const { canvas } = shot;
      if (shot.quality) meta.quality = { label: shot.quality.label, confidence: Math.round(shot.quality.confidence * 100) / 100 };
      if (shot.full) meta.full = true;
      const mirror = latest.current.selfie;
      const photoR = renderers.current?.photo;
      if (photoR?.supported && shotLut) photoR.setLut(shotLut, LUT_SIZE);
      const onCpu = () => gradeOnCpu(canvas, { lut: shotLut, size: LUT_SIZE, mirror, applyLut });
      const blob = photoR?.supported ? await photoR.toBlob(canvas, { mirror }).catch(onCpu) : await onCpu();
      if (photoR?.supported && lutRef.current !== shotLut) photoR.setLut(lutRef.current, LUT_SIZE);
      const saved = (await gallery.current?.add(blob, meta)) ?? { id: String(Date.now()), blob, createdAt: Date.now(), ...meta };
      setPhotos((prev) => [{ ...saved, url: URL.createObjectURL(blob) }, ...prev].slice(0, 60));
      haptic('success');
      setFlash(true);
      setTimeout(() => setFlash(false), 180);
    } catch {
    } finally {
      busy.current = false;
    }
  }, [camera.videoRef, camera.canFullPhoto, camera.takeFullPhoto, shakeRef]);

  const switchCamera = useCallback(async () => {
    haptic('tap');
    await camera.switchFacing();
  }, [camera]);
  useEffect(() => {
    if (live && camera.facing !== settings.facing) update({ facing: camera.facing });
  }, [live, camera.facing]);

  const setFacing = useCallback(
    async (facing) => {
      if (camera.facing === facing) return;
      haptic('tap');
      await camera.switchFacing();
    },
    [camera],
  );

  const applyMode = useCallback(
    async (id, { silent = false } = {}) => {
      const m = modePatch(id);
      if (!m) return;
      setPickerOpen(false);
      update(m.patch);
      const turning = m.facing && m.facing !== camera.facing ? camera.switchFacing() : null;
      await Promise.all([turning, silent ? null : say(modeLine(id))]);
    },
    [camera, update, say],
  );

  const talkTurn = useRef(0);
  const localCommand = useCallback(
    (cmd) => {
      const g = latest.current.guidance;
      if (cmd.action === 'mode') return applyMode(cmd.value);
      if (cmd.action === 'shoot') return takePhoto();
      if (cmd.action === 'switch') return switchCamera();
      if (cmd.action === 'menu') {
        setPickerOpen(true);
        return say(ASK_LINE);
      }
      if (cmd.action === 'steady') {
        update({ steady: cmd.value });
        return say(cmd.value ? STEADY_ON_LINE : STEADY_OFF_LINE);
      }
      if (cmd.action === 'hush') return undefined;
      if (cmd.action === 'pose') {
        if (!cmd.value) {
          latest.current.stopPose?.();
          update({ poseIdeas: false });
          return say(CONTROL_LINES.posesOff);
        }
        if (!latest.current.motionMode && latest.current.startPose?.()) {
          update({ poseIdeas: true });
          return undefined;
        }
        return say(CONTROL_LINES.poseNeedsPerson);
      }
      if (cmd.action === 'voice') return update({ voice: cmd.value });
      if (cmd.action === 'ev') {
        const { exposure: ex, setEv: set } = latest.current.cam;
        const nextEv = Math.min(ex.max, Math.max(ex.min, ex.value + cmd.value * Math.max(ex.step, 0.3)));
        if (nextEv === ex.value) return say(cmd.value > 0 ? CONTROL_LINES.brightest : CONTROL_LINES.darkest);
        set(nextEv);
        return say(cmd.value > 0 ? CONTROL_LINES.brighter : CONTROL_LINES.darker);
      }
      if (cmd.action === 'look') {
        update({ autoLook: false, look: cmd.value });
        return say(CONTROL_LINES.look[cmd.value]);
      }
      if (cmd.action === 'option') {
        if (cmd.name === 'grid') {
          update({ grid: cmd.value ? 'thirds' : 'off' });
          return say(cmd.value ? CONTROL_LINES.gridOn : CONTROL_LINES.gridOff);
        }
        if (cmd.name === 'autoCapture') {
          update({ autoCapture: cmd.value });
          return say(cmd.value ? CONTROL_LINES.autoOn : CONTROL_LINES.autoOff);
        }
        if (cmd.name === 'assistant') {
          update({ assistant: cmd.value });
          return say(cmd.value ? CONTROL_LINES.assistantOn : CONTROL_LINES.assistantOff);
        }
      }
      if (cmd.action === 'listen') return update({ handsFree: false });
      if (cmd.action === 'ask' && (cmd.value === 'check' || cmd.value === 'move')) {
        const q = liveQuality.current?.persistent;
        return say(
          talkAboutView(
            {
              face: Boolean(liveFace.current.faceBox),
              ready: g?.ready === true,
              score: g?.score ?? 0,
              hint: g?.ready ? null : g?.primary?.text ?? null,
              light: latest.current.scene?.kind,
              shaking: shakeRef.current?.shaking === true,
              quality: q && q !== 'sharp' ? q : null,
              motionMode: latest.current.motionMode,
            },
            talkTurn.current++,
          ),
        );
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
    [applyMode, takePhoto, switchCamera, update, say, shakeRef],
  );

  const getState = useCallback(() => {
    const l = latest.current;
    const q = liveQuality.current?.persistent;
    return {
      camera: l.selfie ? 'front (selfie)' : 'back',
      facing: l.selfie ? 'user' : 'environment',
      mode: modeLabel(settings, l.selfie ? 'user' : 'environment'),
      personInFrame: l.guidance?.person === true,
      coachInstruction: l.guidance?.person ? l.guidance?.primary?.text ?? null : null,
      frameReady: l.guidance?.ready === true,
      light: l.scene?.kind ?? null,
      photoIssue: shakeRef.current?.shaking ? 'phone shaking' : q && q !== 'sharp' ? q : null,
      look: l.look,
      autoCapture: settings.autoCapture,
      voiceGuide: settings.voice,
    };
  }, [settings, shakeRef]);

  const assistant = useAssistant({
    enabled: settings.assistant,
    live,
    videoRef: camera.videoRef,
    selfie,
    say,
    speaking,
    getState,
    act: {
      takePhoto,
      setFacing,
      applyMode,
      local: localCommand,
      closeMenu: () => setPickerOpen(false),
      setLook: (id) => update({ autoLook: false, look: id }),
      setBrightness: (dir) => {
        const { exposure: ex, setEv: set } = latest.current.cam;
        set(Math.min(ex.max, Math.max(ex.min, ex.value + dir * Math.max(ex.step, 0.3))));
      },
      setOption: (name, value) => {
        if (name === 'voice_guide') update({ voice: value });
        else if (name === 'shaky_hands') update({ steady: value });
        else if (name === 'smile') update({ expression: value ? 'smile' : 'natural' });
        else if (name === 'auto_capture') update({ autoCapture: value });
        else if (name === 'grid') update({ grid: value ? 'thirds' : 'off' });
      },
      stopListening: () => update({ handsFree: false }),
    },
  });
  const motionMode = settings.cameraSetup === 'motion';
  latest.current.motionMode = motionMode;
  const motion = useMotionBlur({
    active: live && pageVisible && motionMode && viewing == null && !pickerOpen && !sheetOpen,
    selfie,
    videoRef: camera.videoRef,
    say,
    speaking,
    getFaceBox: () => liveFace.current.faceBox,
    getGain: () => latest.current.gain ?? 1,
    onShot: (canvas) => takePhoto({ canvas }),
  });
  const poses = usePoseSession({
    enabled: live && pageVisible && !motionMode && settings.poseIdeas && viewing == null && !pickerOpen && !sheetOpen && !manual,
    getPose: () => liveFace.current.pose,
    say,
    onAchieved: () => {
      if (latest.current.autoCapture) takePhoto();
    },
  });
  latest.current.posing = poses.active;
  latest.current.autoCapture = settings.autoCapture;
  latest.current.startPose = poses.start;
  latest.current.stopPose = poses.stop;
  // After each photo in Portrait or Selfie, suggest the next pose, like a photographer would.
  const photoCount = photos.length;
  const lastCount = useRef(photoCount);
  useEffect(() => {
    const grew = photoCount > lastCount.current;
    lastCount.current = photoCount;
    if (!grew || !settings.poseIdeas || motionMode || !live) return undefined;
    const id = setTimeout(() => {
      if (!latest.current.posing) poses.start({ lead: true });
    }, 1800);
    return () => clearTimeout(id);
  }, [photoCount, settings.poseIdeas, motionMode, live, poses.start]);
  latest.current.sceneGuiding = Boolean(assistant.goal);
  latest.current.assistantThinking = assistant.thinking;
  latest.current.answeredAt = assistant.answeredAt;
  const { notice } = assistant;
  useEffect(() => {
    if (guidance?.person && guidance?.ready && !manual) notice();
  }, [guidance?.person, guidance?.ready, manual, notice]);

  const onSpeech = useCallback(
    (alternatives) => {
      const s = speaking.current;
      const recent = s.count > 0 || performance.now() < s.until;
      if (recent && alternatives.some((a) => soundsLikeEcho(a, s.text))) return;
      const text = alternatives.find((a) => parseCommand(a)) ?? alternatives[0];
      if (!text) return;
      if (!assistant.handle(text, { before: voice.stop, alternatives })) return;
      haptic('tick');
    },
    [assistant.handle, voice.stop],
  );
  const { interrupt } = assistant;
  const onPartial = useCallback(
    (partial) => {
      const s = speaking.current;
      if (s.count === 0 || partial.trim().split(/\s+/).length < 2) return;
      if (soundsLikeEcho(partial, s.text)) return;
      voice.stop();
      interrupt();
    },
    [voice.stop, interrupt],
  );
  const listen = useListen({ onText: onSpeech, onPartial, active: live && pageVisible && settings.handsFree && viewing == null, paused: false });
  const toggleHandsFree = useCallback(async () => {
    haptic('tap');
    if (settings.handsFree) return update({ handsFree: false });
    if (await listen.enable()) update({ handsFree: true });
  }, [settings.handsFree, listen, update]);

  const start = useCallback(
    (facing) => {
      voice.prime();
      if (facing && facing !== settings.facing) update({ facing });
      camera.start(facing ?? settings.facing);
      if (settings.assistant && listen.supported && !settings.handsFree) listen.enable().then((ok) => ok && update({ handsFree: true }));
      if (facing !== 'user' && settings.askMode) setPickerOpen(true);
      if (assistant.on) assistant.greet();
      else if (facing !== 'user' && settings.askMode) say(ASK_LINE);
    },
    [voice, camera, settings.facing, settings.askMode, settings.assistant, settings.handsFree, update, say, listen, assistant],
  );

  const holdProgress = useAutoCapture({
    score: guidance?.score,
    enabled: !manual && !motionMode && !poses.active && settings.autoCapture && running && viewing == null && !sheetOpen && !pickerOpen && !assistant.goal && guidance?.person === true && guidance?.ready === true,
    onCapture: takePhoto,
  });

  const isViewing = viewing != null;
  const { suspend, resume } = camera;
  const stopVoice = voice.stop;
  const { endGoal } = assistant;
  useEffect(() => {
    if (!live) return;
    if (isViewing || !pageVisible) {
      stopVoice();
      suspend();
      if (!pageVisible) endGoal();
    } else {
      resume();
    }
  }, [isViewing, pageVisible, live, suspend, resume, stopVoice, endGoal]);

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

      <main className="cam" hidden={!live} aria-label="Camera">
        <div
          className="stage"
          style={{ '--ratio': ratio }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width;
            pendingTap.current = { x: selfie ? 1 - x : x, y: (e.clientY - r.top) / r.height };
            camera.refocus(pendingTap.current);
            haptic('tap');
          }}
        >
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
          {live && (
            <div className={selfie ? 'overlay-wrap mirrored' : 'overlay-wrap'}>
              <GridOverlay grid={settings.grid} guides={guidance?.guides} people={people} tilt={tilt} />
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
          mic={{ supported: listen.supported, on: settings.handsFree && listen.state === 'ready', onToggle: toggleHandsFree }}
          assistant={{ on: settings.assistant, onToggle: () => { haptic('tap'); update({ assistant: !settings.assistant }); } }}
        />

        <ModePicker
          open={pickerOpen}
          current={modeOf({ ...settings, facing: camera.facing })}
          onPick={applyMode}
          onClose={() => setPickerOpen(false)}
          steady={settings.steady}
          onSteady={(v) => {
            haptic('tick');
            update({ steady: v });
          }}
          listen={listen}
          handsFree={settings.handsFree}
          onHandsFree={toggleHandsFree}
        />

        {!pickerOpen && assistant.guide ? (
          <Instruction guidance={{ primary: assistant.guide.primary }} tag={`Guiding · ${assistant.goal?.text ?? ''}`} />
        ) : (
          !manual && !pickerOpen && (motionMode
            ? <Instruction guidance={{ primary: { direction: 'prompt', text: motion.text } }} tag="Motion blur" />
            : poses.active
            ? <Instruction guidance={{ primary: { direction: 'prompt', text: poses.text } }} tag="Pose" />
            : <Instruction guidance={guidance} progress={learning} loaded={detector.progress} stand={guidance?.standMode === true} />)
        )}

        <div className="deck">


          {assistant.goal && (
            <button
              type="button"
              className="glass following"
              onClick={() => {
                assistant.endGoal();
                haptic('tap');
              }}
              aria-label="Stop guiding this shot"
            >
              Guiding: {assistant.goal.text}
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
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
            selfie={selfie}
            onSwitch={switchCamera}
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
