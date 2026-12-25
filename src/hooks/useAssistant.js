import { useCallback, useEffect, useRef, useState } from 'react';
import { aiStatus, askAi, captionOf, frameDataUrl } from '../lib/ai-client.js';
import { COMPLIMENT_AFTER_MS } from '../lib/humanize.js';
import { chatReply, openingLines } from '../lib/chat.js';
import { friendTopic, loadTalkModel, tender } from '../lib/friend.js';
import { LOOKING_LINE } from '../lib/scene-coach.js';
import { lineForActions, routeSpeech, smallTalk, wantsLook } from '../lib/assistant-route.js';
import { isNegative, parseCommand } from '../lib/commands.js';
import { understand } from '../lib/command-model.js';
import { poseQuestion } from '../lib/pose-talk.js';
import { splitCommands } from '../lib/early-command.js';
import { CONTROL_LINES, modeLine } from '../lib/modes.js';
import * as L from '../lib/assistant-lines.js';

const AFTER_DETECTOR_MS = 3000;
const DECLINE_GAP_MS = 60_000;
const HOW_ASKED = /about you\?|you doing\?|day going\?/;
const FOLLOW_UP_MS = 15000;
const HISTORY = 8;
const TALK_MS = 25000; // so long after an exchange, what is said is still part of it
const VISIT_KEY = 'shutterhelp.visit.v1';
// How long an answer that is ready waits for "let me have a look" to finish.
const LOOK_LINE_MS = 1200;
// After "too many requests" the AI is left alone this long, unless it names a time itself.
const COOL_MS = 20000;

// Asked about the picture, and not only sent because "Open conversation" is on.
const routeIsPhoto = (text, cmd, aiOn) => routeSpeech(text, cmd, { aiOn, chat: false, followUp: true }) === 'ai' || Boolean(cmd && cmd.action !== 'offtopic');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function useAssistant({ enabled, openTalk = false, live, videoRef, selfie, say, coachSay = say, quiet, speaking, getState, act }) {
  const [available, setAvailable] = useState(false);
  const [thinking, setThinking] = useState(false);
  // Goes to the AI with the next question. Only what went there before, and its answers: never what was
  // said and answered on the phone.
  const history = useRef([]);
  const consent = useRef(0); // changes with each switch of the settings below
  const ordered = useRef(0); // counts the commands done on the phone
  const declinedAt = useRef(-Infinity);
  const askedAt = useRef(-Infinity);
  const askedBy = useRef('app'); // 'app': a fixed line such as the greeting. true: the AI, in a conversation
  const talk = useRef({ at: -Infinity, greeted: false, howAsked: false, asked: false });
  const busy = useRef(false);
  const pending = useRef(null);
  const gen = useRef(0);
  const answeredAt = useRef(-Infinity);
  const converseRef = useRef(null);
  const coolUntil = useRef(-Infinity);
  const actRef = useRef(act);
  actRef.current = act;
  const stateRef = useRef(getState);
  stateRef.current = getState;
  // True while the user is talking or being answered: nothing unasked is said then.
  const quietRef = useRef(quiet);
  quietRef.current = quiet;

  useEffect(() => {
    let alive = true;
    if (enabled) aiStatus().then((ok) => alive && setAvailable(ok));
    else setAvailable(false);
    return () => {
      alive = false;
    };
  }, [enabled]);
  const on = enabled && available;
  useEffect(() => {
    if (!live) return undefined;
    // The person detector comes first. Until then the written rules understand the common questions.
    const t = setTimeout(loadTalkModel, AFTER_DETECTOR_MS);
    return () => clearTimeout(t);
  }, [live]);

  const speak = useCallback(
    (text, { byAi = false } = {}) => {
      if (!text) return Promise.resolve();
      if (/\?\s*$/.test(text)) {
        askedAt.current = performance.now();
        askedBy.current = byAi || 'app';
      }
      return say(text);
    },
    [say],
  );

  const remember = (role, content) => {
    if (!content) return;
    history.current = [...history.current, { role, content }].slice(-HISTORY);
  };

  const turns = useRef(0); // sentences dealt with
  const capture = useCallback(async (count = 1) => {
    const turn = turns.current;
    let taken = await actRef.current.takePhoto({ patient: true, more: count > 1 });
    const mine = gen.current;
    for (let i = 1; i < count && taken && gen.current === mine; i++) {
      await sleep(900); // time for another look on the face
      taken = await actRef.current.takePhoto({ patient: true, more: i < count - 1 });
    }
    actRef.current.seriesOver();
    // Asked something meanwhile: that answer matters more than "got it".
    if (taken === false || (taken && turns.current === turn)) await speak(taken ? L.TAKEN : L.NOT_TAKEN);
  }, [speak]);

  const runTool = useCallback(async ({ name, args }) => {
    const a = actRef.current;
    if (name === 'switch_camera') return a.setFacing(args.to === 'front' ? 'user' : 'environment');
    if (name === 'set_mode') return a.applyMode(args.mode, { silent: true });
    if (name === 'take_photo') return a.takePhoto({ patient: true });
    if (name === 'set_look') return a.setLook(args.look);
    if (name === 'set_brightness') return a.setBrightness(args.direction === 'up' ? 1 : -1);
    if (name === 'set_option') return a.setOption(args.name, args.on);
    if (name === 'stop_listening') return a.stopListening();
  }, []);

  const converse = useCallback(
    async (text, cmd, alternatives = [], { small = false } = {}) => {
      const cooling = performance.now() < coolUntil.current;
      const withImage = live && !cooling && !small && wantsLook(text, cmd);
      const image = withImage ? frameDataUrl(videoRef.current, { mirror: selfie }) : null;
      const started = performance.now();
      const mine = ++gen.current;
      const orders = ordered.current;
      const allowed = consent.current;
      const intro = image ? speak(LOOKING_LINE) : Promise.resolve();
      busy.current = true;
      setThinking(true);
      try {
        if (cooling) throw { status: 429 };
        const res = await askAi({ text, alternatives: small ? [] : alternatives.filter((a) => !tender(a)), history: history.current, state: { ...stateRef.current(), ...(small ? { smallTalk: true } : {}) }, image });
        if (consent.current !== allowed) return;
        if (small) res.actions = [];
        remember('user', text);
        // What the user said while it was thinking comes first: an old answer changes nothing.
        const late = ordered.current !== orders;
        const acts = late ? [] : res.actions;
        if (late && res.actions.length) return;
        const key = res.say ? null : lineForActions(acts, { modeLine });
        let line = res.say || L[key] || key;
        // Actions happen at once, while it says what it is doing.
        const doing = (async () => {
          let missed = false;
          for (const x of acts) if ((await runTool(x)) === false && x.name === 'take_photo') missed = true;
          return missed;
        })();
        // Never "got it" before there is a photo.
        if (acts.some((x) => x.name === 'take_photo') && (await doing)) line = L.NOT_TAKEN;
        if (consent.current !== allowed) return;
        remember('assistant', captionOf(line));
        if (image) await Promise.race([intro, sleep(Math.max(0, LOOK_LINE_MS - (performance.now() - started)))]);
        // Never into the middle of the user's sentence.
        for (let i = 0; i < 30 && actRef.current.sinceHeard() < 700; i++) await sleep(100);
        if (line && gen.current === mine) {
          await Promise.all([speak(line, { byAi: Boolean(res.say) }), doing]);
          answeredAt.current = performance.now();
          if (acts.some((x) => x.name === 'stop_scene_goal')) actRef.current.stopGuiding();
        } else await doing;
      } catch (e) {
        if (e.status === 429 && !cooling) coolUntil.current = performance.now() + (e.retryAfter * 1000 || COOL_MS);
        // "Don't switch the camera" must not switch it just because the model is unreachable.
        if (ordered.current !== orders || consent.current !== allowed) return;
        if (small) return;
        if (cmd && cmd.action !== 'offtopic' && !isNegative(text)) actRef.current.local(cmd);
        else await speak(e.status === 429 ? L.AI_BUSY : L.AI_DOWN);
      } finally {
        busy.current = false;
        setThinking(false);
        const next = pending.current;
        pending.current = null;
        if (next) converseRef.current(next.text, next.cmd, next.alternatives, { small: next.small });
      }
    },
    [live, videoRef, selfie, speak, runTool],
  );

  converseRef.current = converse;

  // Camera closed or page hidden: what is still waiting is not asked any more.
  useEffect(() => {
    if (!live) pending.current = null;
  }, [live]);
  // Switched off: nothing that was said before may still be sent, and an answer on its way is dropped.
  useEffect(() => {
    consent.current++;
    gen.current++;
    history.current = [];
    pending.current = null;
  }, [enabled, openTalk]);

  const runLocal = useCallback(
    // silent: one of several commands in a sentence, where only the last one is answered.
    async (cmd, text, { silent = false } = {}) => {
      const a = actRef.current;
      const st = stateRef.current();
      if (cmd.action === 'hush') {
        gen.current++;
        pending.current = null;
        return undefined;
      }
      if (cmd.action === 'goal') return speak(CONTROL_LINES.portraitOnly);
      if (cmd.action === 'stopgoal') {
        pending.current = null;
        if (!/guid|scene/i.test(text)) return undefined; // "never mind"
        await speak(L.SCENE_STOP);
        return a.stopGuiding();
      }
      if (cmd.action === 'camera' && cmd.value === 'environment') {
        if (st.facing !== 'user') return silent ? undefined : speak(L.ALREADY_BACK);
        // Say it while the camera turns, like a person narrating what they do.
        await Promise.all([a.setFacing('environment'), silent ? null : speak(L.BACK_ASK)]);
        return undefined;
      }
      if (cmd.action === 'camera') return a.applyMode('selfie', { silent });
      if (cmd.action === 'shoot') return silent ? a.takePhoto({ patient: true }) : capture(cmd.count);
      if (cmd.action === 'listen') pending.current = null;
      if (cmd.action === 'listen' && on) await speak(L.LISTEN_OFF);
      return a.local(cmd.action === 'pose' ? { ...cmd, about: poseQuestion(text)?.about } : cmd, { silent });
    },
    [speak, capture, on],
  );

  // Says a few short sentences as one answer, and remembers what the talk is about.
  const converseLines = useCallback(
    async (lines, kinds = []) => {
      const asked = HOW_ASKED.test(lines.at(-1));
      const t = talk.current;
      talk.current = { at: performance.now(), greeted: true, howAsked: t.howAsked || asked, asked };
      if (kinds.includes('bye')) talk.current.at = -Infinity;
      if (/\?$/.test(lines.at(-1)) && !asked) (askedAt.current = performance.now()), (askedBy.current = 'app');
      await actRef.current.sayAll(lines);
      if (talk.current.at > -Infinity) talk.current.at = performance.now();
      if (/\?$/.test(lines.at(-1)) && !asked) askedAt.current = performance.now();
    },
    [],
  );

  const handle = useCallback(
    (text, { before, alternatives = [] } = {}) => {
      // Several commands in one breath: each runs once, in order.
      const parts = splitCommands(text, parseCommand);
      if (parts.length > 1 && parts.every((p) => routeSpeech(p.text, p.cmd, { aiOn: on }) === 'local')) {
        before?.();
        ordered.current++;
        askedAt.current = -Infinity;
        (async () => {
          for (const [i, p] of parts.entries()) await runLocal(p.cmd, p.text, { silent: i < parts.length - 1 });
        })();
        return true;
      }
      const cmd = understand(text);
      const followUp = performance.now() - askedAt.current < FOLLOW_UP_MS && askedBy.current;
      const talking = performance.now() - Math.max(talk.current.at, answeredAt.current) < TALK_MS;
      const about = { openTalk, talking, asked: talking && talk.current.asked };
      const route = routeSpeech(text, cmd, { aiOn: on, chat: enabled, followUp, ...about });
      askedAt.current = -Infinity; // only the first thing said after a question is its answer
      // A real question while the assistant is on but cannot be reached: try once more, then say so.
      if (enabled && !on && (!cmd || cmd.action === 'offtopic') && routeSpeech(text, cmd, { aiOn: true }) === 'ai') {
        before?.();
        const [allowed, mine] = [consent.current, gen.current];
        aiStatus().then((ok) => {
          if (consent.current !== allowed || gen.current !== mine) return undefined;
          setAvailable(ok);
          return ok ? converse(text, cmd, alternatives) : speak(L.AI_DOWN);
        });
        return true;
      }
      if (route === 'ignore') return false;
      turns.current++;
      // Sums, code, trivia: one short "photos only", then nothing for a while.
      if (route === 'general' && performance.now() - declinedAt.current < DECLINE_GAP_MS) return false;
      if (route === 'general' || route === 'friend') {
        before?.();
        if (route === 'general') declinedAt.current = performance.now();
        actRef.current.friend(friendTopic(text));
        return true;
      }
      const small = route === 'ai' && !routeIsPhoto(text, cmd, on);
      if (route === 'ai' && busy.current) {
        pending.current = { text, cmd, alternatives, small };
        return true;
      }
      before?.();
      // A remark or a question changes nothing. A command does, and beats an answer still on its way.
      if (route === 'me' || route === 'person' || (route === 'local' && cmd.action !== 'ask')) ordered.current++;
      // "Me and my friends", said to the front camera, is a selfie.
      if (route === 'me' || (route === 'person' && stateRef.current().facing === 'user' && /\b(me|us|we|our|myself|ourselves)\b/i.test(text))) {
        actRef.current.applyMode('selfie');
        return true;
      }
      if (route === 'person') {
        actRef.current.applyMode('portrait');
        return true;
      }
      if (route === 'notperson') {
        speak(CONTROL_LINES.portraitOnly);
        return true;
      }
      if (route === 'smalltalk') {
        const topic = smallTalk(text, about);
        const st = stateRef.current();
        const lines = chatReply(topic, { ...talk.current, ...st.chat, hour: new Date().getHours() });
        // "This is my friend" also answers who the photo is of.
        if (topic.kinds.includes('introduce')) actRef.current.applyMode(st.facing === 'user' ? 'selfie' : 'portrait', { silent: true });
        converseLines(lines, topic.kinds);
        return true;
      }
      if (route === 'ai') {
        converse(text, cmd, alternatives, { small });
        return true;
      }
      runLocal(cmd, text);
      return true;
    },
    [enabled, openTalk, on, converse, converseLines, runLocal, speak],
  );

  // Hello, in words that fit the hour and how long the user was away.
  const greet = useCallback(() => {
    let seen = {};
    try {
      seen = JSON.parse(localStorage.getItem(VISIT_KEY)) ?? {};
      localStorage.setItem(VISIT_KEY, JSON.stringify({ visits: (seen.visits ?? 0) + 1, at: Date.now() }));
    } catch {
      // storage blocked: every visit is the first one
    }
    talk.current = { at: -Infinity, greeted: false, howAsked: false, asked: false };
    return converseLines(openingLines({ hour: new Date().getHours(), visits: seen.visits ?? 0, awayHours: seen.at ? (Date.now() - seen.at) / 3_600_000 : undefined }));
  }, [converseLines]);

  // One kind word per session about the light, from the phone's own reading. Nothing is sent.
  const noticed = useRef(false);
  const notice = useCallback(async () => {
    const line = L.LIGHT_REMARKS[stateRef.current().light];
    const free = () => !busy.current && !quietRef.current?.();
    if (!line || !enabled || !live || noticed.current || !free()) return;
    noticed.current = true;
    // Not on top of the coach's "that's it": a compliment comes after a breath.
    for (let i = 0; i < 20 && (speaking.current.count > 0 || performance.now() - (speaking.current.endedAt ?? -Infinity) < COMPLIMENT_AFTER_MS); i++) await sleep(500);
    if (free() && stateRef.current().frameReady) await coachSay(line);
  }, [enabled, live, coachSay, speaking]);
  useEffect(() => {
    if (!live) noticed.current = false;
  }, [live]);

  return { on, thinking, handle, greet, notice, answeredAt };
}
