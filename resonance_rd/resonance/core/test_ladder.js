// node core/test_ladder.js  -> D-28 per-phrase ladder (levels 0..4), grace window, game over, fps independence
const fs = require('fs'), R = require('./core.js');
let fail = 0;
const ok = (cond, label) => { if (!cond) { fail++; console.log('FAIL:', label); } else console.log('ok:', label); };
const WORLDS = ['cry-me-a-reverb', 'nueva-anormalidad', 'ganimedes'];
const load = w => JSON.parse(fs.readFileSync(__dirname + '/../cuemaps/' + w + '.json'));

/* Drive a run frame by frame; mode(t, run) may move the ship / press. Collects every event. */
function drive(cm, tier, mode, dtFn, opt, until) {
  const run = R.createRun(cm, tier, opt), ev = []; let dt = 1 / 60, t = cm.startMark - 2;
  for (; t < (until || cm.duration); t += dt) {
    if (dtFn) dt = dtFn();
    mode(t, run); R.step(run, t, dt); ev.push(...run.events.splice(0));
    if (run.ladder.over && t > run.ladder.overT + 1.5) break;
  }
  return { run, ev, t };
}
// a ship that is always as far as possible from the next ring, and never presses: every cue is a miss
const missAll = (t, run) => { for (let i = run.next; i < run.cues.length; i++) { const q = run.cues[i]; if (q.type === 'ring') { run.target.x = q.x >= 0 ? -1 : 1; return; } } };
// a seeded random frame time between 30 and 144 fps (same generator as test_bot.js)
const rdtMaker = () => { let seed = 99; return () => { seed = (seed * 16807) % 2147483647; return 1 / (30 + (seed % 115)); }; };

for (const w of WORLDS) {
  const cm = load(w);
  for (const tier of ['easy', 'normal', 'elite']) {
    const tag = (w + ' ' + tier).padEnd(26);

    // 1. a perfect bot never loses a level, never ends, and reaches level 4
    let lowest = 9;
    const d1 = drive(cm, tier, (() => { let b = null; return (t, run) => { if (!b) b = R.makeBot(run, 1, 7); b(t); lowest = Math.min(lowest, run.ladder.level); }; })());
    const L1 = d1.run.ladder;
    ok(!L1.over && L1.downs === 0 && lowest >= R.LADDER_START && L1.level === R.LADDER_MAX, tag + 'perfect bot: no drops, no game over, ends at level ' + L1.level);

    // 2. a level goes up at most once per phrase, and only when that phrase is secured (cannot go hollow any more)
    const ups = d1.ev.filter(e => e.type === 'level' && e.dir === 1).length;
    ok(ups === R.LADDER_MAX - R.LADDER_START, tag + 'perfect bot: exactly ' + (R.LADDER_MAX - R.LADDER_START) + ' level-ups (capped at 4), got ' + ups);
    ok(d1.run.phr.every(p => !p.secured || !p.hollow), tag + 'a secured phrase is never hollow');

    // 3. grace: misses in the first GRACE_S seconds after the start mark never lower the level or end the run...
    const g = drive(cm, tier, missAll, null, null, cm.startMark + R.GRACE_S - 0.05);
    ok(!g.run.ladder.over && g.run.ladder.level === R.LADDER_START && g.run.ladder.downs === 0 && g.run.stats.miss > 0,
      tag + 'grace: ' + g.run.stats.miss + ' misses, level still ' + g.run.ladder.level);

    // 4. ...but missing everything afterwards walks the level down to 0 and then ends the run, never skipping a level
    const m = drive(cm, tier, missAll);
    const lv = m.ev.filter(e => e.type === 'level').map(e => e.level), go = m.ev.filter(e => e.type === 'gameover');
    ok(go.length === 1 && m.run.ladder.over && JSON.stringify(lv) === JSON.stringify([1, 0]), tag + 'miss-all: levels ' + JSON.stringify(lv) + ' then game over at t=' + (go[0] && go[0].t.toFixed(1)));
    const r = R.result(m.run);
    ok(!r.full && r.heard < r.phrases && r.ladder.over, tag + 'game over run is never Full (heard ' + r.heard + '/' + r.phrases + ')');

    // 5. fps independence: a perfect bot ends in the same ladder state at 60 fps fixed and at random 30..144 fps
    const d2 = drive(cm, tier, (() => { let b = null; return (t, run) => { if (!b) b = R.makeBot(run, 1, 7); b(t); }; })(), rdtMaker());
    ok(JSON.stringify(d2.run.ladder) === JSON.stringify(d1.run.ladder), tag + 'same ladder at random frame rates');
  }
}

// 6. an Echo shield absorbs a phrase failure after the opening: no hollow, no level drop. (In the strict opening every
//    miss costs a level whatever the shields: they protect phrases, not the opening.)
{
  const cm = load('cry-me-a-reverb'); let b = null;
  const d = drive(cm, 'normal', (t, run) => { if (!b) b = R.makeBot(run, 1, 7); if (t < cm.startMark + R.STRICT_S + 0.5) b(t); else missAll(t, run); }, null, { shields: 99 });
  ok(!d.run.ladder.over && d.run.ladder.downs === 0 && d.run.phr.every(p => !p.hollow) && d.run.phr.some(p => p.shielded), 'shields: failures after the opening are shielded, ladder untouched');
  const e = drive(cm, 'normal', missAll, null, { shields: 99 });
  ok(e.run.ladder.over, 'shields do not save the strict opening: missing everything still ends the run');
}

// 7. headless simulate() agrees with the frame loop and reports the ladder
{
  const cm = load('ganimedes'), s = R.simulate(cm, 'normal', 1, 7);
  ok(s.ladder && s.ladder.level === R.LADDER_MAX && !s.ladder.over, 'simulate(): perfect bot ends at level 4');
}


// 8. strict opening: one miss inside [GRACE_S, STRICT_S) after the mark costs exactly one level; the same single miss
//    later (inside the phrase's 30% allowance) costs none; one miss inside the grace window costs none
for (const w of WORLDS) {
  const cm = load(w), tier = 'normal';
  const probe = R.createRun(cm, tier), rings = probe.cues.filter(c => c.type === 'ring');
  const one = (c) => { let b = null; return drive(cm, tier, (t, run) => { if (!b) b = R.makeBot(run, 1, 7); b(t); if (Math.abs(t - c.t) < 0.03) run.target.x = c.x >= 0 ? -1 : 1; }); };
  const inStrict = rings.find(c => c.t >= cm.startMark + R.GRACE_S + 0.2 && c.t < cm.startMark + R.STRICT_S - 0.2);
  const inGrace = rings.find(c => c.t >= cm.startMark + 0.2 && c.t < cm.startMark + R.GRACE_S - 0.2);
  const later = rings.find(c => c.t >= cm.startMark + R.STRICT_S + 1 && probe.phr[c.phrase].allowed >= 1);
  if (inStrict) { const d = one(inStrict); ok(d.run.ladder.downs === 1 && d.ev.some(e => e.type === 'level' && e.dir === -1 && Math.abs(e.t - inStrict.t) < 1e-9), w + ' strict: one miss at t=+' + (inStrict.t - cm.startMark).toFixed(1) + 's lowers exactly one level'); }
  else console.log('note:', w, 'has no normal-tier ring in the strict window to probe');
  if (inGrace) { const d = one(inGrace); ok(d.run.ladder.downs === 0, w + ' grace: one miss at t=+' + (inGrace.t - cm.startMark).toFixed(1) + 's costs no level'); }
  if (later) { const d = one(later); ok(d.run.ladder.downs === 0 && !d.run.ladder.over, w + ' after the opening: a single miss inside the 30% allowance costs no level'); }
}

console.log(fail ? ('FAIL (' + fail + ')') : 'PASS');
process.exit(fail ? 1 : 0);
