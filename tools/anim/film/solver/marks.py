"""What was read off the films of one ball by eye, and what is known about it: balls/<name>.json. (The films themselves are not here: only these numbers are.)

    FILM_BALL=back_foot_punch FILM_WORK=work python3 cameras.py ...

ticks: how many sixtieths of a second there are of it. loose: how far the last step may still turn (radians) and move (metres) a camera.
views: each camera, which stood still, 1280 x 720. S from the side, F from in front, B from behind, Q three quarters from in front; the first is the one the others are lined up with.
  t0, rate   tick = (picture - t0) * rate, plus what the solver finds the clock to be out by
  clock      instead of those, for a view that shows another ball than the first one does: [[picture, tick], ...]
  moved      how far its picture has slipped against the net's (still.py), in pixels: somebody has touched the tripod
  slack      how far that one's man may stand from this one's: how far its camera may still turn (radians), move (metres) and change its lens
  trust, px  how much what the finder says of it counts, in the last step and in the first
  wrong      [[points, from, to], ...]: what the finder (MediaPipe) is known to have got wrong, by its numbers for them: hands and elbows hidden behind something
  stumps     (off, middle, leg) x (top, where the white starts, foot); level: two points of a line on the ground along the stumps (a crease), the first one further to the off
  knees      picture: the middle of the joint, inside the pad: left x, y, right x, y
  points     point (13, 14 the elbows, 17, 18 where the gloves' cuffs end, left and right, or any of the finder's): {picture: [x, y]}. Where there are any of an arm, the finder is not asked about it
  bat        picture: toe x, y, top of the blade x, y [, how sure of the toe, of the top], read off enlargements (grid.py)
  edges      picture, where (0 the top of the blade, 1 its toe, or between), dx, dy, how sure: across the blade, from its left edge to its right one. Gives the way the face points
boots: for each, when the ball of it (down) and the heel (heel) stand still on the ground. held: from when the bat is held still (or null)
start: where to begin looking for the cameras, if it does not find them by itself.
still, square, flat, even: other things that stand still in the pictures of two films or more (each {view: [x, y], ground: 1 if it is on it}), and what is known of their shape: cameras.py, shape().
net: the same for a whole net filmed by several cameras that stayed where they were from ball to ball (several balls of it can be given to still.py at once); cams, things: what still.py made of that (cams: turn, place and lens of each camera, from the pitch). With
  cams given, only the clocks are looked for. hit: the tick at which bat meets ball. len, loosen: in place of what solve.py takes for the length of something (LEN0) or for how smoothly a joint goes (SM).
The films are not here, and neither are pictures from them."""
import json, os
WORK = os.environ.get('FILM_WORK', 'work')                    # a folder with S/02808.jpg ... (ffmpeg -i film.mp4 -q:v 2 -start_number 0 work/all/%05d.jpg) and S.json ... (track.js)
NAME = os.environ.get('FILM_BALL', 'cover_drive_1'); B = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'balls', NAME + '.json'))); V = B['views']; VIEWS = list(V); NT = B['ticks']
at = lambda k, d=None: {v: V[v].get(k, d) for v in VIEWS}; T0, RATE, TRUST, PX, ST, LEVEL = at('t0'), at('rate'), at('trust', 1.0), at('px', 1.0), at('stumps', [None] * 9), at('level')
num = lambda d: {int(k): tuple(x) for k, x in (d or {}).items()}; KNEE, BAT = ({v: num(V[v].get(k)) for v in VIEWS} for k in ('knees', 'bat')); EDGES = [[v] + list(r) for v in VIEWS for r in V[v].get('edges', [])]; START = B.get('start'); CAMS = [B['cams'][v] for v in VIEWS] if 'cams' in B else None                     # (cams: where the cameras stood on the pitch, from still.py: then nothing has to look for them)


POINT = {v: {int(k): num(d) for k, d in V[v].get('points', {}).items()} for v in VIEWS}; ARM = {13: 13, 15: 13, 17: 13, 19: 13, 21: 13, 14: 14, 16: 14, 18: 14, 20: 14, 22: 14}


def tick(v, n):
    """The tick of a picture. A view with a clock of its own (clock: [[picture, tick], ...]) shows another ball, played the same way but not to the split second the same."""
    c = V[v].get('clock')
    if not c: return (n - T0[v]) * RATE[v]
    from scipy.interpolate import PchipInterpolator
    a, b = [x[0] for x in c], [x[1] for x in c]; f = _clock.setdefault(v, PchipInterpolator(a, b)); return float(f(n)) if a[0] <= n <= a[-1] else b[0] + (n - a[0]) * (b[1] - b[0]) / (a[1] - a[0]) if n < a[0] else b[-1] + (n - a[-1]) * (b[-1] - b[-2]) / (a[-1] - a[-2])
_clock = {}


def believed(v, t, k): return ARM.get(k) not in POINT[v] and not any(k in r[0] and r[1] < t < r[2] for r in V[v].get('wrong', []))


def sightings(view, iv, itoe, itop):
    out = []
    for n, r in BAT[view].items():
        w = r[4:] if len(r) > 4 else (1, 1); out += [(iv, n, itoe, r[0], r[1], w[0] ** 2 * 6)] * (w[0] > 0) + [(iv, n, itop, r[2], r[3], w[1] ** 2 * 5)] * (w[1] > 0)
    return out
