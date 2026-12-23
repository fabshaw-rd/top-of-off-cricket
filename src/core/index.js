// The whole engine as one module, for whoever is outside it: the tests, a server one day. No page, no graphics, no clock and no
// chance of its own: the same seed and the same presses give the same match (test/engine.test.js). A match is played like this:
//   const m = new Match({ seed, format: 't20', user: 'PAK', opp: 'AUS', userBatsFirst: true });
//   const sim = new Sim({ rng: m.rng, ground: m.o.ground, pitch: m.pitch, diff: m.simDiff() });
//   for each ball: m.setBowler(id) when m.needBowler; sim.newBall(m.ballCtx()); sim.step() until sim.phase is 'dead'; m.apply(sim.outcome)
export * as util from './util.js';
export * as physics from './physics.js';
export * as batting from './batting.js';
export * as batsmen from './batsmen.js';
export * as fielding from './fielding.js';
export * as ai from './ai.js';
export * as patches from './patches.js';
export * as actions from './actions.js';
export * as bowlers from './bowlers.js';
export * as teams from './teams.js';
export * as tour from './tour.js';
export * as league from './league.js';
export * as talk from './talk.js';
export * as daily from './daily.js';
export { F } from './util.js';
export { GROUNDS, setGround } from './teams.js';
export { Match, Toss, pickWeather, CONF, DIFF, FORMATS } from './match.js';
export { Sim, SimK } from './sim.js';
export { Commentator } from './talk.js';
