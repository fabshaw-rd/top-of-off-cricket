# Top of Off Cricket

A 3D cricket game that runs in the browser. Three.js for the graphics, a fixed-step physics and match engine underneath, and the whole game built into one self-contained HTML page.

**Play it:** open `dist/index.html` in a browser. It needs no server and no install. It draws with WebGPU where the browser has it and with WebGL 2 where it does not.

## What is in it

- Batting and bowling with timing, shot direction, lofts, the sweep family, field settings and bowling variations
- T20I, ODI and Test formats, quick play, a toss, tournaments, a franchise league with a player draft, and a career mode
- Six ways of batting and eleven bowling actions, given to players by name; footwork that follows the length of the ball (or the player's choice)
- For the few balls nobody was filmed playing (off the back foot and tight to his body), strokes arranged round the man playing them: a model of what two arms holding a bat can do (`src/view/arms.js`) sets the hips, shoulders, elbows and wrists for every ball. He has the bat in one grip in all of them, filmed or not (`LIE`): the V's between thumb and finger in line down the back of it. Starting points are baked by `node tools/warm.js`; run it again after changing `arms.js` or how a stroke goes
- Those in three phases (`src/view/strokes.js`): weight and backlift from release, a 180 ms downswing in which hips, shoulders, hands and bat go in that order, and a 450 ms follow-through that slows like a damped spring. Under all of it is a real man's body (`src/view/bodies.js`): the weight he shifts while he waits, hips and chest letting go, the back heel coming up, and the way he goes on round and settles once the ball has gone, from eight captures laid on the stroke by their `impactFrame`. The bat rides on his chest but for the last 100 ms, in which it comes on to the ball exactly, and the 120 ms after. Heads follow the ball from the hand to the bat or the catch, 35% of it in the neck (`gaze` in `human.js`)
- He starts to shape for a stroke before the button is pressed (`shaping` in `view.js`: the way the stick is held, or the computer's own plan), so a late press finds a swing half made. Only the picture: the engine knows nothing of it
- Fielders call for the ball: one man goes, the rest leave it, and nobody stands where somebody else is (`leaveIt` and `apart` in `src/core/sim.js`, checked by `test/clash.test.js`)
- Nothing switches: a man turns from one movement into the next over 0.15 to 0.25 s, whether it is captured or the game's own, and no finger joint goes faster than 16 degrees in a sixtieth of a second (`src/view/clips.js`). Nor does an arm leap when another way of holding the bat becomes the easier one: the elbow goes over to it in a tenth of a second (`settle` in `src/view/arms.js`, and `follow` in `src/view/view.js` for the bat he runs in), and a fielder's boots do not change places as he bends for the ball. `node tools/flicks.js` plays the game and counts every elbow, hand, leg or whole man that leaps between two pictures
- Captured men are themselves: hands, palms, heads and boots are where the captured man's were, to the degree, fingers move as his did, and walking is a real walk. `node tools/truth.js` compares the two for every clip
- Strokes that real batsmen played, from the way they wait to the way they hold the finish (`src/view/filmed.js`): two balls of a cover drive, a straight drive, a square drive on one knee, a flick off the pads, a forward defence and a back-foot punch, solved in 3D from film, whole man and bat, sixty times a second; and on their stride and backlift the cut, pull, hook, glances, slog, sweeps and scoop, set out by hand from the moment the hips go (`tools/anim/film/made.py`). For each ball it is worked out how he would have had to play it there: how far round he turns, how much further he steps, leans and reaches. The boot he steps with lands where it should and does not slide, his hands never leave the handle, his elbows go round smoothly, and the bat is on the ball to the millimetre when it is there, however late the button was pressed: told with less than 65 ms to go he gets it away with whatever he was shaping to play, hands and bat first and the rest of him after. He goes into the stroke he is being told to play as soon as he has picked the ball up, or into a defence if he has not been told; if nothing comes of it he stands there with the bat up and steps back out of it. `node tools/filmed.js` and `node tools/swing.js` measure all that, `node tools/contact.js` says whether bat and ball meet; [how to film another stroke](tools/anim/README.md)
- A ball that flies by its spin (`src/core/physics.js`): how it turns, about which axis and how fast in rad/s, is worked out at release and carried along at 240 steps a second, and the air pushes it at right angles to that and to its path (`KM * density * grip`: thicker air under cloud, more grip on a scuffed ball or a scrambled seam). So a leg break drifts in about 25 cm and drops 85 cm shorter than the same ball without spin before it turns away, an off break does the opposite, a top spinner dips the most, back spin carries a bouncer 40 cm higher to the keeper, and a slower ball falls short. `test/physics.test.js` measures each against a ball that does not turn
- Nobody stops dead. A bowler runs off his pace over four or five strides (`pullUp` in `sim.js`), a catcher's hands give 15 cm or more as the ball arrives, and a man who takes one on the run keeps running from the waist down (`legs: false` in `clips.js`). `node tools/moves.js` measures it
- A broadcast camera that pushes in from behind the bowler's arm and swings with the ball, with four other angles to pick from
- Television coverage between balls: cutaways, wipes for sixes and wickets, umpire signals, celebrations, slow motion (all of it skippable)
- Two and a half seconds of television between overs: the camera travels along the stands while the field changes round, under one of three cards in turn: where the last over pitched, ball by ball with pace and delivery; the partnership and who made what of it; the striker's wagon wheel, zone by zone. Any key, click or tap ends it after the first 0.4 s (`OVER_TRANSITION` in `src/ui/flow.js`, `overCard` in `src/ui/graphics.js`, `sweep` in `src/view/view.js`)
- Hands that behave like hands. A turn of the hand is shared with the forearm, half each until the wrist has had its 20 degrees, and no wrist folds past 65 or leans past 25 whatever posed it: the game, a captured clip or a ball to be reached (`wrist` in `src/view/arms.js`, `tendons` in `src/view/human.js`). Fingers go from one of four shapes to another: relaxed, a fist, one finger up, cupped for a catch (`HANDS` in `src/view/rig.js`)
- A score bar that marks every stroke for footwork, timing and shot choice, a field map that shows where you are aiming, and a ring coloured by length
- An effort ball: hold Shift (or tap Effort) as the bowler runs in for 7 km/h more, or 18% more spin, against a green zone a quarter narrower. It takes 35% of what he has for the over, and a tired man starts the over with less
- Bat on ball that can be felt: one hit hard out of the middle (quality 0.85 and 30 m/s) stops the game for 35 ms with the ball on the bat while camera, crowd and sound carry on (`src/ui/loop.js`); a six shakes the picture for a quarter of a second, a middled four half as much (`src/view/view.js`; not for anyone whose system asks for reduced motion); and the sound is built for every contact from how well and how hard it was hit, a woody crack from the middle, a thin click off the edge (`strike` in `src/ui/audio.js`). All three go by the engine's `bat` event: `quality`, `isEdge`, `exitSpeed`, `isProjectedSix`, `isProjectedFour`
- A pitch that wears where the ball lands (`src/core/patches.js`): the ground is counted in patches of 30 by 60 cm, and from the third bounce on one a spinner gets 15 to 25% more turn and a less honest bounce out of it. The patches show on the pitch, and the target goes amber over one
- A pitch and a ball that show their age and play it. Every ball leaves a dent where it lands and every over the bowler's footmarks down his side of the strip, on a canvas of 512 by 1024 laid over the clay (`src/view/pitchwear.js`), sent to the graphics card only when something has been stamped. The ball loses its shine and is scuffed with every delivery, half as fast again on dust and slower on grass (`ballCondition` in `src/core/physics.js`): conventional swing goes with the shine, and past 0.6 of scuffing, with the shine under 0.35, it reverses for anybody over 132 km/h. The leather shows it, sooner on one side than the other (`src/view/ball.js`)
- Players modelled for the game: shirts and trousers cut from patterns and hung on the body by a cloth simulator (`garment.py`, `shirt.py`, `trousers.py`), kit sculpted round his own hands, feet and head (`gear_*.py`), brows, hair and beards drawn hair by hair (`face.py`), clothes that trail as he moves
- Full grounds: spectators made from the player's own body in the near seats, named stands, pavilions, and big screens carrying the live picture. Stands and pavilions are modelled and lit in Blender (`tools/ground/`): roof steel, stairs, rooms with people in them behind the glass, flags in the colours of the two sides, and light for every wall and every seat, by day and under the lamps. No two of the seven grounds are built alike: white tents over the bowl in Karachi, a lighthouse, palms and sails in Mumbai, copper domes in London, the old fort walls in Galle, white gables in Cape Town, tall masts in Melbourne
- Kit to look at closely: a bat with a flat face and a spine, the marks of the ball on the one and the maker's name down the other (`tools/cook/cook_bat.py`), batting gloves of stitched rolls (`tools/cook/gloves.py`), quilted pads, a steel grille, lacquered stumps that have been knocked about, and a ball that goes from gloss to dull as it ages
- White ball and coloured kit in limited overs; whites, red ball and white sight screens in Tests
- Replays from several angles with a ball cam, LBW reviews with ball tracking, the third umpire, rain and DLS, highlights
- Two recorded voices in the commentary box, with names and numbers dropped into the lines (`src/ui/box.js`; the browser's own speech or captions if the recordings are not to hand), a broadcast-style score bar, wagon wheels, pitch maps and run worms
- A live debut for somebody new (nothing saved yet): straight from the loading screen into a chase of 24 from 18 balls. Over 1 is timing, over 2 running and a free hit, over 3 the other side of the ball with 10 to defend and one field to change; a chase that is not finished by then waits for him. `#debut` after the address, or the top of the academy, plays it again
- The Daily Chase: 43 to 67 to win from five overs with one or two down, a new one at midnight UTC and the same for everybody. `src/core/daily.js` works the whole day out from its date (FNV-1a into mulberry32): sides, ground, sky, target, who bowls which over and every ball he means to bowl. The first attempt is the one that counts and is kept under `topofoff.daily_YYYY-MM-DD`; leave it and it waits, but a ball already bowled goes down as a dot. After that it can be practised as often as one likes. Scores go through `submitDailyScore` in `src/ui/store.js`, which for now compares them with the player's own days: `setDailyBoard(fn)` puts a real table behind it. If a change to the engine would alter a day that is out already, put `RULES.v` up
- Records, achievements, an academy, challenges and nets, a team editor
- Keyboard, touch (thumbstick) and gamepad controls, and two players on one device

## Building

```
npm install
npm run build        # writes dist/index.html and dist/site/
npm test             # the match-engine tests (Node 22 or later, no browser needed; about seven minutes)
npm run test:page    # builds, then the camera and loading tests in headless Chrome (tools/camtest.js, tools/cachetest.js, tools/effort.js, tools/debut.js, tools/daily.js, tools/bathit.js, tools/impact.js, tools/wear.js, tools/overcard.js, tools/truth.js, tools/filmed.js, tools/hands.js, tools/moves.js, tools/flicks.js, tools/stands.js, tools/gpu.js)
node test/human.test.js   # simulated batsmen and 40 matches; fails if the balance slips (about two minutes)
```

The source is standard ES modules, bundled by esbuild from two ways in: `src/ui/starter.js` (the loader, in the page itself) and `src/ui/main.js` (the game). `tools/build.js` writes the game twice:

- `dist/index.html`: one page with three.js, the models and the pictures inside it, to open from disk. Only the fonts come from the web; the recorded voices lie beside it and only play when it is served.
- `dist/site/` and `dist/claude/`: the version to put on the web (not kept in the repo, run the build). `site` is for a web host of your own and sends its data as `.bin`; `claude` is the same for claude.ai, which gives `.bin` files to nobody who comes by a public link, so there the same bytes go as text and are a third longer. A small page, with three.js, the code (blanks and comments taken out by esbuild) and each piece of data in files named by their contents. `src/ui/vault.js` fetches them once, keeps them in the browser (IndexedDB) and afterwards only fetches what has changed. `node tools/cachetest.js` checks all of that; `SITE=1` in front of the other browser tests runs them on this version.

## Layout

| Folder | What is there |
| --- | --- |
| `src/core/` | Game logic with no graphics (`index.js` is all of it as one module, which runs in Node by itself): physics, batting, fielding, bowling AI, the ball simulation, teams, matches and formats, tournaments, the league, commentary |
| `src/view/` | three.js r188: the ground and stadium, the crowd, the player skeletons and poses, cameras (see Graphics) |
| `src/ui/` | The page: menus, the in-game overlay, input, sound, speech, graphics, records, and the game itself, in five files (see below) |
| `src/index.html` | The page template |
| `assets/` | The player: body, clothes, hair, eyes and skin from MakeHuman (CC0), the three versions of him that are drawn (about 25,000, 10,000 and 4,000 triangles with all his kit), his face and build shapes; captured movement (Mixamo, Carnegie Mellon's motion library, seven strokes solved from coaching films, whose makers' yes should be had in writing before the game is made public, and a free bowling pack from the Unity Asset Store, to be added to the owner's own Unity account before then: [where each clip is from, and how to film replacements](tools/anim/README.md)); the bat, worked out from the sizes in the Laws by `tools/cook/cook_bat.py` |
| `test/` | Node tests for the match engine. `engine.test.js`: the same seed gives the same match, byte for byte; `modules.test.js`: which file may import which |
| `tools/cooked/` | What the cooks made, as JSON. `node tools/cook/pack_bin.js` turns it into the `.bin` files in `assets/`; nothing in here is in the game |
| `tools/` | The build script; `cook/` makes the player, `mhr/` gives him the shape, builds, faces and joints of real people and hangs his clothes on him in the game's own poses (see below), `anim/` the movement and `props/` everything that stands round the ground (`node tools/props/cook.mjs`: modelled in [Sculta](https://github.com/wrong-nebula/sculta), formerly Forma, shaded, thinned out for the distance and packed into `assets/props.bin` and `assets/cup.bin`; needs gcc); and browser test scripts (Playwright with headless Chrome). For movement: `motion.js` (eyes, order of the body, jumps), `jumps.js` (the worst jumps one by one), `flicks.js` (everybody on the field in every picture of the game as it is played: who leaps, and when), `runout.js` (the third umpire's picture against what the engine measured), `contact.js` (bat on ball), `rush.js` (how hurried he looks when the press is late), `filmed.js` (the strokes that come from film), `swing.js` (one stroke at a time to the ball it is meant for: weight, order, elbows, boots, eyes, jerks), `shot.js` (pictures of fixed moments: floodlights, evening, replays, a review; `strokes` for strips of a stroke), `golden.js` (record before a change that should change nothing, compare after it: every screen, every kind of match, every bone; poses are allowed the rounding of another three.js), `look.js` (pictures of fixed scenes, with what each costs in draw calls and triangles), `perf.js` (the same counts while balls are played from every camera), `effort.js` (the effort ball by key and by touch), `debut.js` (who is sent into the debut and who is not, and all of it played by key and by touch), `fuzz.js` (whole matches, then every stroke and every change of movement, looking for broken poses) |
| `tools/voice/` | The commentary: `spec.js` lists what has to be said, `record.py` says it (Kokoro, Apache 2.0, run locally), `recut.py` finds where the names go, `pack.py` makes `voice-1.mp3`, `voice-2.mp3` and `voice.json`; `listen.js` and `hear2.py` check every line with a speech recogniser. Run it again after changing a line in `src/core/talk.js` or a name in `teams.js` |

## How a match is run

Each of these may import the ones above it and none below (`test/modules.test.js` sees to that):

| File | What it does |
| --- | --- |
| `src/ui/state.js` | What everything on the page shares: the game as it stands (`G`), settings, what is saved, what the arrows mean from the current camera |
| `src/ui/replay.js` | Records every ball, plays it back from other angles, and directs the pictures between balls |
| `src/ui/flow.js` | The states of a ball and what leads from one to the next; starting and leaving a match, the toss, reviews, rain, the nets and the academy |
| `src/ui/debut.js` | The first three overs anybody plays: which balls are laid down (`script` in `sim.js`), the prompts and when each has done its work, slow motion, what follows. `flow.js` asks it through `page.debut` |
| `src/ui/router.js` | Screens, panels, keys, and keeping the score bar in step with the match. It gives `flow.js` what it may ask for (`page` in `state.js`) and listens for its states with `on(state, fn)` |
| `src/ui/loop.js` | The frame: steps of 1/240 s for the engine, slow motion, the picture in between |

The states: `IDLE`, `PRE_BALL`, `RUN_UP`, `IN_FLIGHT`, `BALL_IN_PLAY`, `DEAD_BALL`, `REVIEW`, `INNINGS_BREAK`. The table `NEXT` in `flow.js` says which may follow which; anything else is reported in the console.

## Graphics

three.js r188 through `WebGPURenderer`, which falls back to WebGL 2 by itself (`#gpu=webgl` after the address asks for that). It takes no GLSL: every shader in the game is written in three's shading language (TSL). `tools/build.js` packs only the parts of three.js that are used.

| File | What it does |
| --- | --- |
| `src/view/gfx.js` | The renderer, the light every material shares (sun, stadium shade, haze, sky), and the lens: glow, depth, colour, grain. The light in the air (floodlights at night and, faintly, in the evening; the sun over the roof) is worked out in closed form, one sum for each lamp and pixel at a quarter of the size, not walked through in steps |
| `src/view/world.js` | The ground: grass, pitch, stumps, boards, screens, floodlights, weather. `prepare()` compiles every shader behind the loading screen |
| `src/view/wear.js` | What the players wear. A man in all his kit is one draw, a second for his hair and a third for his shadow |
| `src/view/ball.js` | The ball: stitched seam, lacquer, a polished side and a rough one |
| `src/view/crowd.js` | Spectators: five bodies from 15 triangles to 1,133 by how tall a man is on the screen; four blocks of seats drawn as one when a whole side is in view |
| `src/view/props.js` | Things round the boundary, all in one `BatchedMesh` |
| `src/view/stands.js` | The stands and pavilion of a ground, from its own file: every corner brings its light with it (sky, bounce, three suns, lamps), and this adds it up for the weather. The crowd asks here how much light falls on a seat |
| `src/view/stadium.js`, `onepiece.js` | Everything else about the stands: names, ribbon, trees, skyline, which seats are taken; and plain stands for a ground whose file has not come yet. What has no picture on it (concrete, steel, paint, trunks, poles) is melted into one mesh |
| `src/view/view.js` | Cameras, and who does what. `lens()` sets the focus on somebody: only in replays, reviews, cutaways and behind the menu, never while there is a ball to play (`tools/camtest.js` checks) |
| `src/ui/perf.js` | The performance display: frames a second, the time 95% of frames stay within, draw calls, triangles. **G** in a match, Settings or the pause menu anywhere, or `#perf` after the address |

The budget is 120 draw calls from any camera of the match; `node tools/perf.js` plays from each of them and counts, at the ground named by `GROUND=` (when last run at most 109 on WebGL 2 and 108 with WebGPU, with the full crowd). `node tools/gpu.js` does the same for the widest cutaways on WebGPU, all the way round a ground (at most 118), and looks out for pictures the graphics chip refuses after the quality has changed. A phone, or any machine on Medium or Fast, keeps the big pictures at half size (`thin` in `kit.js`), which takes graphics memory from about 390 MB to 165 MB.

## Data files

Movement, body shapes, the hang of the clothes, props, the cup and the lighter players are containers (`src/view/container.js`): the letters `CKB1`, a version, the length of a small table of contents, the table (names, frame counts, bounds), and then the numbers, each array on a multiple of four bytes. The game opens one and looks straight into it: nothing is parsed or copied, and the folds of the clothes go to the graphics chip as they lie (two 32-bit numbers for each bend and point, holding six: where it moves in 10 bits an axis, exactly as cooked, and which way it then faces in 11, 11 and 12).

`node tools/cook/pack_bin.js [clips morphs folds props cup player_lod]` makes them from `tools/cooked/*.json` and needs nothing from outside the repo. Run it for `folds` after changing `assets/player.glb`: which way the cloth faces is worked out from the model. On the way to the browser the files are filtered and deflated; what is kept there, under a fingerprint of its contents, is the plain file.

The stands are containers as well, one to a ground (`assets/ground_*.bin`, 0.6 to 0.85 MB each on the way, a third more on claude.ai), with two pictures shared by all of them (1 MB). A ground's file is sent for when the ground is chosen, a little ahead when a tour, a league or the Daily Chase says where the next match is, and the one that comes first as soon as the page opens; the last two grounds are held in memory; the start does not wait for it more than a moment, and if it is late the plain stands stand in until a quiet moment (`node tools/stands.js` checks all of that, `test/stands.test.js` that a file fits the ground the game believes in).

`node tools/bench_load.js` compares them with the JSON: sizes, time on the main thread (at full speed and six times slower), and every number against the original.

## Making a ground

Needs Python with `bpy` (Blender as a module), numpy and OpenCV; no graphics card. In `tools/ground/`:

1. `grounds.py`: what each ground is built of. Where the gaps are, the rows and the colours of the seats are in `src/view/stadium.js` as well, and have to agree
2. `stand.py`, `pavilion.py`, `extras.py`: the shapes, in the game's own metres (`geo.py`). `python3 peek.py /tmp/x mound near,gap0` for a quick look
3. `python3 sheet.py out/`: the picture sheet, every surface modelled small (bricks, slates, seats, whole rooms) and looked at straight on. `python3 pack.py out/ assets/` writes the two pictures
4. `python3 bake.py mound mound.npz`: the light, about ten minutes on two cores. After a change to the shapes, `python3 bake.py mound new.npz 40 mound.npz` measures only what has moved and what stands within seven metres of it, in about a minute. The lamps are worked out in four lots, so how strong each is can still be changed afterwards (`MIX` in `pack.py`)
5. `python3 pack.py mound mound.npz assets/ground_mound.bin`, then build. `GROUND=mound node tools/look.js out day_end,night_end,day_gap0` takes the pictures

## Luck

Nothing in `src/core` may call `Math.random` or look at the clock. A match has one generator, made from `seed` and saved with it (`match.rng`); each ball draws from a fork of its own, named after its number. So the same seed and the same presses give the same match at any frame rate, whether or not it is saved and picked up again, and with other matches running beside it. Asking for a new seed is `newSeed()` in `src/ui/state.js`. Two browsers from different makers may still round `Math.sin` or `Math.exp` differently in the last place, so for a match shared between machines, let one of them decide.

## Coordinates

Y is up and the pitch runs along Z. The bowler runs in from minus Z, and the striker stands at about Z = +9. The off side of a right-hander is +X. The simulation always works as if the striker were right-handed; for a left-hander the view draws the field mirrored.

## The players

Bodies, builds, faces and the way skin follows bone come from Meta's [MHR](https://github.com/facebookresearch/MHR) body model (Apache 2.0), carried onto the MakeHuman mesh the game uses, so that the painted skin, hair and clothes still fit. Nothing of MHR runs in the game. To make them again, put MHR's `rig.npz` and `lod1.npz` where `tools/mhr/mhr.py` looks for them (`MHR=folder`), then in `tools/mhr/`:

1. `fit.py`, `reg.py`: stand Meta's body where our player stands and lay our mesh on it
2. `person.py`: the player, six builds asked for in tape-measure numbers, twenty-four heads, a blink, and how bone holds skin; then `tools/cook/cook.sh body hang gear`
3. `node poses.js poses.json`: how the bones stand in five thousand moments of the game
4. `drape.py shirt|pants out.npz first step count`: hang the clothes in a couple of hundred of those moments (about fifteen minutes)
5. `folds.py tools/cooked/folds.json`: boil that down to the table `src/view/folds.js` reads; then `node tools/cook/cook_fan.js assets/fan.json` for the crowd

## Licence

All rights reserved. Team and player names are invented. Body shapes derived from Meta's Momentum Human Rig (MHR), Copyright Meta Platforms, used under the Apache License 2.0.

The batting clips were made from data obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

The props round the ground were modelled for this game with Sculta (GPL-3.0). It is a build tool only: none of its code is in the game.
