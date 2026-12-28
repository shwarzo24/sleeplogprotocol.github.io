// Run with: node --test. Uses made-up data only; it runs the rules straight out of log.js.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs');
const src = fs.readFileSync(__dirname + '/log.js', 'utf8');
const line = name => src.match(new RegExp(`^  const ${name} = .*$`, 'm'))[0];
const rules = src.slice(src.indexOf('  // Median of the previous 28 days'), src.indexOf('  // end of tested rules'));
const { decide, holding, afterActivity, ago } = new Function(`${line('local')}\n${line('ago')}\n${rules}\nreturn { decide, holding, afterActivity, ago };`)();

const T = '2030-03-15', day = i => ago(T, i);
// 40 good days that pass every gate. edit(L, G) then breaks one thing.
function data(edit = () => {}) {
  const L = {}, G = {};
  for (let i = 0; i < 40; i++) {
    L[day(i)] = { fatigue: 2, morningEnergy: 4, afternoonEnergy: 3, physical: 4, mental: 4, crash: false, redflag: false };
    G[day(i)] = { rhr: 55, hrv: 60, hrvLow: 50 };
  }
  edit(L, G); return [L, G];
}
const run = (edit, allow = true) => decide(...data(edit), T, allow);
const each = (from, to, f) => { for (let i = from; i <= to; i++) f(day(i), i); };
const blocked = (edit, text) => { // exactly one gate fails, and it is the one named
  const [L, G] = data(edit), held = holding(L, G, T), r = decide(L, G, T, true);
  assert.equal(held.length, 1, held.join(' | ')); assert.match(held[0], text);
  assert.equal(r.title, 'Keep it stable'); assert.ok(r.why.startsWith(`Holding: ${held[0]}`)); assert.match(r.why, /This does not rule out a delayed crash\.$/);
};
const passes = edit => assert.equal(run(edit).state, 'increase', run(edit).why);

test('increase needs every gate and the setting', () => {
  assert.deepEqual(run(), { state: 'increase', title: 'OK to increase', why: 'One small step, physical or mental, not both. Then hold for 2 weeks.' });
  for (const off of [false, undefined]) assert.deepEqual(decide(...data(), T, off), { state: 'stable', title: 'Keep it stable', why: 'No warning signs logged. This does not rule out a delayed crash.' });
});
test('medical care comes first, days 0 to 2', () => {
  for (const i of [0, 1, 2]) assert.equal(run(L => { L[day(i)].redflag = true; L[T].crash = true; }).title, 'Get medical care');
  assert.equal(run(L => { L[day(3)].redflag = true; }).state, 'stable');
});
test('rest rules are unchanged and beat an increase', () => {
  for (const i of [0, 1, 2]) assert.deepEqual(run(L => { L[day(i)].crash = true; }), { state: 'rest', title: 'Rest', why: 'crash in the last 3 days' });
  assert.equal(run(L => { L[T].fatigue = 6; }).why, 'high fatigue');
  assert.equal(run((L, G) => { G[T].rhr = 60; }).why, 'resting HR 60 vs usual 55');
  assert.equal(run((L, G) => { G[T].hrv = 49; }).why, 'HRV below your range');
  assert.equal(run(L => { L[T].fatigue = ''; L[day(1)].crash = true; }).state, 'rest');
});
test('check in when today has no score', () => {
  for (const v of ['', undefined, null]) assert.equal(run(L => { L[T].fatigue = v; }).title, 'Check in first');
  assert.equal(run(L => { delete L[T]; }).title, 'Check in first');
  assert.equal(decide({}, {}, T, true).title, 'Check in first');
  assert.equal(run(L => { L[T].fatigue = 0; }).state, 'increase'); // a real 0 is a score
});
test('crash and warning symptoms: day 27 blocks, day 28 does not', () => {
  blocked(L => { L[day(27)].crash = true; }, /^crash 27 days ago$/); passes(L => { L[day(28)].crash = true; });
  blocked(L => { L[day(27)].redflag = true; }, /^warning symptoms 27 days ago$/); passes(L => { L[day(28)].redflag = true; });
});
test('fatigue logged often enough', () => {
  passes(L => each(5, 6, d => { L[d].fatigue = ''; }));
  blocked(L => each(5, 7, d => { L[d].fatigue = ''; }), /^fatigue logged on 11 of the last 14 days, needs 12$/);
  passes(L => each(14, 20, d => { L[d].fatigue = undefined; }));
  blocked(L => each(14, 21, d => { delete L[d].fatigue; }), /^fatigue logged on 20 of the last 28 days, needs 21$/);
});
test('fatigue level', () => {
  passes(L => { L[T].fatigue = 3; });
  blocked(L => { L[T].fatigue = 4; }, /^fatigue is 4 today/);
  passes(L => each(0, 27, d => { L[d].fatigue = 3; }));
  blocked(L => { each(1, 27, d => { L[d].fatigue = 4; }); L[T].fatigue = 3; }, /^typical fatigue this week is 4/);
  blocked(L => each(0, 6, d => { L[d].fatigue = 3; }), /higher this week than the 3 weeks before/);
});
test('energy on days 1 to 3', () => {
  for (const i of [1, 2, 3]) for (const k of ['morningEnergy', 'afternoonEnergy']) {
    blocked(L => { L[day(i)][k] = 2; }, /^energy was below 3/);
    for (const v of ['', undefined]) blocked(L => { L[day(i)][k] = v; }, /^energy not fully logged/);
  }
  passes(L => { L[T].morningEnergy = ''; L[day(4)].morningEnergy = 1; });
});
test('effort logged often enough, and not already up', () => {
  for (const [k, name] of [['physical', 'physical'], ['mental', 'mental']]) for (const from of [1, 8]) {
    passes(L => { L[day(from)][k] = ''; });
    blocked(L => { L[day(from)][k] = ''; L[day(from + 1)][k] = undefined; }, new RegExp(`^${name} effort logged on`));
  }
  for (const k of ['physical', 'mental']) {
    passes(L => { each(1, 7, d => { L[d][k] = 3.3; }); each(8, 14, d => { L[d][k] = 3; }); }); // exactly 1.1 times
    blocked(L => { each(1, 7, d => { L[d][k] = 3.4; }); each(8, 14, d => { L[d][k] = 3; }); }, new RegExp(`^${k} effort has already gone up`));
    passes(L => each(1, 14, d => { L[d][k] = 0; }));
    blocked(L => each(8, 14, d => { L[d][k] = 0; }), /already gone up/);
  }
  // Counted as 0, the blank would drag last week's mean down and hide this rise.
  blocked(L => { each(1, 7, d => { L[d].physical = 4.5; }); L[day(1)].physical = ''; }, /^physical effort has already gone up/);
});
test('resting HR', () => {
  passes((L, G) => { delete G[T]; });
  blocked((L, G) => { delete G[T]; delete G[day(1)]; }, /^no overnight resting HR/);
  blocked((L, G) => { delete G[T].rhr; G[day(1)].rhr = ''; }, /^no overnight resting HR/);
  blocked((L, G) => { each(0, 1, d => { G[d] = { rhrDay: 55 }; }); }, /^no overnight resting HR/); // daytime estimates do not count
  blocked((L, G) => { each(7, 39, d => { delete G[d]; }); }, /^not enough overnight resting HR/); // 6 earlier readings
  passes((L, G) => { each(8, 39, d => { delete G[d]; }); }); // 7
  passes((L, G) => { G[T].rhr = 59; });
  blocked((L, G) => { delete G[T]; G[day(1)].rhr = 60; }, /^resting HR 60 vs usual 55$/);
});
test('HRV only counts when both values exist', () => {
  blocked((L, G) => { delete G[T]; G[day(1)].hrv = 49; }, /^HRV below your range$/);
  passes((L, G) => { G[T].hrv = 50; });
  passes((L, G) => { delete G[T].hrv; }); passes((L, G) => { delete G[T].hrvLow; });
});
test('sparse data holds, with at most 3 reasons', () => {
  const r = decide({ [T]: { fatigue: 1 } }, {}, T, true);
  assert.equal(r.state, 'stable'); assert.equal(r.why.split('; ').length, 3);
  assert.ok(holding({ [T]: { fatigue: 1 } }, {}, T).length > 3);
});
test('inputs are not changed', () => {
  const [L, G] = data(), copy = JSON.stringify([L, G]); decide(L, G, T, true); assert.equal(JSON.stringify([L, G]), copy);
});

// Runs on days 40, 33, 26, 19 and 12 (days ago). Fatigue is 2, but 5, 7 and 4 on the 3 days after each run.
function runs(count = 5, edit = () => {}) {
  const L = {}; for (let i = 0; i <= 45; i++) L[day(i)] = { fatigue: 2, exercise: [] };
  for (let j = 0; j < count; j++) { const i = 40 - 7 * j; L[day(i)].exercise = ['Loop']; [5, 7, 4].forEach((f, k) => { L[day(i - k - 1)].fatigue = f; }); }
  edit(L); return afterActivity(L);
}
test('after each activity: averages by delay', () => {
  const [t] = runs();
  assert.equal(t.name, 'Loop'); assert.equal(t.times, 5);
  assert.deepEqual(t.after, [{ mean: 5, n: 5 }, { mean: 7, n: 5 }, { mean: 4, n: 5 }]);
  assert.deepEqual(t.other, { mean: 2, n: 46 - 20 }); // leaves out the activity days and the 3 days after
});
test('after each activity: needs 5 scored days, and blanks are not 0', () => {
  assert.deepEqual(runs(4)[0].after, [null, null, null]);
  for (const v of ['', undefined, null, ' ']) assert.deepEqual(runs(5, L => { L[day(39)].fatigue = v; })[0].after, [null, { mean: 7, n: 5 }, { mean: 4, n: 5 }]);
  assert.deepEqual(runs(5, L => { delete L[day(38)]; })[0].after[1], null);
  assert.deepEqual(runs(5, L => [39, 32, 25, 18, 11].forEach(i => { L[day(i)].fatigue = 0; }))[0].after[0], { mean: 0, n: 5 });
});
test('after each activity: same tag in another case counts once a day, latest spelling wins', () => {
  const r = runs(5, L => { L[day(12)].exercise = ['loop', 'LOOP']; });
  assert.equal(r.length, 1); assert.equal(r[0].times, 5); assert.equal(r[0].name, 'LOOP');
});
test('after each activity: empty and old records', () => {
  assert.deepEqual(afterActivity({}), []); assert.deepEqual(afterActivity({ [T]: { fatigue: 3 } }), []);
  const L = {}; for (let i = 0; i < 10; i++) L[day(i)] = { fatigue: 3, exercise: ['Walk'] }; // done daily: nothing to compare with
  assert.equal(afterActivity(L)[0].other, null);
});
