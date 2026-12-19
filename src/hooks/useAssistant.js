import { CONTROL_LINES } from '../lib/modes.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { aiStatus, askAi, captionOf, frameDataUrl, sceneAi } from '../lib/ai-client.js';
import { createHumanCoach } from '../lib/humanize.js';
import { createPanTracker } from '../lib/pan-track.js';
import { HOLD_LOOK_LINE, LOOKING_LINE, scenePrimary } from '../lib/scene-coach.js';
import { lineForActions, routeSpeech, wantsLook } from '../lib/assistant-route.js';
import { parseCommand } from '../lib/commands.js';
import { modeLine } from '../lib/modes.js';
import * as L from '../lib/assistant-lines.js';

const TICK_MS = 100;
const STILL_MS = 1000;
const STEP_STILL_MS = 2500;
const STILL_MOVE = 0.004;
const VISION_GAP_MS = 5000;
const MAX_LOOKS = 6;
const FOLLOW_UP_MS = 15000;
const REPLY_SHOW_MS = 7000;
const HISTORY = 8;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function useAssistant({ enabled, live, videoRef, selfie, say, speaking, getState, act }) {
  const [available, setAvailable] = useState(false);
  const [goal, setGoal] = useState(null);
  const [guide, setGuide] = useState(null);
  const [reply, setReply] = useState(null);
  const [thinking, setThinking] = useState(false);
  const history = useRef([]);
  const askedAt = useRef(-Infinity);
  const lastLook = useRef(-Infinity);
  const goalRef = useRef(null);
  const replyTimer = useRef(null);
  const busy = useRef(false);
  const pending = useRef(null);
  const gen = useRef(0);
  const answeredAt = useRef(-Infinity);
  const converseRef = useRef(null);
  const actRef = useRef(act);
  actRef.current = act;
  const stateRef = useRef(getState);
  stateRef.current = getState;
  const coach = useRef(createHumanCoach());
  const tracker = useRef(createPanTracker());

  useEffect(() => {
    let alive = true;
    if (enabled) aiStatus().then((ok) => alive && setAvailable(ok));
    else setAvailable(false);
    return () => {
      alive = false;
    };
  }, [enabled]);
  const on = enabled && available;

  const showReply = useCallback((text) => {
    if (!text) return;
    setReply(text);
    clearTimeout(replyTimer.current);
    replyTimer.current = setTimeout(() => setReply(null), REPLY_SHOW_MS);
  }, []);

  const speak = useCallback(
    (text, { caption = true } = {}) => {
      if (!text) return Promise.resolve();
      if (caption) showReply(captionOf(text));
      if (/\?\s*$/.test(text)) askedAt.current = performance.now();
      return say(text);
    },
    [say, showReply],
  );

  const remember = (role, content) => {
    if (!content) return;
    history.current = [...history.current, { role, content }].slice(-HISTORY);
  };

  const endGoal = useCallback(() => {
    goalRef.current = null;
    setGoal(null);
    setGuide(null);
    coach.current.reset();
  }, []);

  const capture = useCallback(async () => {
    await actRef.current.takePhoto();
    await speak(L.TAKEN, { caption: false });
    if (goalRef.current) endGoal();
  }, [speak, endGoal]);

  const look = useCallback(
    async (g, first) => {
      if (goalRef.current !== g) return;
      g.phase = 'looking';
      setGuide({ phase: 'looking', primary: { direction: 'wait', text: 'Looking at the scene…' } });
      const gap = Math.max(0, lastLook.current + VISION_GAP_MS - performance.now());
      await Promise.all([speak(first ? LOOKING_LINE : HOLD_LOOK_LINE, { caption: false }), sleep(Math.max(gap, first ? 900 : 250))]);
      if (goalRef.current !== g) return;
      const image = frameDataUrl(videoRef.current, { mirror: false });
      if (!image) return endGoal();
      lastLook.current = performance.now();
      g.looks++;
      let res;
      setThinking(true);
      try {
        res = await sceneAi({ goal: g.text, image, state: stateRef.current() });
      } catch (e) {
        if (goalRef.current !== g) return;
        if (e.status === 429 && g.looks < MAX_LOOKS) {
          await speak(L.AI_BUSY);
          await sleep((e.retryAfter ?? 8) * 1000);
          return look(g, false);
        }
        await speak(L.AI_DOWN);
        return endGoal();
      } finally {
        setThinking(false);
      }
      if (goalRef.current !== g) return;
      remember('assistant', res.caption);
      if (res.good) {
        g.phase = 'done';
        setGuide({ phase: 'done', primary: { direction: 'ok', text: res.caption || 'Looks good' } });
        await speak(res.say || L.SCENE_GOOD);
        if (goalRef.current !== g) return;
        if (stateRef.current().autoCapture) await capture();
        else askedAt.current = performance.now();
        return;
      }
      if (g.looks >= MAX_LOOKS) {
        g.phase = 'done';
        setGuide({ phase: 'done', primary: { direction: 'ok', text: 'Say “take it” when you are ready' } });
        await speak(res.say);
        await speak(L.SCENE_ENOUGH, { caption: false });
        return;
      }
      g.plan = res;
      g.stillSince = null;
      tracker.current.reset();
      const sp = scenePrimary(res, { x: 0, y: 0 });
      coach.current.reset();
      coach.current.prime(sp.primary, performance.now(), sp.score);
      setGuide({ phase: 'guiding', primary: sp.primary });
      g.phase = 'speaking';
      await speak(res.say);
      if (goalRef.current === g) g.phase = 'guiding';
    },
    [speak, videoRef, endGoal, capture],
  );

  const startGoal = useCallback(
    async (text) => {
      if (!on) return speak(L.NEED_AI);
      const g = { text: String(text).slice(0, 160), plan: null, phase: 'looking', looks: 0, stillSince: null };
      goalRef.current = g;
      setGoal({ text: g.text });
      remember('user', text);
      actRef.current.closeMenu();
      if (stateRef.current().facing === 'user') await actRef.current.setFacing('environment');
      await look(g, true);
    },
    [on, look, speak],
  );

  useEffect(() => {
    if (!goal || !live) return undefined;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let raf;
    let last = 0;
    let shown = '';
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const g = goalRef.current;
      if (!g || t - last < TICK_MS || !video || video.readyState < 2) return;
      last = t;
      canvas.width = 160;
      canvas.height = Math.max(1, Math.round((160 * (video.videoHeight || 9)) / (video.videoWidth || 16)));
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const r = tracker.current.update(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (g.phase !== 'guiding' || !g.plan) return;
      g.stillSince = r.moved < STILL_MOVE ? (g.stillSince ?? t) : null;
      const sp = scenePrimary(g.plan, r);
      if (sp.primary.text !== shown) {
        shown = sp.primary.text;
        setGuide({ phase: 'guiding', primary: sp.primary });
      }
      const s = speaking.current;
      const talking = s.count > 0;
      const words = coach.current(sp.primary, { t, score: sp.score, busy: talking, endedAt: s.endedAt ?? -Infinity });
      if (words) speak(words, { caption: false });
      const needStill = g.plan.zoom === 'none' ? STILL_MS : STEP_STILL_MS;
      if (sp.primary.direction === 'ok' && g.stillSince != null && t - g.stillSince >= needStill && !talking) {
        g.phase = 'verifying';
        look(g, false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [goal, live, videoRef, speaking, speak, look]);

  useEffect(() => {
    if (!live) endGoal();
  }, [live, endGoal]);

  const runTool = useCallback(
    async ({ name, args }) => {
      const a = actRef.current;
      if (name === 'switch_camera') return a.setFacing(args.to === 'front' ? 'user' : 'environment');
      if (name === 'set_mode') return a.applyMode(args.mode, { silent: true });
      if (name === 'take_photo') return a.takePhoto();
      if (name === 'stop_scene_goal') return endGoal();
      if (name === 'set_look') return a.setLook(args.look);
      if (name === 'set_brightness') return a.setBrightness(args.direction === 'up' ? 1 : -1);
      if (name === 'set_option') return a.setOption(args.name, args.on);
      if (name === 'stop_listening') return a.stopListening();
    },
    [endGoal],
  );

  const converse = useCallback(
    async (text, cmd, alternatives = []) => {
      const withImage = live && wantsLook(text, cmd);
      const image = withImage ? frameDataUrl(videoRef.current, { mirror: selfie }) : null;
      const started = performance.now();
      const mine = ++gen.current;
      const intro = image ? speak(LOOKING_LINE, { caption: false }) : Promise.resolve();
      busy.current = true;
      setThinking(true);
      try {
        const res = await askAi({ text, alternatives, history: history.current, state: stateRef.current(), image });
        remember('user', text);
        const goalCall = res.actions.find((x) => x.name === 'start_scene_goal');
        const acts = res.actions.filter((x) => x !== goalCall);
        const key = res.say ? null : lineForActions(res.actions.filter((x) => x !== goalCall), { goal: Boolean(goalRef.current), modeLine });
        const line = res.say || L[key] || key;
        remember('assistant', captionOf(line));
        await intro;
        // Actions happen at once, while it says what it is doing. Only real answers get a
        // thinking beat, longer after looking at the camera.
        if (!acts.length) await sleep(Math.max(450, (image ? 1700 : 900) - (performance.now() - started)));
        const doing = (async () => {
          for (const x of acts) await runTool(x);
        })();
        if (line && gen.current === mine) {
          await Promise.all([speak(line), doing]);
          answeredAt.current = performance.now();
        } else await doing;
        if (goalCall) startGoal(goalCall.args.goal || text);
      } catch (e) {
        await intro;
        if (cmd && cmd.action !== 'offtopic') actRef.current.local(cmd);
        else await speak(e.status === 429 ? L.AI_BUSY : L.AI_DOWN);
      } finally {
        busy.current = false;
        setThinking(false);
        const next = pending.current;
        pending.current = null;
        if (next) converseRef.current(next.text, next.cmd, next.alternatives);
      }
    },
    [live, videoRef, selfie, speak, runTool, startGoal],
  );

  converseRef.current = converse;

  const runLocal = useCallback(
    async (cmd, text) => {
      const a = actRef.current;
      const st = stateRef.current();
      if (cmd.action === 'hush') {
        gen.current++;
        pending.current = null;
        return undefined;
      }
      if (cmd.action === 'goal') return speak(CONTROL_LINES.portraitOnly);
      if (cmd.action === 'stopgoal') {
        endGoal();
        return speak(L.SCENE_STOP, { caption: false });
      }
      if (cmd.action === 'camera' && cmd.value === 'environment') {
        if (st.facing !== 'user') return speak(L.ALREADY_BACK);
        // Say it while the camera turns, like a person narrating what they do.
        await Promise.all([a.setFacing('environment'), speak(goalRef.current ? L.BACK_DONE : L.BACK_ASK)]);
        return undefined;
      }
      if (cmd.action === 'camera') return a.applyMode('selfie');
      if (cmd.action === 'shoot') return capture();
      if (cmd.action === 'listen' && on) await speak(L.LISTEN_OFF, { caption: false });
      return a.local(cmd);
    },
    [startGoal, endGoal, speak, capture, on],
  );

  const handle = useCallback(
    (text, { before, alternatives = [] } = {}) => {
      const cmd = parseCommand(text);
      const followUp = performance.now() - askedAt.current < FOLLOW_UP_MS;
      const route = routeSpeech(text, cmd, { aiOn: on, followUp });
      if (route === 'ignore') return false;
      if (route === 'ai' && busy.current) {
        pending.current = { text, cmd, alternatives };
        return true;
      }
      before?.();
      if (route === 'ai') {
        askedAt.current = -Infinity;
        converse(text, cmd, alternatives);
        return true;
      }
      askedAt.current = -Infinity;
      runLocal(cmd, text);
      return true;
    },
    [on, converse, runLocal],
  );

  const greet = useCallback(() => speak(L.GREETING), [speak]);

  // The user started talking over the assistant: drop the answer it was about to give.
  const interrupt = useCallback(() => {
    gen.current++;
  }, []);

  const noticed = useRef(false);
  const notice = useCallback(async () => {
    if (!on || noticed.current || busy.current || goalRef.current || !live) return;
    noticed.current = true;
    const image = frameDataUrl(videoRef.current, { mirror: selfie });
    if (!image) return;
    busy.current = true;
    try {
      const res = await askAi({
        text: '(No one spoke. The person is now well framed.) Look at the image and give ONE short, friendly, professional compliment about the photo that is clearly true in the image: the outfit colour, the light, or the background. Never comment on their body or looks, never flirt. If nothing stands out, say the frame looks good. Then politely ask them to hold it. No actions.',
        history: history.current,
        state: stateRef.current(),
        image,
      });
      if (res.say && !goalRef.current && !pending.current) await speak(res.say);
    } catch {
    } finally {
      busy.current = false;
      const next = pending.current;
      pending.current = null;
      if (next) converseRef.current(next.text, next.cmd, next.alternatives);
    }
  }, [on, live, videoRef, selfie, speak]);
  useEffect(() => {
    if (!live) noticed.current = false;
  }, [live]);

  return { on, available, goal, guide, reply, thinking, handle, greet, notice, interrupt, answeredAt, startGoal, endGoal, speak };
}
