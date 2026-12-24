# Movement: where it comes from, and how to put more in

Everything the players do that was captured lives in `tools/cooked/clips.json`, and the game reads it from `assets/clips.bin`
(`node tools/cook/pack_bin.js clips` makes the one from the other). A clip is thirty frames a second: how far each bone has turned from rest, where the
hips are, and `events`: the frames that matter (`impactFrame`, `releaseFrame`, `catchFrame`). The game lays those frames on its own clock.

| Clips | From | May the game be sold with them? |
|---|---|---|
| the eight `bat_...` | Carnegie Mellon's motion library: baseball swings, golf swings, a swordsman (`make_batting.py`) | Yes. Say in the credits: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." |
| catches, dives, throws, running, celebrations | Mixamo (`cook_clips.js`) | Yes, as part of a game. The files themselves may not be passed on |
| the four `RightArm...` bowling actions | a bowling pack | **Not cleared.** Replace them, or get the licence confirmed, before the game is public |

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

## How good is it?

`check_film.js` films our own bowler from two sides as he goes through a captured action, puts the film through all of the above, and compares it with what he
really did. On that test (a clean picture, a man 130 pixels tall):

| | Joints out by (half are nearer) | Hands | Knee and elbow bend out by | Distance run |
|---|---|---|---|---|
| one phone, from the side | 13 cm | 22 cm | 14, 20 degrees | 13.3 m of 12.1 |
| both phones | 10 cm | 15 cm | 12, 13 degrees | 13.4 m of 12.1 |

So: hips, trunk and legs come out well, and hands least well. That is why the game brings hands and bat to the ball itself.
