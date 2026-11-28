import { useCallback, useEffect, useRef, useState } from 'react';
import { useCamera } from './hooks/useCamera.js';
import { useDeviceTilt } from './hooks/useDeviceTilt.js';
import { useAutoCapture } from './hooks/useAutoCapture.js';
import { usePeople } from './hooks/usePeople.js';
import { useVoice } from './hooks/useVoice.js';
import { useSettings } from './hooks/useSettings.js';
import { analyzeFrame, measureRegion, skinBox } from './lib/analyze.js';
import { captureBurst, gradeOnCpu } from './lib/capture.js';
import { BURST_FRAMES, BURST_GAP_MS, pickBest, sharpness } from './lib/burst.js';
import { createHintStabilizer, createSpeechPolicy } from './lib/coach.js';
import { createPersonGate, gateGuidance, summarizePeople } from './lib/person.js';
import { createSubjectLock, poseForFace } from './lib/subject.js';
import { makeSignature, similarity } from './lib/signature.js';

const DEBUG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
import { createEnroller } from './lib/enrol.js';
import { LEARNED_LINE } from './lib/voice-lines.js';
import { buildFeatures, createMotionMeter, createSmoother } from './lib/features.js';
import { orientationOf, resolveShot } from './lib/shots.js';
import { evaluatePortrait } from './lib/framing.js';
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

const ANALYSIS_WIDTH = 160; // frames are downscaled to this width for metering
const ANALYSIS_INTERVAL_MS = 100; // ~10 analyses per second
const EXPOSURE_STEP_MS = 400; // auto exposure moves one step at most this often
const EXPOSURE_SETTLE_MS = 300; // the shutter waits this long after an exposure change
const LUT_SIZE = 33;
const LUT_REBUILD_MS = 400; // white balance drifts slowly; rebuild the look at most this often
const WB_DRIFT = 0.02; // …and only when the balance moved this much

export default function App() {
  const camera = useCamera();
  const { tilt, needsPermission, requestPermission } = useDeviceTilt();
  const [settings, update] = useSettings();

  const [people, setPeople] = useState(null);
  const [guidance, setGuidance] = useState(null);
  const [scene, setScene] = useState({ kind: null, look: 'natural' });
  const [photos, setPhotos] = useState([]);
  const [viewing, setViewing] = useState(null); // index into photos, or null
  const [sheetOpen, setSheetOpen] = useState(false);
  const [flash, setFlash] = useState(false);
  const [gpu, setGpu] = useState(true);
  // "This is my subject": progress while learning a person, and whether one is followed.
  const [learning, setLearning] = useState(0);
  const [following, setFollowing] = useState(false);
  const forgetRef = useRef(false);

  const live = camera.status === 'live';
  // The camera is off while you look at photos: no detection, no voice, no light.
  const running = live && !camera.paused;
  const selfie = camera.facing === 'user';
  const detector = usePeople(live);
  const voice = useVoice(settings.voice);
  const look = settings.autoLook ? scene.look : settings.look;

  // What the burst needs from the live analysis: where the face is, are the eyes open.
  const liveFace = useRef({ faceBox: null, blink: null });
  // A tap on a person in the viewfinder, waiting for the next analysis to lock onto them.
  const pendingTap = useRef(null);

  // ---- The look: one LUT, applied by the GPU to the preview and to the photo. ----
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
    lastLut.current = { at: 0, look: null, wb: null, lift: null }; // force the first bake
    rebuildLut(look);
  }, [rebuildLut, look]);

  useEffect(() => rebuildLut(look), [look, rebuildLut]);

  // Draw every frame through the look (the analysis below reads the raw video).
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

  // The time of the last exposure change, so the shutter can wait for it to settle.
  const lastEvChange = useRef(0);
  useEffect(() => {
    lastEvChange.current = performance.now();
  }, [camera.exposure.value]);

  // The analysis loop reads these through a ref so it never needs to restart.
  const latest = useRef({});
  latest.current = {
    tilt,
    shotId: settings.shotId,
    gain: camera.softGain,
    score: guidance?.score ?? 0,
    detectorStatus: detector.status,
    detect: detector.detect,
    say: voice.say,
    selfie,
    look,
    scene,
  };

  // Analysis loop: read the light, find the person, measure the portrait, decide the one instruction.
  useEffect(() => {
    if (!running) return undefined;
    const video = camera.videoRef.current;
    const w = ANALYSIS_WIDTH;
    const h = Math.max(1, Math.round((w * (video.videoHeight || 9)) / (video.videoWidth || 16)));
    const orientation = orientationOf(video.videoWidth || 16, video.videoHeight || 9);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    // People only: the coach stays off until a person is seen for several frames.
    const personGate = createPersonGate();
    const smooth = createSmoother();
    const motionMeter = createMotionMeter();
    const stabilize = createHintStabilizer();
    const speech = createSpeechPolicy();
    const sceneTrack = createSceneTracker();
    // In a crowd, pick one person and stay with them (tap someone to switch).
    const lock = createSubjectLock();
    const enroller = createEnroller();
    setFollowing(false); // a new camera session starts without a learned person
    setLearning(0);
    let wasLearning = false;
    let quietUntil = 0; // let "Got you…" finish before the next instruction
    let lastFace = null;
    // Show one steady instruction, and speak it once it has clearly settled.
    const publish = (g, t) => {
      const primary = stabilize(g.primary, t);
      const words = speech(primary, t);
      if (words && t >= quietUntil) latest.current.say(words);
      setGuidance({ ...g, primary });
    };

    let raf;
    let last = 0;
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      if (t - last < ANALYSIS_INTERVAL_MS || video.readyState < 2) return;
      last = t;
      const { gain, tilt: roll, shotId, detectorStatus, detect, selfie: mirrored } = latest.current;
      ctx.drawImage(video, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      const raw = detectorStatus === 'ready' ? detect(video, t) : null;
      let found = null;
      if (raw) {
        const { faces: boxes } = summarizePeople(raw.face, raw.pose, { faceIndex: null, poseIndex: null });
        // Each face's appearance (hair, skin, clothes, proportions) to recognise our person.
        const faces = boxes.map((f, i) => ({ ...f, signature: makeSignature(pixels, f.box, raw.face.faceLandmarks[i]) }));
        if (forgetRef.current) {
          forgetRef.current = false;
          lock.clearTarget();
        }
        // Back camera: the subject walks up close and holds 2 s → follow them.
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
            // Up close on purpose: no "step back" coaching while the camera learns them.
            liveFace.current = { faceBox: null, blink: null };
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
        if (DEBUG) {
          window.__shDebug = {
            faces: faces.map((f) => ({ x: +f.box.x.toFixed(2), h: +f.box.h.toFixed(2), sim: lock.target ? +similarity(lock.target, f.signature).toFixed(3) : null })),
            faceIndex,
          };
        }
        const subjectBox = faceIndex != null ? faces[faceIndex].box : lock.box;
        const poseIndex = poseForFace(raw.pose?.landmarks ?? [], subjectBox);
        found = { ...summarizePeople(raw.face, raw.pose, { faceIndex, poseIndex }), locked: lock.manual };
      }
      const active = personGate(found?.isPerson ?? false);

      let features = null;
      let faceMeter = null;
      if (active) {
        features = smooth(buildFeatures({ face: found.faceLandmarks, blendshapes: found.blendshapes, pose: found.pose }));
        const skin = skinBox(features);
        faceMeter = skin ? measureRegion(pixels, skin, { gain }) : null;
        lastFace = features.faceBox ?? lastFace;
      }

      // Scene sense runs on every frame, person or not, with the face left out.
      const stats = colorStats(pixels, active ? lastFace : null);
      const kind = sceneTrack(classifyScene(stats, faceMeter), t);
      const sp = sceneParams(kind, stats);
      const k = 0.15; // white balance glides; it never jumps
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
        liveFace.current = { faceBox: null, blink: null };
        setPeople(null);
        publish(gateGuidance(null, { active, status: detectorStatus }), t);
        return;
      }

      const result = evaluatePortrait({
        features,
        shot: resolveShot(shotId, features, orientation),
        orientation,
        tilt: roll,
        faceMeter,
        frame: analyzeFrame(pixels, { gain }),
        motion: motionMeter(features.eyes, t),
        exposureSettled: performance.now() - lastEvChange.current > EXPOSURE_SETTLE_MS,
        mode: mirrored ? 'selfie' : 'rear',
      });
      liveFace.current = { faceBox: features.faceBox, blink: features.blink };
      setPeople({ ...found, features });
      publish(gateGuidance(result, { active, status: detectorStatus }), t);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, camera.videoRef, camera.facing, rebuildLut]);

  // Auto exposure: nudge EV one step at a time so the camera can settle between moves.
  const lastAdjust = useRef(0);
  const { exposure, setEv } = camera;
  useEffect(() => {
    if (!settings.autoExposure || !guidance || guidance.evDelta === 0) return;
    const now = performance.now();
    if (now - lastAdjust.current < EXPOSURE_STEP_MS) return;
    lastAdjust.current = now;
    setEv(exposure.value + Math.sign(guidance.evDelta) * exposure.step);
  }, [guidance, settings.autoExposure]); // eslint-disable-line react-hooks/exhaustive-deps

  // A tap you feel when the moment arrives.
  const wasOk = useRef(false);
  useEffect(() => {
    const ok = guidance?.primary?.direction === 'ok';
    if (ok && !wasOk.current) haptic('tap');
    wasOk.current = ok;
  }, [guidance]);

  // ---- The gallery: private, on this device, survives a refresh. ----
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

  // Every photo is a burst of 5; the best frame (eyes open, sharpest face) is graded
  // with the same LUT as the preview and kept.
  const busy = useRef(false);
  const takePhoto = useCallback(async () => {
    const video = camera.videoRef.current;
    if (!video || video.readyState < 2 || busy.current) return;
    busy.current = true;
    // Freeze the look as it is when the shutter fires: the photo matches what you saw.
    const shotLut = lutRef.current;
    const meta = { look: latest.current.look, scene: latest.current.scene.kind, score: latest.current.score };
    try {
      const { canvas } = await captureBurst(video, {
        gain: latest.current.gain,
        frames: BURST_FRAMES,
        gapMs: BURST_GAP_MS,
        getState: () => liveFace.current,
        sharpness,
        pickBest,
      });
      const mirror = latest.current.selfie;
      const photoR = renderers.current?.photo;
      if (photoR?.supported && shotLut) photoR.setLut(shotLut, LUT_SIZE);
      const blob = photoR?.supported
        ? await photoR.toBlob(canvas, { mirror })
        : await gradeOnCpu(canvas, { lut: shotLut, size: LUT_SIZE, mirror, applyLut });
      if (photoR?.supported && lutRef.current !== shotLut) photoR.setLut(lutRef.current, LUT_SIZE);
      const saved = (await gallery.current?.add(blob, meta)) ?? { id: String(Date.now()), blob, createdAt: Date.now(), ...meta };
      setPhotos((prev) => [{ ...saved, url: URL.createObjectURL(blob) }, ...prev].slice(0, 60));
      haptic('success');
      setFlash(true);
      setTimeout(() => setFlash(false), 180);
    } catch {
      /* capture failed; the next shutter press will try again */
    } finally {
      busy.current = false;
    }
  }, [camera.videoRef]);

  // The "Open camera" tap also unlocks speech on iPhone.
  const start = useCallback(
    (facing) => {
      voice.prime();
      if (facing && facing !== settings.facing) update({ facing });
      camera.start(facing ?? settings.facing);
    },
    [voice, camera, settings.facing, update],
  );

  const switchCamera = useCallback(async () => {
    haptic('tap');
    await camera.switchFacing();
  }, [camera]);
  useEffect(() => {
    if (live && camera.facing !== settings.facing) update({ facing: camera.facing });
  }, [live, camera.facing]); // eslint-disable-line react-hooks/exhaustive-deps

  const holdProgress = useAutoCapture({
    score: guidance?.score,
    // Only a person, only at the decisive moment: framed, eyes open, still, light settled.
    enabled: settings.autoCapture && running && viewing == null && !sheetOpen && guidance?.person === true && guidance?.ready === true,
    onCapture: takePhoto,
  });

  // Looking at photos turns the camera off; going back turns it on again.
  const isViewing = viewing != null;
  const { suspend, resume } = camera;
  const stopVoice = voice.stop;
  useEffect(() => {
    if (!live) return;
    if (isViewing) {
      stopVoice();
      suspend();
    } else {
      resume();
    }
  }, [isViewing, live, suspend, resume, stopVoice]);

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

      {/* The camera UI stays mounted (hidden) before the camera starts, because the
          <video> element must exist when the stream is attached. */}
      <main className="cam" hidden={!live} aria-label="Camera">
        <div
          className="stage"
          style={{ '--ratio': ratio }}
          onClick={(e) => {
            // Tap a person to make them the subject (like tap-to-focus).
            const r = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width;
            pendingTap.current = { x: selfie ? 1 - x : x, y: (e.clientY - r.top) / r.height };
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
          shotId={settings.shotId}
          onShot={(shotId) => update({ shotId })}
          scene={scene.kind}
          onSettings={() => setSheetOpen(true)}
        />

        <Instruction guidance={guidance} progress={learning} />

        <div className="deck">
          {following && (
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
          <LookStrip value={settings.autoLook ? 'auto' : settings.look} autoLook={scene.look} onChange={chooseLook} />
          <ShutterRow
            onShutter={takePhoto}
            holdProgress={holdProgress}
            ready={guidance?.ready === true}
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
          gpu={gpu}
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
