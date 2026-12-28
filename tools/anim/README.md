# Movement: where it comes from, and how to put more in

Everything the players do that was captured lives in `tools/cooked/clips.json`, and the game reads it from `assets/clips.bin`
(`node tools/cook/pack_bin.js clips` makes the one from the other). A clip is thirty frames a second (sixty if its `events` say `fps`): how far each bone has turned from rest, where the
hips are, and `events`: the frames that matter (`impactFrame`, `releaseFrame`, `catchFrame`). The game lays those frames on its own clock.

| Clips | From | May the game be sold with them? |
|---|---|---|
| the eight `bat_...` | Carnegie Mellon's motion library: baseball swings, golf swings, a swordsman (`make_batting.py`) | Yes. Say in the credits: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." |
| `bat_driveF`, `bat_driveF_2` | A real batsman's cover drive, two balls of it, solved in 3D from a coaching film on YouTube that shows each ball from two sides (`film/`, see below) | **Not without the yes of whoever made the film.** Before the game is public, get it in writing, or film somebody of your own the same way |
| `bat_punchB`, `bat_squareF`, `bat_flickF`, `bat_defendF`, `bat_driveF_3` | A back-foot punch, a square drive on one knee, a flick off the pads, a forward defence and a straight drive held at the finish, solved in 3D from three more coaching films (`film/`). The square drive is **two balls played alike**, one filmed from behind him and one from the side: that film shows no ball from both | The owner of this repo has confirmed that these three films are free to use (his word, 25 December 2026; nobody else has checked it). Keep something in writing from whoever made them before the game is public |
| `bat_cutB`, `bat_pullB`, `bat_glanceB`, `bat_glanceF`, `bat_slogF`, `bat_sweepF`, `bat_slogsweepF`, `bat_reverseF`, `bat_scoopF` | Set out by hand (`film/made.py`, see below), but how he waits, steps and takes the bat back is the filmed man of the row above, and the pull and the slog turn as Carnegie Mellon's baseball batter does | As for the films they stand on |
| walking and jogging | Carnegie Mellon's too (`make_gait.py`) | Yes, with the same line in the credits |
| catches, dives, throws, running, standing about, celebrations | Mixamo (`cook_clips.js`) | Yes, as part of a game. The files themselves may not be passed on |
| the four `RightArm...` bowling actions | "Cricket Bowling Animations Pack - 8 Cricket Bowling Animations", free on the Unity Asset Store | Its page puts it under the store's standard licence, which allows it inside a game but not the files themselves being passed on (so this repo stays private). **Before the game is public: add the pack to your own Unity account, so that the licence is yours, and read it** |

## Fitting a captured man to the game's

A clip says how far each bone has turned *from the T-pose*: standing straight on flat feet, arms out, palms down. The game puts those turns on its own man, whose
rest pose is another one, so his arms, legs, hands and fingers are first laid along the captured man's as they are in the T-pose (`bind` in `src/view/clips.js`;
the directions come from `square.js`). Two directions for each bone: along it, and the way it folds, or for a hand the way its thumb is. Trunk, neck, head and
feet are left alone.

A hand goes by its **knuckles**. Up to December 2026 it went by its first joint in the file, which is the thumb: every hand was folded 45 degrees too far and its palm turned 50
degrees the wrong way, and heads, chests and feet were tipped by the same mistake. Nothing noticed, because the tests asked whether a wrist was within a
wrist's limits, not whether it was where the man's had been. `node tools/truth.js` asks that: for every clip it compares the game's man with the captured one, bone by bone, and
also that boots are on the grass, that nobody who should be standing is sitting, and that feet do not slide. Run it after adding a clip. And look at the clip: play it, all of it.

`take.py` brings in a whole man from a BVH file, hands and fingers too (NVIDIA's GEM-X writes them in its SOMA form; Mixamo's and Carnegie Mellon's names work as well).

## Filming a bowler or a batsman

Two phones, both on something that does not move, both recording the whole action:

1. **From the side.** Level with the crease, 10 to 12 m away, phone sideways, at chest height. This one says how far he runs, so his last three or four strides and his follow-through should be in the picture.
2. **From in front, a little off his line.** 10 to 12 m past the crease, 20 to 40 degrees round from straight on (a batsman: from where mid-off or cover stands).

- 60 frames a second or more; slow motion is better still (then say `slow=4` for 240 on a phone that plays at 60).
- All of him in the picture all the time, head to boots. Nobody walking in front, no net between him and the phone.
- Daylight, clothes that fit and do not match the background.
- One clap in view of both phones at the start is a help if the two ever fail to line up by themselves.
- Get the player's yes, in writing, that his movement may be used in a game that is sold.

Then, on a computer with Node, Python (numpy, scipy, OpenCV), Chrome and ffmpeg:

```
npm i --no-save @mediapipe/pose
node tools/anim/watch.js side.mp4 side.json                  # finds the man in every frame. Nothing is sent anywhere
node tools/anim/watch.js front.mp4 front.json
python3 -I tools/anim/pose_clip.py side.json,front.json RightArmFastBowler height=1.83 at=releaseFrame:1.42
python3 -I tools/anim/bake_actions.py                        # a bowler only: what the engine needs to know of him. Set KEY, REL, PALM and FOOT in it first
node tools/cook/pack_bin.js clips && node tools/build.js
```

A batsman is the same with `face=bowler at=impactFrame:0.85` and one of the `bat_...` names.

## A whole stroke from film, bat and all

`film/` does better than the above, at the price of some hours for each stroke: two or more films of the *same ball* from cameras that stand still, and the whole man
comes out of them, with his bat, sixty times a second, to about 1.5 to 3 pixels. The drives, the square drive, the flick, the forward defence and the back-foot punch in the game were made this way. The game then
plays them at any ball: `src/view/filmed.js` says how. What was read off the films of each is in `film/solver/balls/`; what came out, in `film/takes/`.

1. `ffmpeg` the film to pictures, 1280 x 720, one folder for each camera (`work/S/02808.jpg` and so on), and find the man in them: `FILM_WORK=work node film/solver/track.js S F`.
2. Read off by eye, on enlargements with a ruler (`film/solver/grid.py`): the toe of the bat and the top of its blade in 20 to 30 pictures of each film (all of them in the downswing), the line across
   the blade wherever it can be seen (that is what says how his wrists roll), elbows, cuffs and a few knees inside their pads, and the stumps, the crease or whatever else stands still. It all goes into
   `film/solver/balls/<name>.json`, with which pictures belong to the ball and what the finder got wrong; `film/solver/marks.py` says what each line of it is.
3. Where the cameras stood. If several balls were filmed in one net by cameras that did not move: `FILM_BALL=<name>[,<name>...] python3 film/solver/still.py`, from what stands still in all of them and from the bat of every ball given to it. (A lens that bends straight lines
   has to be straightened first: `film/solver/one_off/` is how that was done for the square drive.) Otherwise the next step finds them by itself.
4. `FILM_BALL=<name> FILM_WORK=work python3 film/solver/cameras.py`: how the films line up in time, and loose points in space. If it will not go under 3 pixels, the films are not of the same ball.
5. `python3 film/solver/solve.py`, the same way: a man of bones fitted to all of it at once: bones of one length, both hands on one handle, boots that stay down. `film/solver/show.py work/fit.npz out.jpg 480 6 S:2828 F:2743 ...`
   draws him on the film. Look at it.
6. Put the answer in `film/takes/`, and a line in `TAKES` in `film/to_clip.py`: when he hits it, when the boot he steps with leaves the ground and comes down. Then `python3 -I film/to_clip.py`, build, `node film/arms.js`
   (how his elbows and wrists go, for the whole stroke at once, with both hands in the grip that every stroke has; and, where the film cannot show it, how the bat is turned in them: which way the face looks
   up by his head is no more than a guess from a film, and it was up to 40 degrees out), `node tools/cook/pack_bin.js clips`, build. A clip called `bat_` and the stroke's name (`nameOf` in `strokes.js`), and `_2`, `_3` for more takes of it.
   One film can serve more than one stroke: `OF` in `view.js` says which (the back-foot defence is played from the punch), and `SOFT` in `filmed.js` how soon after the ball the bat stops.
7. `node tools/filmed.js 230` plays it at that many balls: is the bat on every one, are both hands on the bat, do the boots stay where he put them, does anything jump?

What helps most: 60 pictures a second or more, the same ball from both sides, stumps in the picture, and cameras that do not move.

`film/arms.js` works out afresh every clip it is given, and all of them if it is given none: always name the ones you mean (`node film/arms.js bat_cutB bat_pullB`), or the finished ones change as well.
After `to_clip.py`, `python3 -I film/pins.py` keeps the back boot of the front-foot strokes where he stands on it: in the films it is dragged after him, which close up is a boot that skates.

## A stroke nobody has filmed

`film/made.py` sets one out on the movement of those there is: up to a moment before contact he is the man on film, stride, backlift and all, and from there it goes by a few instants, each a line in `STROKES`:
boots, hips, chest, hands and bat, in the order a stroke is made. `SHOW=out.png` draws it as sticks. Then, as for a filmed one, `node tools/cook/pack_bin.js clips`, build, `node film/arms.js <its name>`, pack, build. A level bat (`cross=1`)
is fitted to the ball differently from a straight one (`wanted` in `src/view/filmed.js`).

`node tools/swing.js folder cut,pull` bowls each stroke the ball it is meant for, plays it in the match and says what a body did: how far his weight went, in what order hips, chest, hands and bat let go, how his elbows bent, how far a
boot slid while it was flat on the ground, how near his eyes were to the ball, and the worst any joint did from one picture to the next. `LATE=110` presses the button only 40 ms before the ball is there. `node tools/shot.js strokes folder cut,pull` lays
the same out as strips. If a film of the real thing turns up, it takes the place of the made one under the same name.

## How good is it?

`check_film.js` films our own bowler from two sides as he goes through a captured action, puts the film through all of the above, and compares it with what he
really did. On that test (a clean picture, a man 130 pixels tall):

| | Joints out by (half are nearer) | Hands | Knee and elbow bend out by | Distance run |
|---|---|---|---|---|
| one phone, from the side | 13 cm | 22 cm | 14, 20 degrees | 13.3 m of 12.1 |
| both phones | 10 cm | 15 cm | 12, 13 degrees | 13.4 m of 12.1 |

So: hips, trunk and legs come out well, and hands least well. That is why the game brings hands and bat to the ball itself.
