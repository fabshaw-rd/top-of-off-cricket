#!/bin/bash
# cook.sh [body] [hang] [gear] : redo the body, hang the clothes, model the gear; then cook the player, his lighter versions, and build the game
cd /home/claude/model; T=/home/claude/cricket/tools/cook; Q='^Fra\|Saved\|^$\|CUEW\|drew\|cycles\|render \|object.bake\|^00:'; export TOC_BODY=/home/claude/model/body.npz
for a in "$@"; do case $a in
 body) python3 $T/body.py body.npz | tail -1 | cut -c1-200;;
 hang) python3 $T/tailor.py clothes.npz /home/claude/cricket/assets/cloth.jpg 2>&1 | grep -v "$Q" | tail -5;;
 gear) (cd $T && python3 gear_export.py /home/claude/cricket/assets/gear.json /home/claude/model/worn.npz 2>&1 | grep -v "$Q" | tail -9; cd /home/claude/cricket && node tools/cook/cook_gear_lod.js assets/gear.json; cd $T && python3 gloves.py /home/claude/cricket/assets/gear.json /home/claude/cricket/assets/cloth.jpg);;
esac; done
cd /home/claude/cricket
python3 tools/cook/cook_player.py /home/claude/makehumancommunity/mpfb2/src/mpfb/data assets/player.glb assets=/home/claude/assets/mhpacks/makehuman_system_assets_cc0 clothes=/home/claude/model/clothes.npz worn=/home/claude/model/worn.npz morphs=tools/cooked/morphs.json ${ARCHE:+arche="$ARCHE"} 2>&1 | grep -i "written\|error\|empty\|Trace\|line \|verts\|skin faces" | cut -c1-620 | grep -v "^morph"
node tools/cook/cook_lod.js assets/player.glb tools/cooked/player_lod.json | grep -o "| .*"; node tools/cook/pack_bin.js morphs folds; node tools/build.js | tail -1
