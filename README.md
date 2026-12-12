# ShutterHelp: a portrait camera coach

Point your phone at a person. ShutterHelp tells you where to stand and how to hold
the phone, sets the light for their face, and takes the photo when the framing is
right, their eyes are open and they are still. It works on **people only**: pointed
at a sunset or an empty room it stays quiet. Everything runs in the browser, so no
photo leaves the phone.

Full docs: [`../Documentation/`](../Documentation/README.md). Plan:
[`PORTRAIT_ENGINE_PLAN.md`](../Documentation/PORTRAIT_ENGINE_PLAN.md).

## Run it

```bash
npm install          # also copies MediaPipe into public/mediapipe/
npm run dev          # http://localhost:5173
npm run dev:https    # HTTPS for testing on a phone on the same Wi-Fi
npm test             # unit tests for src/lib
npm run build        # production build in dist/
```

Phones only allow the camera over HTTPS (localhost is exempt).

## How it works

```
camera ─► MediaPipe face + pose ─► person gate ─► measurements ─► shot type ─► framing checks ─► ONE instruction
          (in the browser, GPU)    (3 frames)     eyes, face size,  Auto or       level → distance →       │
                                                  crop, turn, light  chosen       crop → eye line →        ├─► arrows + text
                                                                                  left/right → height →    ├─► auto exposure (face-metered)
                                                                                  light → moment           └─► auto-capture (framed, eyes open,
                                                                                                                 still, light settled)
```

| File | Role |
| --- | --- |
| `src/lib/person.js` | Person gate: the coach runs only with a face, or a large enough body, in frame |
| `src/lib/features.js` | Face + pose → eye line, face size, crop point on the body, head turn, camera height, stillness |
| `src/lib/shots.js` | Shot types (Headshot, Close-up, Half, Three-quarter, Full) with targets measured from pro photos |
| `src/lib/framing.js` | The framing engine: a photographer's checks in order, one instruction, score, decisive moment |
| `src/lib/analyze.js` | Frame and face-region brightness (face metering) |
| `src/lib/people-engine.js`, `src/hooks/usePeople.js` | Load (on app open) and run MediaPipe Face + Pose Landmarker from `public/mediapipe/` |
| `src/hooks/useCamera.js` | Camera on/off, hardware or software exposure |
| `src/hooks/useAutoCapture.js` | Fires the shutter when the score holds at the decisive moment |
| `ml/` | uv Python workspace: people filter, framing study, skin-exposure fairness check, training (later) |

## Known limits

- **Exposure:** hardware exposure works only on Chrome for Android. Elsewhere (iPhone Safari) the correction is applied in software to the preview and the saved photo.
- **Thresholds are first versions** from a small set of pro photos; they will be tuned on real phones and replaced in part by a trained model.
- **Not built yet:** burst + best frame, voice, front camera, saved gallery, the trained capture brain. See the plan.
