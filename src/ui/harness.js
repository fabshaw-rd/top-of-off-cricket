// For the scripts in tools/ that play the built page in a headless browser. They set window.__harness before the page loads
// (tools/play.js) and are given the insides of the game to look at. Without that nothing happens here and nothing is global.
import * as physics from '../core/physics.js';
import * as batting from '../core/batting.js';
import * as batsmen from '../core/batsmen.js';
import * as patches from '../core/patches.js';
import * as teams from '../core/teams.js';
import * as talk from '../core/talk.js';
import { F } from '../core/util.js';
import { Strokes } from '../view/strokes.js';
import { Clips } from '../view/clips.js';
import { Filmed } from '../view/filmed.js';
import { Folds } from '../view/folds.js';
import { Human, HumanRig, makeRig } from '../view/human.js';
import { HANDS, Poses, newPose, copyPose } from '../view/rig.js';
import { Arms } from '../view/arms.js';
import { World } from '../view/world.js';
import { asset, times } from './loader.js';
import { Box } from './box.js';
import { Voice } from './voice.js';
import { Sound, strike, limiter } from './audio.js';

export function harness(G) {
  if (typeof window.__harness === 'function') window.__harness({ G, F, Sound, strike, limiter, physics, batting, batsmen, patches, teams, talk, GROUNDS: teams.GROUNDS, setGround: teams.setGround, Strokes, Clips, Filmed, Folds, Human, HumanRig, makeRig, Arms, HANDS, Poses, newPose, copyPose, World, asset, times, Box, Voice });
}
