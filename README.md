# Top of Off Cricket

A 3D cricket game that runs in the browser. Three.js for the graphics, a fixed-step physics and match engine underneath, and the whole game built into one self-contained HTML page.

**Play it:** open `dist/index.html` in a browser. It needs no server and no install.

## What is in it

- Batting and bowling with timing, shot direction, lofts, the sweep family, field settings and bowling variations
- T20I, ODI and Test formats, quick play, a toss, tournaments, a franchise league with a player draft, and a career mode
- Six ways of batting and eleven bowling actions, given to players by name; footwork that follows the length of the ball (or the player's choice)
- Strokes arranged round the man playing them: a model of what two arms holding a bat can do (`src/view/arms.js`) sets the hips, shoulders, elbows and wrists for every ball. Starting points are baked by `node tools/warm.js`; run it again after changing `arms.js` or how a stroke goes
- A broadcast camera that pushes in from behind the bowler's arm and swings with the ball, with four other angles to pick from
- Television coverage between balls: cutaways, wipes for sixes and wickets, umpire signals, celebrations, slow motion (all of it skippable)
- A score bar that marks every stroke for footwork, timing and shot choice, a field map that shows where you are aiming, and a ring coloured by length
- Players modelled for the game: shirts and trousers cut from patterns and hung on the body by a cloth simulator (`garment.py`, `shirt.py`, `trousers.py`), kit sculpted round his own hands, feet and head (`gear_*.py`), brows, hair and beards drawn hair by hair (`face.py`), clothes that trail as he moves
- Full grounds: spectators made from the player's own body in the near seats, named stands, pavilions, and big screens carrying the live picture
- White ball and coloured kit in limited overs; whites, red ball and white sight screens in Tests
- Replays from several angles with a ball cam, LBW reviews with ball tracking, the third umpire, rain and DLS, highlights
- Two recorded voices in the commentary box, with names and numbers dropped into the lines (`src/ui/box.js`; the browser's own speech or captions if the recordings are not to hand), a broadcast-style score bar, wagon wheels, pitch maps and run worms
- Records, achievements, an academy, challenges and nets, a team editor
- Keyboard, touch (thumbstick) and gamepad controls, and two players on one device

## Building

```
npm install
npm run build        # writes dist/index.html and dist/site/
npm test             # the match-engine tests (Node only, no browser needed)
```

`tools/build.js` writes the game twice:

- `dist/index.html`: one page with the models and pictures inside it, to open from disk. three.js and the fonts come from the web; the recorded voices lie beside it and only play when it is served.
- `dist/site/`: the version to put on the web (not kept in the repo, run the build). A small page, with three.js, the code (blanks and comments taken out by esbuild) and each piece of data in files named by their contents. `src/ui/vault.js` fetches them once, keeps them in the browser (IndexedDB) and afterwards only fetches what has changed. `node tools/cachetest.js` checks all of that; `SITE=1` in front of the other browser tests runs them on this version.

## Layout

| Folder | What is there |
| --- | --- |
| `src/core/` | Game logic with no graphics: physics, batting, fielding, bowling AI, the ball simulation, teams, matches and formats, tournaments, the league, commentary |
| `src/view/` | Three.js: the ground and stadium, the crowd, the player skeletons and poses, cameras |
| `src/ui/` | The page: menus, the in-game overlay, input, sound, speech, graphics, records, and `main.js`, which ties it all together |
| `src/index.html` | The page template |
| `assets/` | The player: body, clothes, hair, eyes and skin from MakeHuman (CC0), lighter versions of him for the distance, his face and build shapes; captured movement (Mixamo, and a bowling pack whose licence still has to be cleared before the game is made public or sold); the bat |
| `test/` | Node tests for the match engine |
| `tools/` | The build script; `cook/` makes the player, `anim/` the movement and `props/` everything that stands round the ground (`node tools/props/cook.mjs`: modelled in [Sculta](https://github.com/wrong-nebula/sculta), formerly Forma, shaded, thinned out for the distance and packed into `assets/props.json` and `assets/cup.json`; needs gcc); and browser test scripts (Playwright with headless Chrome) |
| `tools/voice/` | The commentary: `spec.js` lists what has to be said, `record.py` says it (Kokoro, Apache 2.0, run locally), `recut.py` finds where the names go, `pack.py` makes `voice-1.mp3`, `voice-2.mp3` and `voice.json`; `listen.js` and `hear2.py` check every line with a speech recogniser. Run it again after changing a line in `src/core/talk.js` or a name in `teams.js` |

## Coordinates

Y is up and the pitch runs along Z. The bowler runs in from minus Z, and the striker stands at about Z = +9. The off side of a right-hander is +X. The simulation always works as if the striker were right-handed; for a left-hander the view draws the field mirrored.

## Licence

All rights reserved. Team and player names are invented.

The props round the ground were modelled for this game with Sculta (GPL-3.0). It is a build tool only: none of its code is in the game.
