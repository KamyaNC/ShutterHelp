# ShutterHelp: a portrait camera coach

Point your phone at a person. ShutterHelp tells you where to stand and how to hold
the phone, sets the light for their face, and takes the photo when the framing is
right, their eyes are open and they are still. The framing coach runs in the browser.

A voice assistant (optional, on by default) lets you talk to the camera: "switch to the
back camera", "is the frame looking good?", "I want the sunset with my cat". It uses Groq
AI through the dev server: your words, and a small camera frame when it needs to look,
are sent to Groq; nothing is stored. Turn it off in Settings → Smart assistant.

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

For the voice assistant, put a Groq API key in `.env.local` (git-ignored; never commit it):

```bash
echo 'GROQ_API_KEY=gsk_…' > .env.local
```

After changing any spoken line, record the new ones (needs `uv` and `ffmpeg`):

```bash
node scripts/voice-record.mjs
```

The key stays on the server (`server/`); the phone only talks to `/api/ai/*`.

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
