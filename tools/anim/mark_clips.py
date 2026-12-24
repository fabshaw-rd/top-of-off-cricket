#!/usr/bin/env python3
"""The frame in each capture that matters: the ball leaving the hand, or reaching it, or the bat. The game lays that frame on the moment the engine says
it happens (view.js, bodies.js), so whoever puts a new capture in under an old name only has to say which frame that is in it.
  python3 -I tools/anim/mark_clips.py        then: node tools/cook/pack_bin.js clips"""
import json, os, re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mocap as M
MARKS = {
    'catch_high': {'catchFrame': 24.0}, 'catch_mid': {'catchFrame': 12.6}, 'catch_low': {'catchFrame': 22.2}, 'pickup_run_l': {'catchFrame': 12.0}, 'pickup_run_r': {'catchFrame': 9.9},
    # at full stretch: for a ball along the ground, and for one a metre up, which he meets sooner
    'dive_left': {'catchFrame': 37.2, 'catchHighFrame': 27.6}, 'dive_right': {'catchFrame': 37.2, 'catchHighFrame': 27.6}, 'throw_pitch': {'releaseFrame': 45.0},
}
j = json.load(open(M.COOKED)); acts = json.loads(re.search(r'^const A = (\{.*\});$', open(os.path.join(M.ROOT, 'src/core/actions.js')).read(), re.M).group(1))
for a in acts.values(): MARKS[a['clip']] = {'releaseFrame': a['rel'], 'endFrame': a['end']}
for name, ev in MARKS.items(): j['clips'][name]['events'] = ev
json.dump(j, open(M.COOKED, 'w'), separators=(',', ':')); print(len(MARKS), 'captures marked;', sum(1 for c in j['clips'].values() if c.get('events')), 'have marks in all')
