// Session mutators. Pure: they change the session object passed in and nothing else.
import { RULE, warmupSets, roundDown } from './progression.js';

export const cur = (s) => s.exercises[s.cursor];
const complete = (e) => e.skipped || e.logged.length >= e.sets;

export function mkTimer(kind, sec, now) { return sec > 0 ? { kind, total: sec, startedAt: now, endsAt: now + sec * 1000 } : null; }

// Values a set starts from: what was just lifted in this session, else the target.
export function pendingFor(e) {
  if (e.pending) return e.pending;
  const prev = e.logged[e.logged.length - 1];
  const stage = e.stages ? e.stages[Math.min(e.logged.length, e.stages.length - 1)] : null;
  // In a rep range the set starts from what was just done, else from last time at this load, never below the bottom of the range.
  let reps = stage ? stage.reps : e.reps;
  if (e.top && !stage) {
    const was = prev ? prev.reps : e.last && e.last.load === e.target.load && e.last.reps.length ? e.last.reps[Math.min(e.logged.length, e.last.reps.length - 1)] : null;
    if (was != null) reps = Math.max(e.reps, Math.min(e.top, was));
  }
  return { load: prev ? prev.load : e.target.load, ext: prev ? prev.ext : e.target.ext || 0, reps };
}

function finish(s, now) { s.status = 'COMPLETED'; s.endedAt = now; s.timer = null; }

function advance(s, now, withTimer, sec) {
  let i = s.cursor + 1;
  while (i < s.exercises.length && complete(s.exercises[i])) i++;
  if (i >= s.exercises.length) {
    const back = s.exercises.findIndex((e) => !complete(e));
    if (back < 0) return finish(s, now);
    i = back;
  }
  s.cursor = i;
  s.timer = withTimer ? mkTimer('transition', sec, now) : null;
}

export function logSet(s, v, now) {
  const e = cur(s), all = s.exercises.flatMap((x) => x.logged);
  const prevAt = all.length ? Math.max(...all.map((l) => l.at)) : null;
  e.logged.push({ reps: v.reps, load: v.load ?? null, ext: v.ext || 0, holdSec: v.holdSec ?? null, durationSec: v.durationSec ?? null, at: now, restTakenSec: prevAt ? Math.round((now - prevAt) / 1000) : null });
  e.pending = null; e.squat = null; e.hold = null;
  if (e.logged.length < e.sets) {
    const sec = e.stages ? e.stages[e.logged.length - 1].rest : e.rest;
    s.timer = mkTimer('rest', sec, now);
  } else advance(s, now, !e.linkedToNext, e.trans);
}

export function undo(s) {
  const newest = Math.max(-1, ...s.exercises.flatMap((x) => x.logged.map((l) => l.at)));
  const b = s.exercises.find((x) => x.bonus && x.bonus.at > newest);
  if (b) { b.bonus = null; return true; }
  const w = s.exercises.find((x) => x.warmDone && x.warmDone.length && x.warmDone[x.warmDone.length - 1].at > newest);
  if (w && s.status === 'ACTIVE') { w.warmDone.pop(); s.cursor = s.exercises.indexOf(w); s.timer = null; return true; }
  let i = s.cursor;
  if (s.status === 'COMPLETED') { s.status = 'ACTIVE'; s.endedAt = null; }
  if (!s.exercises[i].logged.length) {
    let best = -1, at = -1;
    s.exercises.forEach((e, k) => { const l = e.logged[e.logged.length - 1]; if (l && l.at > at) { at = l.at; best = k; } });
    if (best < 0) return false;
    i = best;
  } else {
    // the newest set may live on another exercise (linked or reordered)
    let best = i, at = s.exercises[i].logged.at(-1).at;
    s.exercises.forEach((e, k) => { const l = e.logged[e.logged.length - 1]; if (l && l.at > at) { at = l.at; best = k; } });
    i = best;
  }
  s.exercises[i].logged.pop();
  s.cursor = i; s.timer = null;
  return true;
}

export function skip(s, now) { cur(s).skipped = true; advance(s, now, false, 0); }

export function doLater(s) {
  if (s.exercises.slice(s.cursor + 1).every(complete)) return false;
  const [e] = s.exercises.splice(s.cursor, 1);
  s.exercises.push(e); s.timer = null;
  while (complete(s.exercises[s.cursor])) s.cursor++;
  return true;
}

export function addExercise(s, entry) { s.exercises.splice(s.cursor + 1, 0, entry); }

export function endNow(s, now) { s.exercises.forEach((e) => { if (!complete(e) && !e.logged.length) e.skipped = true; }); finish(s, now); }

export function adjustTimer(s, sec) { if (s.timer) { s.timer.endsAt += sec * 1000; s.timer.total = Math.max(0, s.timer.total + sec); } }

export function isSquat(e) { return e.rule === RULE.SQUAT; }

// ---- warm-up sets: counted before the working sets, kept apart from them (e.warmDone), never part of progression ----
export const WARM_REST = 60;
export function warmPlan(e, load, bar, auto) {
  const base = auto ? warmupSets(load, bar, e.inc) : [];
  const floor = e.equip === 'barbell' ? bar : e.base || e.inc;
  const extra = Array.from({ length: e.warmAdd || 0 }, () => ({ load: load == null ? floor : Math.max(floor, roundDown(load * 0.5, e.inc)), reps: 10 }));
  return base.concat(extra);
}
export function nextWarm(e, load, bar, auto) {
  if (e.logged.length || e.warmSkip) return null;
  const plan = warmPlan(e, load, bar, auto), k = (e.warmDone || []).length;
  return k < plan.length ? { ...plan[k], k, of: plan.length } : null;
}
export function logWarm(s, v, now) {
  const e = cur(s);
  (e.warmDone || (e.warmDone = [])).push({ load: v.load, reps: v.reps, at: now });
  s.timer = mkTimer('rest', WARM_REST, now);
}

// ---- power set and rage set: one extra set of five after a lift made in full, kept apart (e.bonus) ----
// Offered for weighted lifts only, when every set was at the target weight or above with the target reps.
export function bonusOffer(e) {
  if (!e || e.stages || e.skipped || e.bonus || e.calm || e.rule !== RULE.DOUBLE || e.logged.length < e.sets) return null;
  const tgt = e.target.load ?? e.logged[0].load;
  if (tgt == null || !e.logged.every((l) => l.load >= tgt && l.reps >= e.reps)) return null;
  const top = Math.max(...e.logged.map((l) => l.load));
  return { power: { load: top, reps: 5 }, rage: { load: Math.round((top + e.inc) * 1000) / 1000, reps: 5 } };
}
export const lastLogged = (s) => { let best = null, at = -1; s.exercises.forEach((x) => { const l = x.logged[x.logged.length - 1]; if (l && l.at > at) { at = l.at; best = x; } }); return best; };
export function startBonus(s, e, kind) { const o = bonusOffer(e); if (!o) return false; s.bonus = { ex: s.exercises.indexOf(e), kind, load: o[kind].load, reps: o[kind].reps }; return true; }
export function logBonus(s, reps, now) {
  const b = s.bonus, e = s.exercises[b.ex];
  e.bonus = { kind: b.kind, load: b.load, reps, at: now };
  s.bonus = null;
  if (s.status === 'ACTIVE') s.timer = mkTimer('transition', e.trans, now);
}
export function dropBonus(s) { if (s.bonus) { s.exercises[s.bonus.ex].bonusAsked = true; s.bonus = null; } }
// Lifts with every set done: one more crack on the hero for each.
export const finishedLifts = (s) => s.exercises.filter((x) => !x.skipped && x.logged.length >= x.sets).length;
