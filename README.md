# Top of Off Cricket

A 3D cricket game that runs in the browser. Three.js for the graphics, a fixed-step physics and match engine underneath, and the whole game built into one self-contained HTML page.

**Play it:** open `dist/index.html` in a browser. It needs no server and no install.

## What is in it

- Batting and bowling with timing, shot direction, lofts, the sweep family, field settings and bowling variations
- T20I, ODI and Test formats, quick play, a toss, tournaments, a franchise league with a player draft, and a career mode
- Replays, LBW reviews with ball tracking, the third umpire, rain and DLS, highlights
- Commentary (browser speech or captions), a broadcast-style score bar, wagon wheels, pitch maps and run worms
- Records, achievements, an academy, challenges and nets, a team editor
- Keyboard, touch (thumbstick) and gamepad controls, and two players on one device

## Building

```
npm install
npm run build        # writes dist/index.html
npm test             # the match-engine tests (Node only, no browser needed)
```

`tools/build.js` reads every source file, inlines three.js, the fonts and the 3D assets, and writes the single page `dist/index.html`.

## Layout

| Folder | What is there |
| --- | --- |
| `src/core/` | Game logic with no graphics: physics, batting, fielding, bowling AI, the ball simulation, teams, matches and formats, tournaments, the league, commentary |
| `src/view/` | Three.js: the ground and stadium, the crowd, the player skeletons and poses, cameras |
| `src/ui/` | The page: menus, the in-game overlay, input, sound, speech, graphics, records, and `main.js`, which ties it all together |
| `src/index.html` | The page template |
| `assets/` | The player model (from MakeHuman, CC0) and the bat |
| `test/` | Node tests for the match engine |
| `tools/` | The build script, and browser test scripts (Playwright with headless Chrome) |

## Coordinates

Y is up and the pitch runs along Z. The bowler runs in from minus Z, and the striker stands at about Z = +9. The off side of a right-hander is +X. The simulation always works as if the striker were right-handed; for a left-hander the view draws the field mirrored.

## Licence

All rights reserved. Team and player names are invented.
