import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSession, gridDown, setsLogged, nextTarget, historyFor, RULE } from '../js/engine/progression.js';
import { cur, logSet, undo, nextWarm, warmPlan, logWarm, bonusOffer, startBonus, logBonus, dropBonus, lastLogged, finishedLifts, WARM_REST } from '../js/engine/session.js';
import { EXERCISES, TEMPLATES, PROTOCOLS } from '../seed/program.js';

const tpl = (items, dayType = 'UPPER') => ({ id: 't', dayType, items });
const build = (items, sessions = []) => buildSession(tpl(items), EXERCISES, PROTOCOLS, sessions, { today: '2026-11-28', now: 0, id: 's' });
const prior = (ex, load, reps, want = 12) => ({ id: 'p', date: '2026-11-25', status: 'COMPLETED', dayType: 'UPPER', exercises: [{ ex, variant: '', sets: reps.length, reps: want, logged: reps.map((r) => ({ reps: r, load, ext: 0, at: 1 })) }] });

test('a stack that starts at 1.25 keeps its own steps', () => {
  assert.equal(gridDown(7.5, 2.5, 1.25), 6.25);
  assert.equal(gridDown(8.75, 2.5, 1.25), 8.75);
  assert.equal(gridDown(0, 2.5, 1.25), 1.25);
  assert.equal(gridDown(10, 2.5, 0), 10);
  const s = build([{ ex: 'facepull', sets: 2, reps: 15 }]);
  assert.equal(s.exercises[0].target.load, 6.25); assert.equal(s.exercises[0].base, 1.25);
  const after = build([{ ex: 'facepull', sets: 2, reps: 15 }], [{ ...prior('facepull', 7.5, [15, 15]), exercises: [{ ex: 'facepull', variant: '', sets: 2, reps: 15, logged: [{ reps: 15, load: 7.5, ext: 0, at: 1 }, { reps: 15, load: 7.5, ext: 0, at: 2 }] }] }]);
  assert.equal(after.exercises[0].target.load, 8.75);          // 7.5 logged on the old steps, all reps made: 10, brought down onto the stack
});

test('warm-up sets come first, are counted apart, and can be skipped or taken back', () => {
  const s = build([{ ex: 'bench', sets: 3, reps: 12 }], [prior('bench', 52.5, [12, 12, 11])]);
  const e = cur(s);
  assert.deepEqual(warmPlan(e, 52.5, 20, true), [{ load: 20, reps: 10 }, { load: 30, reps: 5 }]);
  assert.deepEqual(nextWarm(e, 52.5, 20, true), { load: 20, reps: 10, k: 0, of: 2 });
  logWarm(s, { load: 20, reps: 10 }, 1000);
  assert.equal(s.timer.kind, 'rest'); assert.equal(s.timer.total, WARM_REST); assert.equal(setsLogged(s), 0);
  assert.equal(nextWarm(e, 52.5, 20, true).load, 30);
  assert.equal(undo(s), true); assert.equal(e.warmDone.length, 0); assert.equal(s.timer, null);       // a mistaken tap
  logWarm(s, { load: 20, reps: 10 }, 2000); logWarm(s, { load: 30, reps: 5 }, 3000);
  assert.equal(nextWarm(e, 52.5, 20, true), null);
  logSet(s, { reps: 12, load: 52.5 }, 4000);
  assert.equal(e.logged.length, 1); assert.equal(e.warmDone.length, 2);
  assert.equal(undo(s), true); assert.equal(e.logged.length, 0); assert.equal(e.warmDone.length, 2); // undo takes the working set, not the warm-up before it
  const t = build([{ ex: 'bench', sets: 3, reps: 12 }], [prior('bench', 52.5, [12, 12, 11])]);
  cur(t).warmSkip = true; assert.equal(nextWarm(cur(t), 52.5, 20, true), null);
  const u = build([{ ex: 'row', sets: 2, reps: 15 }], [prior('row', 50, [15, 15])]);
  assert.equal(nextWarm(cur(u), 52.5, 20, false), null);                                                // not a warm-up lift
  cur(u).warmAdd = 1; assert.deepEqual(nextWarm(cur(u), 52.5, 20, false), { load: 25, reps: 10, k: 0, of: 1 });   // added from the menu
});

test('power and rage sets: offered after a lift made in full, kept out of progression', () => {
  const s = build([{ ex: 'row', sets: 2, reps: 15 }, { ex: 'curl', sets: 2, reps: 12 }], [prior('row', 50, [15, 14], 15)]);
  const row = s.exercises[0];
  assert.equal(bonusOffer(row), null);                                   // not finished
  logSet(s, { reps: 15, load: 50 }, 1000); logSet(s, { reps: 15, load: 52.5 }, 2000);
  assert.equal(cur(s).ex, 'curl'); assert.equal(s.timer.kind, 'transition');
  assert.equal(lastLogged(s), row);
  assert.deepEqual(bonusOffer(row), { power: { load: 52.5, reps: 5 }, rage: { load: 55, reps: 5 } });
  assert.equal(startBonus(s, row, 'rage'), true); assert.deepEqual(s.bonus, { ex: 0, kind: 'rage', load: 55, reps: 5 });
  logBonus(s, 4, 3000);
  assert.deepEqual(row.bonus, { kind: 'rage', load: 55, reps: 4, at: 3000 }); assert.equal(s.bonus, null);
  assert.equal(s.timer.kind, 'transition'); assert.equal(s.timer.startedAt, 3000);
  assert.equal(bonusOffer(row), null); assert.equal(row.logged.length, 2); assert.equal(setsLogged(s), 2);
  assert.equal(nextTarget(RULE.DOUBLE, historyFor([{ ...s, status: 'COMPLETED' }], 'row', ''), 2.5).load, 52.5);   // from the working sets alone: the rage set at 55 changes nothing
  assert.equal(undo(s), true); assert.equal(row.bonus, null); assert.equal(row.logged.length, 2);                 // undo takes the bonus set first
  startBonus(s, row, 'power'); dropBonus(s); assert.equal(s.bonus, null); assert.equal(row.bonusAsked, true);
});

test('no offer when a set fell short, on light sets, on the squat, the protocol or the neck', () => {
  const short = build([{ ex: 'row', sets: 2, reps: 15 }], [prior('row', 50, [15, 14], 15)]);
  logSet(short, { reps: 15, load: 50 }, 1); logSet(short, { reps: 13, load: 50 }, 2);
  assert.equal(bonusOffer(short.exercises[0]), null);
  const light = build([{ ex: 'row', sets: 2, reps: 15 }], [prior('row', 50, [15, 14], 15)]);
  logSet(light, { reps: 15, load: 50 }, 1); logSet(light, { reps: 15, load: 47.5 }, 2);
  assert.equal(bonusOffer(light.exercises[0]), null);
  const lower = buildSession(TEMPLATES[0], EXERCISES, PROTOCOLS, [], { today: '2026-11-28', now: 0, id: 'l' });
  for (const ex of ['squat', 'legext', 'neckcurl', 'situp']) {
    const e = lower.exercises.find((x) => x.ex === ex);
    e.logged = Array.from({ length: e.sets }, (_, i) => ({ reps: 99, load: e.target.load ?? 10, ext: 0, at: i }));
    assert.equal(bonusOffer(e), null, ex);
  }
  const first = build([{ ex: 'shrug', sets: 3, reps: 12, top: 15 }]);     // first time: no target yet, the first set stands in for it
  for (let i = 0; i < 3; i++) logSet(first, { reps: 12, load: 40 }, i + 1);
  assert.deepEqual(bonusOffer(first.exercises[0]).rage, { load: 42.5, reps: 5 });
});

test('one crack for every finished lift', () => {
  const s = build([{ ex: 'row', sets: 2, reps: 15 }, { ex: 'curl', sets: 2, reps: 12 }, { ex: 'skull', sets: 1, reps: 12 }]);
  assert.equal(finishedLifts(s), 0);
  logSet(s, { reps: 15, load: 50 }, 1); assert.equal(finishedLifts(s), 0);
  logSet(s, { reps: 15, load: 50 }, 2); assert.equal(finishedLifts(s), 1);
  s.exercises[1].skipped = true; assert.equal(finishedLifts(s), 1);
  for (const e of Object.values(EXERCISES)) assert.ok(e.m, e.name);       // every lift names a muscle for the end scene
});
