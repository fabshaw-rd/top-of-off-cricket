// The scorebook: formats, innings, overs, strike, bowling quotas, extras, and the result.
// Plain data throughout, so a match can be saved and restored as JSON.
import * as AI from './ai.js';
import * as FLD from './fielding.js';
import * as PATCH from './patches.js';
import * as PH from './physics.js';
import * as Teams from './teams.js';
import { clamp, makeRng } from './util.js';

const DIFF = {
  easy:   { key: 'easy',   name: 'Club',          W: 0.155, aiBat: 1.75, aiPace: 0.84, aiScatter: 1.5,  markerAt: 0.0,  catchBat: 0.84, catchBowl: 1.0, ease: 0.20, boost: 1.03, field: 0.85 },
  medium: { key: 'medium', name: 'First class',   W: 0.078, aiBat: 1.00, aiPace: 0.93, aiScatter: 1.1,  markerAt: 0.55, catchBat: 0.94, catchBowl: 0.97 },
  hard:   { key: 'hard',   name: 'International', W: 0.054, aiBat: 0.82, aiPace: 1.00, aiScatter: 0.85, markerAt: 1.0,  catchBat: 1.0,  catchBowl: 0.93 },
  // the Daily Chase is played at one level by everybody (daily.js): about a third of the way from First class down to Club
  daily:  { key: 'daily',  name: 'Daily Chase',   W: 0.105, aiBat: 1.00, aiPace: 0.90, aiScatter: 1.24, markerAt: 0.35, catchBat: 0.90, catchBowl: 1.0, ease: 0.72, boost: 1.01, field: 0.95 },
};

// overs: per innings (0 = no limit, a Test). perBowler and pp are worked out from the overs when not given.
const FORMATS = {
  t20:   { key: 't20',   name: 'T20I',  title: 'Twenty20 International', blurb: '20 overs a side', overs: 20, perBowler: 4, pp: 6 },
  odi:   { key: 'odi',   name: 'ODI',   title: 'One-Day International',  blurb: '50 overs a side', overs: 50, perBowler: 10, pp: 10 },
  test:  { key: 'test',  name: 'Test',  title: 'Test match',             blurb: 'Two innings each', overs: 0 },
  short: { key: 'short', name: 'Short', title: 'Short game',             blurb: 'A quick one', overs: 5 },
};

// How settled a batsman is, 0 to 1. It comes from middling the ball along the ground and turning the strike over, and goes
// when he plays and misses. Hitting it in the air does nothing for it.
const CONF = { start: 0.25, middled: 0.08, missed: -0.10, clean: 0.60 };      // clean: how good a contact counts as middled

function mkInnings(side, team) {
  const inn = {
    side, runs: 0, wkts: 0, balls: 0,
    extras: { wd: 0, nb: 0, b: 0, lb: 0 },
    bat: team.players.map((p) => ({ id: p.id, name: p.name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, came: false, confidence: CONF.start })),
    striker: 0, nonStriker: 1, next: 2,
    bowl: {}, bowler: null, lastBowler: null,
    sent: 0,                                       // every ball bowled, wides and no-balls too
    over: [], overRuns: 0, overs: [], freeHit: false, fow: [], declared: false,
    reviews: { bat: 0, field: 0 },                 // decision reviews each side has left this innings
  };
  inn.bat[0].came = inn.bat[1].came = true;
  return inn;
}
const setFrom = (b) => Math.round(Math.max(CONF.start, 1 - Math.exp(-((b.balls || 0) + 0.4 * (b.runs || 0)) / 22)) * 1000) / 1000;
const other = (side) => (side === 'user' ? 'ai' : 'user');

// The toss, before there is a match: the coin and the other captain's mind follow from the seed the match is going to have.
class Toss {
  constructor(cfg) { this.cfg = cfg; this.rng = makeRng(cfg.seed).fork('toss'); }
  flip() { return this.rng.chance(0.5) ? 'H' : 'T'; }
  // the computer's captain has won it and reads the pitch: bowl on a green one, bat on a dry one
  aiBats() { const c = this.cfg; return this.rng.chance(c.pitch === 'green' ? 0.22 : c.pitch === 'dusty' ? 0.82 : c.format === 'test' ? 0.75 : c.format === 'odi' ? 0.55 : 0.4); }
}
// a surprise: whatever the sky happens to be doing on the day
const pickWeather = (seed) => makeRng(seed).fork('sky').pick(['sunny', 'golden', 'overcast', 'hazy']);

class Match {
  // o: { seed, format, overs, days, dayOvers, user, opp, userBatsFirst, difficulty, pitch, autoRun, auto,
  //      stock: the sides as they come with the game, not as the player has edited them,
  //      orders: { inn, bowlers: [an id an over], fields: [one an over], balls: [[a delivery, ...] an over] }, for an innings in the field
  //      that the computer has settled beforehand (daily.js) }
  constructor(o) {
    this.o = o;
    // All the luck of the match: one generator, from one seed. The same seed and the same presses give the same match. (The
    // caller picks the seed; without one it is always the same.)
    o.seed = (o.seed >>> 0) || 1; this.rng = makeRng(o.seed);
    this.fmt = FORMATS[o.format] || FORMATS.short;
    this.isTest = this.fmt.key === 'test';
    this.overs = this.isTest ? 0 : this.fmt.key === 'short' ? (o.overs || 5) : this.fmt.overs;
    this.days = this.isTest ? clamp(o.days || 3, 1, 5) : 0;
    this.dayOvers = this.isTest ? (o.dayOvers || 30) : 0;
    this.matchOvers = this.days * this.dayOvers;                // all the play there is in a Test
    // a five-day Test is played at a crawl; a shortened one has to get on with it to reach a result
    this.tempo = 0.36 + 0.3 * Math.pow(1 - clamp(this.matchOvers / 300, 0, 1), 1.2);
    this.followOnMin = this.isTest ? Math.max(30, Math.round(200 * Math.pow(clamp(this.matchOvers / 450, 0.1, 1), 0.7) / 5) * 5) : 0;
    this.diff = DIFF[o.difficulty] || DIFF.medium;
    this.pitch = o.pitch || 'flat';
    this.teams = { user: Teams.build(o.user, o.stock), ai: Teams.build(o.opp, o.stock) };
    const first = o.userBatsFirst ? 'user' : 'ai';
    this.reviewsEach = this.isTest ? 3 : this.fmt.key === 'odi' ? 2 : 1;
    this.autoPlay = false;                          // true while overs are being simulated: the computer plays both sides
    this.innings = [this.newInnings(first), this.newInnings(other(first))];
    this.cur = 0; this.target = null; this.targetInn = -1; this.next = null; this.done = false; this.result = null;
    this.userField = 'balanced';
    this.customField = null;                        // nine places the player chose himself
    this.patches = PATCH.make();                    // where the ball has been landing, all match long
    this.maxPerBowler = this.isTest ? 1e9 : this.fmt.perBowler || Math.ceil(this.overs / 5);
    this.ppOvers = this.isTest ? 0 : o.ppOvers !== undefined ? o.ppOvers : this.fmt.pp || Math.max(1, Math.ceil(this.overs * 0.3));
    this.fullOvers = this.overs;
    // the weather may have its say: decided now, so a saved match plays out the same
    if (o.rainPlan === undefined) {
      const p = this.isTest || o.auto || o.noRain || this.overs < 5 ? 0 : { overcast: 0.45, showers: 0.75, sunny: 0.07, hazy: 0 }[o.weather || 'sunny'] || 0;
      const r = this.rng;
      o.rainPlan = r.chance(p) ? { inn: r.chance(0.5) ? 0 : 1, atOver: Math.max(1, Math.floor(this.overs * r.range(0.25, 0.75))),
        lost: Math.max(1, Math.round(this.overs * r.range(0.15, 0.40))), done: false } : null;
    }
    if (o.overs1) { this.overs = o.overs1; this.maxPerBowler = Math.max(1, Math.ceil(this.overs / 5)); }
  }

  // ---- Duckworth-Lewis-Stern, near enough: resources left with u overs to come and w wickets down, out of 100
  resources(u, w) {
    const F = [1, 0.93, 0.85, 0.74, 0.62, 0.49, 0.37, 0.26, 0.16, 0.08], Z0 = 277.8, b = 0.0347;
    const z = (uu, ww) => ww >= 10 ? 0 : Z0 * F[ww] * (1 - Math.exp(-b * uu / F[ww]));
    return 100 * z(u, w) / z(50, 0);
  }
  // Rain: overs lost. Before the chase both sides lose them; in the chase the target is reset by resources.
  rainCut(lost) {
    const inn = this.inn, oversLeft = this.overs - inn.balls / 6;
    lost = Math.min(lost, Math.floor(oversLeft) - 1);
    if (lost < 1) return null;
    const out = { lost, before: this.overs };
    if (this.cur === 0) {
      // the first innings is cut short: work out what the side batting second will need when it comes
      const R1 = this.resources(this.overs, 0) - this.resources(oversLeft, inn.wkts) + this.resources(oversLeft - lost, inn.wkts);
      this.overs -= lost; this.o.overs1 = this.overs;
      this.dl = { R1, R2: this.resources(this.overs, 0) };
      out.overs = this.overs;
    } else {
      const R1 = this.dl ? this.dl.R1 : this.resources(this.fullOvers, 0);
      const R2 = this.resources(this.overs, 0) - this.resources(oversLeft, inn.wkts) + this.resources(oversLeft - lost, inn.wkts);
      this.overs -= lost; this.o.overs1 = this.overs;
      this.dl = { R1, R2 };
      this.target = Math.floor(this.innings[0].runs * R2 / R1) + 1;
      out.overs = this.overs; out.target = this.target;
    }
    this.dlsUsed = true; this.o.dlsUsed = true;
    this.maxPerBowler = Math.max(1, Math.ceil(this.overs / 5));
    return out;
  }
  // the chasing side's target once the first innings is done, with any rain allowed for
  dlsTarget(first) { return this.dl && this.dl.R2 < this.dl.R1 ? Math.floor(first * this.dl.R2 / this.dl.R1) + 1 : first + 1; }

  // ---- the bowler's legs: each over in a spell takes something out of him; a rest gives it back
  spellOf(id) {
    const inn = this.inn, ov = inn.overs, f = inn.bowl[id];
    if (!f || !f.balls) return 0;
    let n = 0;
    for (let i = ov.length - 1; i >= 0; i -= 2) { if (ov[i] && ov[i].bowlerId === id) n++; else break; }
    if (!n && ov.length >= 2 && ov[ov.length - 2] && ov[ov.length - 2].bowlerId === id) n = 1;
    return n;
  }
  fatigue(id) {
    const p = this.bowlTeam.players.find((x) => x.id === id), spin = p && AI.isSpin(p.bowl);
    return clamp((this.spellOf(id) - (spin ? 4 : 2)) * (spin ? 0.07 : 0.14), 0, 0.75);
  }

  // ---- what the man with the ball has left for this over: a full tank at the start of it, less a little if he is into a long spell.
  // Every effort ball takes a bit over a third (ai.js), so there are two in an over, and one when he is tired.
  staminaOf(id) {
    const inn = this.inn, t = inn.tank;
    return t && t.id === id && t.over === inn.overs.length ? t.left : Math.round((1 - 0.45 * this.fatigue(id)) * 1000) / 1000;
  }

  newInnings(side) { const i = mkInnings(side, this.teams[side]); i.reviews.bat = i.reviews.field = this.reviewsEach; return i; }
  get inn() { return this.innings[this.cur]; }
  get batTeam() { return this.teams[this.inn.side]; }
  get bowlTeam() { return this.teams[other(this.inn.side)]; }
  // in a two-player match both sides are people
  get userBats() { return !this.o.auto && !this.autoPlay && (this.inn.side === 'user' || !!this.o.versus); }
  get userBowls() { return !this.o.auto && !this.autoPlay && (this.inn.side === 'ai' || !!this.o.versus); }
  get userInnings() { return !this.o.auto && this.inn.side === 'user'; }
  get totalBalls() { return this.isTest ? 1e9 : this.overs * 6; }
  get bowled() { let n = 0; for (const i of this.innings) n += i.balls; return n; }       // balls in the whole match
  get matchBallsLeft() { return this.matchOvers * 6 - this.bowled; }
  get ballsLeft() { return this.isTest ? this.matchBallsLeft : this.totalBalls - this.inn.balls; }
  get day() { return this.isTest ? Math.min(this.days, Math.floor(this.bowled / (this.dayOvers * 6)) + 1) : 0; }
  get overNo() { return Math.floor(this.inn.balls / 6); }
  get powerplay() { return this.overNo < this.ppOvers; }
  get death() { return !this.isTest && this.ballsLeft <= Math.max(6, Math.round(this.totalBalls * 0.2)); }
  get lastInnings() { return this.target !== null && this.targetInn === this.cur; }
  // runs each side has made in the match so far
  totals() { const t = { user: 0, ai: 0 }; for (const i of this.innings) t[i.side] += i.runs; return t; }
  // in a Test: how far ahead (+) or behind (-) the batting side is
  lead() { const t = this.totals(), s = this.inn.side; return t[s] - t[other(s)]; }
  // what to call this innings on a scorecard
  inningsName(i) {
    const inn = this.innings[i], name = this.teams[inn.side].name;
    if (!this.isTest) return name;
    let n = 0; for (let k = 0; k <= i; k++) if (this.innings[k].side === inn.side) n++;
    return name + (n === 1 ? ', first innings' : ', second innings');
  }

  oversText(balls) { return Math.floor(balls / 6) + '.' + (balls % 6); }

  // Does the computer send this leg-before decision upstairs? It usually knows when it is right.
  aiReviews(L) { return (this.orders ? this.rng.fork('review ' + this.ballNo) : this.rng).chance((L.given ? L.verdict === 'notout' : L.verdict === 'out') ? 0.7 : L.close ? 0.1 : 0); }

  // What the computer settled beforehand for this innings, if it did; and which ball this is, for its luck. With orders that is the over
  // and the ball of it, so that a wide in the second over makes nothing different in the third.
  get orders() { const D = this.o.orders; return D && D.inn === this.cur ? D : null; }
  get ballNo() { return this.cur + '.' + (this.orders ? this.overNo + '.' + this.inn.over.length : this.inn.sent || 0); }

  // ---- bowling changes
  bowlerOptions() {
    const inn = this.inn;
    return this.bowlTeam.players.filter((p) => p.bowl).map((p) => {
      const fig = inn.bowl[p.id];
      const done = fig ? Math.ceil(fig.balls / 6) : 0;
      return { id: p.id, name: p.name, label: p.bowl.label, type: p.bowl.type, kmh: Math.round(p.bowl.pace * 3.6), skill: p.bowl.skill,
               fig: fig || null, ok: p.id !== inn.lastBowler && done < this.maxPerBowler,
               why: p.id === inn.lastBowler ? 'Bowled the last over' : done >= this.maxPerBowler ? 'Quota finished' : this.fatigue(p.id) > 0.3 ? 'Tiring after a long spell' : '' };
    });
  }
  suggestBowler(rng) {
    const all = this.bowlerOptions(), opts = all.filter((b) => b.ok), D = this.orders;
    if (D && D.bowlers[this.overNo]) return D.bowlers[this.overNo];
    if (!opts.length) return all[0].id;
    const age = this.ballAge();
    const wantSpin = this.isTest ? age > 28 : !this.powerplay && !this.death;
    const least = Math.min.apply(null, all.map((b) => (b.fig ? b.fig.balls / 6 : 0)));
    const score = (b) => {
      const spin = b.type === 'offspin' || b.type === 'legspin';
      const used = b.fig ? b.fig.balls / 6 : 0;
      // in a Test nobody runs out of overs, so the work is shared out, the better bowlers getting more of it
      if (this.isTest) return (spin === wantSpin ? 1.2 : 0) + b.skill * 4 - (used - least) * 0.3 + (rng ? rng() * 0.8 : 0) - this.fatigue(b.id) * 5;
      return (spin === wantSpin ? 2 : 0) + (b.type === 'fast' && !wantSpin ? 1 : 0) - used * 0.8 + (rng ? rng() * 0.6 : 0) - this.fatigue(b.id) * 4;
    };
    opts.sort((a, b) => score(b) - score(a));
    return opts[0].id;
  }
  setBowler(id) {
    const inn = this.inn;
    const p = this.bowlTeam.players.find((x) => x.id === id);
    inn.bowler = id; this.userAround = false;
    if (!inn.bowl[id]) inn.bowl[id] = { id, name: p.name, balls: 0, runs: 0, wkts: 0 };
  }
  get needBowler() { return this.inn.bowler === null; }
  // overs on the ball: a Test side takes a new one after 80
  ballAge() { const ov = this.orders ? this.overNo + Math.min(this.inn.over.length, 5) / 6 : this.inn.balls / 6; return this.isTest ? ov % 80 : ov; }

  // The state of the ball in use, { shine, scuff }: it changes with every ball bowled, faster on a hard pitch than a green one and fastest on a dusty
  // one. Nothing is kept for it, as it follows from how long this ball has been in use: a new innings and a Test side's new ball start it again.
  get ballCondition() { const g = Teams.GROUNDS.find((x) => x.key === this.o.ground); return PH.ballCondition(this.ballAge(), PH.SURF[this.pitch].wear * (g && g.harsh || 1) * (this.isTest ? PH.WEAR.red : 1)); }
  // Whose feet have been down the pitch, an over at a time from the start of the match: [the end he bowled from (1 or -1), his arm (1 or -1)]
  get footwork() {
    const all = [];
    for (const inn of this.innings) {
      const men = this.teams[other(inn.side)].players, off = Math.max(0, Math.floor(inn.balls / 6) - inn.overs.length), add = (i, man) => { if (man && man.bowl) all.push([(i + off) % 2 ? -1 : 1, man.bowl.arm || 1]); };
      inn.overs.forEach((o, i) => add(i, men.find((p) => (o.bowlerId ? p.id === o.bowlerId : p.name === o.bowler)))); if (inn.bowler) add(inn.overs.length, men.find((p) => p.id === inn.bowler));
    }
    return all;
  }

  // ---- field settings
  fieldOptions() { return (this.powerplay ? ['attack'] : FLD.ORDER.slice()).concat(this.customField ? ['custom'] : []); }
  // how many may stand outside the circle just now
  get maxDeep() { return this.powerplay ? 2 : 5; }
  customOk(list) { return list && list.filter(FLD.isDeep).length <= this.maxDeep; }
  cycleField() {
    const opts = this.fieldOptions();
    const i = opts.indexOf(this.userField);
    this.userField = opts[(i + 1) % opts.length];
    return this.userField;
  }
  currentField() {
    const spin = AI.isSpin(this.bowlerPlayer().bowl);
    if (this.userBowls) {
      if (this.userField === 'custom' && this.customOk(this.customField)) return this.customField;
      if (this.powerplay) return 'attack';
      if (this.userField === 'custom') return 'balanced';
      return this.userField === 'attack' && this.fieldOptions().indexOf('attack') < 0 ? 'balanced' : this.userField;
    }
    if (this.orders) return this.orders.fields[this.overNo] || 'defend';
    if (this.o.fieldPlan) return this.o.fieldPlan;
    if (this.isTest) return this.ballAge() < 12 || this.inn.wkts >= 7 ? 'attack' : this.aggression() > 0.6 ? 'spread' : 'balanced';
    if (this.powerplay) return 'attack';
    if (this.death || this.aggression() > 0.82) return 'defend';
    return spin ? 'spread' : 'balanced';
  }

  // How hard the batting side should go: 0.2 shutting up shop .. 1 flat out.
  aggression() {
    const inn = this.inn;
    const left = this.ballsLeft, wk = 10 - inn.wkts;
    if (this.isTest) {
      const oversLeft = left / 6;
      let a = this.tempo;                                         // Test match tempo: wait for the bad ball
      if (this.lastInnings) {
        const rr = (this.target - inn.runs) / Math.max(1, oversLeft);
        const easy = 2.6 + a * 2.2;                               // what this tempo scores without trying
        if (rr > easy) a = rr <= easy + 4.5 && wk >= 4 ? clamp(a + (rr - easy) * 0.11, a, 0.88) : 0.22;   // go for it, or bat out the draw
      } else if (this.cur === 2 && this.lead() > 0 && oversLeft < this.matchOvers * 0.4) a = Math.max(a, 0.66);   // quick runs before a declaration
      return a;
    }
    const rho = left / Math.max(1, wk);                         // balls available per wicket in hand
    let a = clamp(1.02 - rho / 34, 0.38, 0.97);
    if (this.lastInnings) {
      const need = this.target - inn.runs;
      const rr = need / Math.max(1, left) * 6;
      const want = clamp(0.42 + (rr - 6) * 0.1, 0.3, 1);       // what the asking rate demands
      a = rr < 6.5 ? Math.min(a, Math.max(want, 0.42)) : Math.max(a, want);
    }
    return a;
  }

  bowlerPlayer() { return this.bowlTeam.players.find((p) => p.id === this.inn.bowler); }

  // Everything the simulation needs to play the next ball.
  ballCtx() {
    const D = this.orders && this.orders.balls[this.overNo], inn = this.inn, bt = this.batTeam, ft = this.bowlTeam;
    const s = bt.players[inn.striker], n = bt.players[inn.nonStriker];
    const bp = this.bowlerPlayer();
    const keeper = ft.players.find((p) => p.keeper);
    const rest = ft.players.filter((p) => p !== bp && p !== keeper);
    return {
      striker: { id: s.id, name: s.name, skill: s.skill * (AI.isSpin(bp.bowl) ? s.vsSpin || 1 : 1), power: s.power, hand: s.hand || 1, style: s.style, tech: s.tech, conf: this.confidence(inn.bat[inn.striker]) },
      nonStriker: { id: n.id, name: n.name, skill: n.skill, power: n.power, hand: n.hand || 1, style: n.style, tech: n.tech },
      bowler: this.tiredBowler(bp),
      names: [bp.name, keeper.name].concat(rest.map((p) => p.name)),
      field: this.currentField(), fieldSkill: ft.fieldSkill,
      freeHit: inn.freeHit, ball: this.ballCondition,
      aggr: this.userBats ? 0.6 : Math.min(1, this.aggression() * (s.tempo || 1)), death: this.death,
      userBats: this.userBats, userBowls: this.userBowls, autoRun: !!this.o.autoRun,
      around: this.userBowls ? !!this.userAround : undefined,
      cond: this.conditions(),
      userCtl: this.userBowls && !!this.manualField,
      stamina: this.staminaOf(bp.id), patches: this.patches, end: this.overNo % 2 ? -1 : 1,
      order: D ? D[inn.over.length % D.length] : undefined,
      n: this.ballNo,                                            // which ball of the match this is: its luck follows from that (sim.js)
    };
  }

  // What the day is doing to the ball: swing in the air, movement off the seam, turn off a wearing pitch.
  // Under lights the dew comes down in the second innings and the ball gets harder to grip.
  get weather() { return this.o.weather || 'sunny'; }
  get night() { return !!this.o.night && !this.isTest; }
  get wear() { return this.isTest ? clamp(this.bowled / Math.max(1, this.matchOvers * 6), 0, 1) : this.cur ? 0.12 : 0; }
  get dew() { return this.night && this.cur === 1 && this.inn.balls >= 18; }
  conditions() {
    const w = this.weather === 'showers' ? 'overcast' : this.weather, wear = this.wear;            // (light rain about: what cloud does, the ball does)
    let swing = w === 'overcast' ? 1.45 : w === 'hazy' ? 0.88 : 1, seam = w === 'overcast' ? 1.25 : 1, turn = 1 + 0.65 * wear;
    seam *= 1 - 0.35 * wear;
    if (this.night) swing *= this.cur === 0 ? 1.1 : 1;
    if (this.dew) { turn *= 0.78; swing *= 0.85; }
    // what the day leaves of reverse swing, once the ball is old enough for it (physics.js): it likes a dry one, and goes with the dew
    const reverse = this.dew ? 0 : (w === 'overcast' ? 0.6 : w === 'hazy' ? 1.15 : 1) * (1 + 0.6 * wear);
    const air = (w === 'overcast' ? 1.02 : w === 'hazy' ? 0.97 : 1) * (this.night ? 1.01 : 1);       // thin on a hot day, thick on a cold one
    return { swing, seam, turn, wear, dew: this.dew, weather: w, night: this.night, reverse, air };
  }

  // How well set a batsman is, 0 to 1. (A match saved before this was kept ball by ball gets it from his balls and runs.)
  confidence(b) {
    if (!b) return 0;
    if (b.confidence === undefined) b.confidence = setFrom(b);
    return b.confidence;
  }
  settle(b, o) {
    const s = o.shot; let d = 0;
    if (s && s.kind === 'miss') d = CONF.missed;
    else if (o.touchedBat && (o.bat === 1 || (s && s.kind === 'hit' && s.type !== 'loft' && s.quality >= CONF.clean))) d = CONF.middled;
    if (d) b.confidence = Math.round(clamp(this.confidence(b) + d, 0, 1) * 1000) / 1000;
  }
  tiredBowler(bp) {
    const f = this.fatigue(bp.id);
    return f ? Object.assign({}, bp.bowl, { pace: bp.bowl.pace * (1 - 0.08 * f), skill: bp.bowl.skill * (1 - 0.15 * f), tired: f }) : bp.bowl;
  }

  simDiff() {
    const d = this.diff;
    return { W: d.W, aiBat: d.aiBat, aiPace: d.aiPace, aiScatter: d.aiScatter, markerAt: d.markerAt, ease: d.ease || 1, boost: d.boost || 1, field: d.field || 1,
             catching: this.o.auto ? 0.95 : this.userBats ? d.catchBat : d.catchBowl };
  }

  // Enter one ball in the book. Returns what changed.
  apply(o) {
    const inn = this.inn; inn.sent = (inn.sent || 0) + 1;
    const st = inn.bat[inn.striker], ns = inn.bat[inn.nonStriker];
    const bw = inn.bowl[inn.bowler];
    const wasFreeHit = inn.freeHit;
    const dayWas = this.day;
    inn.runs += o.total; inn.overRuns += o.total;
    inn.extras.wd += o.wd; inn.extras.nb += o.nb; inn.extras.b += o.b; inn.extras.lb += o.lb;
    if (!o.wide) st.balls++;
    this.settle(st, o);
    st.runs += o.bat;
    if (o.bat && o.boundary === 4) st.fours++;
    if (o.bat && o.boundary === 6) st.sixes++;
    bw.runs += o.bat + o.wd + o.nb;
    if (o.effort) inn.tank = { id: bw.id, over: inn.overs.length, left: Math.round(o.stamina * 1000) / 1000 };
    if (o.legal) { inn.balls++; bw.balls++; }

    let chip, kind = 'run';
    if (o.wicket) { chip = 'W'; kind = 'wkt'; }
    else if (o.wide) { chip = (o.wd > 1 ? o.wd : '') + 'wd'; kind = 'extra'; }
    else if (o.noBall) { chip = (o.total > 1 ? (o.total - 1) + '+' : '') + 'nb'; kind = 'extra'; }
    else if (o.b) { chip = o.b + 'b'; kind = 'extra'; }
    else if (o.lb) { chip = o.lb + 'lb'; kind = 'extra'; }
    else { chip = o.bat === 0 ? '•' : String(o.bat); kind = o.boundary === 6 ? 'six' : o.boundary === 4 ? 'four' : o.bat ? 'run' : 'dot'; }
    if (!inn.over.length || !inn.sentDown) inn.sentDown = [];
    inn.over.push({ t: chip, k: kind });
    inn.sentDown.push([Math.round(o.kmh || 0), o.delivery || '']);                       // this over's balls, how fast and what they were; kept until the next one starts
    // the ball by ball record behind the broadcast graphics: [batsman, bowler, runs off the bat, boundary, out, pitched x, z, went x, z]
    (inn.log || (inn.log = [])).push([inn.striker, bw.id, o.bat, o.boundary || 0, o.wicket ? 1 : 0,
      o.pitchAt ? Math.round(o.pitchAt.x * 100) / 100 : null, o.pitchAt ? Math.round(o.pitchAt.z * 100) / 100 : null,
      o.hitTo ? Math.round(o.hitTo.x * 10) / 10 : null, o.hitTo ? Math.round(o.hitTo.z * 10) / 10 : null]);

    const res = { chip, kind, overEnd: false, inningsEnd: false, matchEnd: false, newBatsman: null, wicket: null, stumps: 0, declared: false };

    // who is at which end
    let sEnd = o.ends[st.id], nEnd = o.ends[ns.id];
    if (o.wicket) {
      inn.wkts++;
      const outIsStriker = o.wicket.id === st.id;
      const out = outIsStriker ? st : ns;
      out.out = { how: o.wicket.how, fielder: o.wicket.fielder, keeper: o.wicket.keeper, cb: o.wicket.cb, bowler: bw.name };
      if (o.wicket.how !== 'run out') bw.wkts++;
      inn.fow.push({ runs: inn.runs, wkt: inn.wkts, name: out.name, balls: inn.balls });
      res.wicket = { name: out.name, runs: out.runs, balls: out.balls, text: this.dismissalText(out) };
      if (inn.wkts < 10 && inn.next < inn.bat.length) {
        const ni = inn.next;
        inn.bat[ni].came = true;
        while (inn.next < inn.bat.length && inn.bat[inn.next].came) inn.next++;
        res.newBatsman = inn.bat[ni].name;
        const survivorEnd = outIsStriker ? nEnd : sEnd;
        const newEnd = o.wicket.how === 'run out' ? -survivorEnd : 1;
        const survivorIdx = outIsStriker ? inn.nonStriker : inn.striker;
        if (newEnd === 1) { inn.striker = ni; inn.nonStriker = survivorIdx; }
        else { inn.striker = survivorIdx; inn.nonStriker = ni; }
        sEnd = 1; nEnd = -1;
      }
    } else if (sEnd === -1 && nEnd === 1) {
      const t = inn.striker; inn.striker = inn.nonStriker; inn.nonStriker = t;
    }

    inn.freeHit = o.noBall || (wasFreeHit && !o.legal);

    const chased = this.lastInnings && inn.runs >= this.target;
    const timeUp = this.isTest && this.matchBallsLeft <= 0;
    if (o.legal && inn.balls % 6 === 0 && !chased) {
      res.overEnd = true;
      const t = inn.striker; inn.striker = inn.nonStriker; inn.nonStriker = t;   // change of ends
      inn.overs.push({ chips: inn.over, runs: inn.overRuns, bowler: bw.name, bowlerId: inn.bowler });
      inn.over = []; inn.overRuns = 0;
      inn.lastBowler = inn.bowler; inn.bowler = null;
      const rp = this.o.rainPlan;
      if (rp && !rp.done && this.cur === rp.inn && inn.balls / 6 >= rp.atOver && !this.o.auto) {
        rp.done = true;
        const cut = this.rainCut(rp.lost);
        if (cut) res.rain = cut;
      }
    }
    if (inn.wkts >= 10 || inn.balls >= this.totalBalls || chased || timeUp) this.closeInnings(res);
    else if (this.isTest) {
      if (res.overEnd && this.day > dayWas) res.stumps = dayWas;                 // close of play
      if (res.overEnd && !this.userInnings && this.shouldDeclare()) { inn.declared = true; res.declared = true; this.closeInnings(res); }
    }
    return res;
  }

  closeInnings(res) {
    const inn = this.inn;
    res.inningsEnd = true;
    if (inn.over.length) {
      const bw = inn.bowl[inn.bowler] || { name: '' };
      inn.overs.push({ chips: inn.over, runs: inn.overRuns, bowler: bw.name }); inn.over = []; inn.overRuns = 0;
    }
    inn.bowler = null;
    this.next = this.plan();
    if (this.next.end) { res.matchEnd = true; this.finishMatch(); }
    else if (this.next.target) { this.target = this.next.target; this.targetInn = this.cur + 1; }
  }

  // What follows the innings that has just closed.
  plan() {
    const inn = this.inn, side = inn.side, k = this.cur;
    if (!this.isTest) return k === 0 ? { side: other(side), target: this.dlsTarget(inn.runs) } : { end: true };
    const t = this.totals();
    const finished = inn.wkts >= 10 || inn.declared;
    if (k === 3) return { end: true };
    if (k === 2 && finished && t[side] < t[other(side)]) return { end: true };       // beaten by an innings
    if (this.matchBallsLeft <= 0) return { end: true };                               // out of time: a draw
    if (k === 0) return { side: other(side) };
    if (k === 1) {
      const lead = t[other(side)] - t[side];
      return { side: other(side), followOn: lead >= this.followOnMin ? { by: other(side), lead } : null };
    }
    return { side: other(side), target: t[side] - t[other(side)] + 1 };
  }

  // followOn: the side that batted first sends the other straight back in.
  startNextInnings(followOn) {
    const nx = this.next;
    if (!nx || nx.end) return;
    if (this.cur + 1 < this.innings.length) this.cur++;
    else {
      const side = followOn && nx.followOn ? other(nx.side) : nx.side;
      this.innings.push(this.newInnings(side));
      this.cur++;
    }
    this.next = null;
  }
  startSecondInnings() { this.startNextInnings(false); }
  // the computer's call on the follow-on: it nearly always enforces it
  aiFollowOn() { return !!(this.next && this.next.followOn) && this.matchBallsLeft > this.matchOvers * 6 * 0.2; }

  // A captain closing his innings to leave time to bowl the other side out.
  canDeclare() { return this.isTest && !this.done && this.cur < 3 && !this.lastInnings; }
  shouldDeclare() {
    if (!this.canDeclare()) return false;
    const inn = this.inn, k = this.cur, M = this.matchOvers, left = this.matchBallsLeft / 6, ov = inn.balls / 6;
    const lead = this.lead();
    const rate = 2.6 + this.tempo * 5;                           // roughly what a side scores an over at this tempo
    if (k === 0) return ov >= M * 0.28;
    if (k === 1) return (lead > this.followOnMin * 0.5 && ov >= M * 0.2) || ov >= M * 0.27;
    return lead > 0 && left >= 5 && lead / left >= rate * 1.25;  // enough on the board that the chase is out of reach
  }
  declare() {
    if (!this.canDeclare()) return null;
    const res = { overEnd: false, inningsEnd: false, matchEnd: false, declared: true };
    this.inn.declared = true;
    this.closeInnings(res);
    return res;
  }

  finishMatch() {
    this.done = true;
    const nameOf = (side) => this.teams[side].name;
    const last = this.inn, side = last.side, t = this.totals();
    const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    if (this.lastInnings && last.runs >= this.target) {
      const w = 10 - last.wkts;
      this.result = { winner: side, text: nameOf(side) + ' won by ' + plural(w, 'wicket'),
                      sub: this.isTest ? '' : 'with ' + plural(this.totalBalls - last.balls, 'ball') + ' to spare' };
    } else if (this.isTest) {
      const finished = last.wkts >= 10 || last.declared;
      if (this.cur === 3 && finished && t.user === t.ai) this.result = { winner: null, text: 'Match tied', sub: 'Scores level' };
      else if (this.cur === 3 && finished) this.result = { winner: other(side), text: nameOf(other(side)) + ' won by ' + plural(t[other(side)] - t[side], 'run'), sub: '' };
      else if (this.cur === 2 && finished && t[side] < t[other(side)]) {
        this.result = { winner: other(side), text: nameOf(other(side)) + ' won by an innings and ' + plural(t[other(side)] - t[side], 'run'), sub: '' };
      } else this.result = { winner: null, draw: true, text: 'Match drawn', sub: 'Time ran out' };
    } else if (this.dlsUsed && this.lastInnings) {
      const par = this.target - 1;
      if (last.runs === par) this.result = { winner: null, text: 'Match tied', sub: 'Level on DLS' };
      else this.result = { winner: this.innings[0].side, text: nameOf(this.innings[0].side) + ' won by ' + plural(par - last.runs, 'run'), sub: 'DLS method' };
    } else if (last.runs === this.innings[0].runs) {
      this.result = { winner: null, text: 'Match tied', sub: 'Scores level at ' + last.runs };
    } else {
      const m = this.innings[0].runs - last.runs;
      this.result = { winner: this.innings[0].side, text: nameOf(this.innings[0].side) + ' won by ' + plural(m, 'run'), sub: '' };
    }
  }

  dismissalText(b) {
    const o = b.out;
    if (!o) return b.came ? 'not out' : '';
    if (o.how === 'bowled') return 'b ' + o.bowler;
    if (o.how === 'lbw') return 'lbw b ' + o.bowler;
    if (o.how === 'caught') return o.cb ? 'c & b ' + o.bowler : 'c ' + (o.keeper ? '†' : '') + o.fielder + ' b ' + o.bowler;
    if (o.how === 'stumped') return 'st †' + o.fielder + ' b ' + o.bowler;
    if (o.how === 'run out') return 'run out' + (o.fielder ? ' (' + o.fielder + ')' : '');
    return o.how;
  }

  runRate(inn) { inn = inn || this.inn; return inn.balls ? inn.runs / inn.balls * 6 : 0; }
  chase() {
    if (!this.lastInnings) return null;
    const inn = this.inn, need = this.target - inn.runs, left = this.ballsLeft;
    return { need, left, rrr: left ? need / left * 6 : 0 };
  }

  toJSON() {
    return { o: this.o, innings: this.innings, cur: this.cur, target: this.target, targetInn: this.targetInn, next: this.next,
             done: this.done, result: this.result, userField: this.userField, customField: this.customField, dl: this.dl || null, rng: this.rng.state(), patches: PATCH.pack(this.patches) };
  }
  static fromJSON(j) {
    const m = new Match(j.o); m.rng.restore(j.rng); m.patches = PATCH.unpack(j.patches);
    m.dlsUsed = !!j.o.dlsUsed; m.dl = j.dl || null;
    m.innings = j.innings; m.cur = j.cur; m.target = j.target; m.done = j.done; m.result = j.result; m.userField = j.userField || 'balanced'; m.customField = j.customField || null;
    m.targetInn = j.targetInn !== undefined ? j.targetInn : (j.target !== null && j.target !== undefined ? 1 : -1);
    m.next = j.next || null;
    for (const i of m.innings) { if (i.declared === undefined) i.declared = false; if (!i.reviews) i.reviews = { bat: m.reviewsEach, field: m.reviewsEach }; }
    return m;
  }

  // A match picked up part of the way through, for challenges.
  // sc: { first: runs the other side made (a chase), runs, wkts, balls, in: [striker, non-striker] batting positions, inRuns: [a, b] }
  static scenario(o, sc) {
    const m = new Match(o);
    if (sc.first !== undefined) {
      const a = m.innings[0];
      a.runs = sc.first; a.balls = m.totalBalls; a.wkts = sc.firstWkts === undefined ? 7 : sc.firstWkts;
      m.cur = 1; m.target = sc.first + 1; m.targetInn = 1;
    }
    const inn = m.inn, at = sc.in || [0, 1];
    inn.runs = sc.runs || 0; inn.wkts = sc.wkts || 0; inn.balls = sc.balls || 0;
    inn.from = { runs: inn.runs, balls: inn.balls };                                    // where the book was opened
    for (const b of inn.bat) b.came = false;
    let gone = 0;
    for (let i = 0; i < inn.bat.length && gone < inn.wkts; i++) {
      if (at.indexOf(i) >= 0) continue;
      inn.bat[i].came = true; inn.bat[i].out = { how: 'earlier', bowler: '' }; gone++;
    }
    inn.striker = at[0]; inn.nonStriker = at[1];
    inn.bat[at[0]].came = inn.bat[at[1]].came = true;
    if (sc.inRuns) { inn.bat[at[0]].runs = sc.inRuns[0]; inn.bat[at[1]].runs = sc.inRuns[1]; for (const i of at) inn.bat[i].confidence = setFrom({ runs: inn.bat[i].runs, balls: inn.bat[i].runs * 0.8 }); }
    inn.next = 0;
    while (inn.next < inn.bat.length && inn.bat[inn.next].came) inn.next++;
    return m;
  }
}

export { Match, Toss, pickWeather, CONF, DIFF, FORMATS };
