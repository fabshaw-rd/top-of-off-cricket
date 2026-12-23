// The commentary box: turns what happens in the match into lines to say.
// Plain logic with no sound in it, so it can be run over whole simulated matches in a test.
(function (CK) {
  'use strict';
  const F = CK.F;

  // Every line is short enough to be said in a few seconds. {names} are filled in from the match.
  const BANK = {
    // ---- the start
    welcome: [
      'Welcome along. {team} against {opp}, {overs} overs a side.',
      'Good to have you with us. It is {team} against {opp} today.',
      '{team} and {opp}, {overs} overs each. We are ready to go.',
      'A full house, a good pitch, and {team} against {opp}.',
    ],
    welcomeTest: [
      'Welcome to the Test match. {team} against {opp}.',
      'Test cricket today. {team} take on {opp}.',
      'Day one of the Test, and it is {team} against {opp}.',
    ],
    tossWon: [
      '{winner} have won the toss, and they will {choice} first.',
      '{winner} win the toss. They are going to {choice}.',
      'The coin falls for {winner}. They will {choice} first.',
    ],
    walkOut: [
      'Out come the players, to a great reception.',
      'Here come the two sides. What a sight.',
      'The players are on their way out to the middle.',
    ],
    replyStart: [
      '{team} begin their innings, {gap}.',
      'Out come {team}, {gap}.',
      '{bat} and {bat2} to open. {team} are {gap}.',
    ],
    openers: [
      '{bat} and {bat2} to open. {bowl} has the new ball.',
      '{bat} takes strike. {bowl} to bowl the first over.',
      'Out come the openers. {bowl} will start for {opp}.',
    ],
    chaseStart: [
      '{team} need {target} to win, at {rrr} an over.',
      'The chase begins. {target} the target for {team}.',
      '{target} to get. {bat} and {bat2} start the reply.',
      'So, {target} to win. {bowl} takes the new ball.',
    ],

    // ---- between balls
    newBowler: [
      '{bowl} comes into the attack.',
      'Change of bowling. It is {bowl}.',
      '{bowl} to bowl now.',
      'Here is {bowl} for his first over.',
      'A first look at {bowl} today.',
    ],
    newSpinner: [
      'Time for some spin. {bowl} comes on.',
      'Spin from this end. It is {bowl}.',
      '{bowl} to turn his arm over.',
    ],
    bowlerBack: [
      '{bowl} continues. He has {figs}.',
      '{bowl} again. {figs} so far.',
      'Back comes {bowl}, with {figs} to his name.',
      '{bowl} to carry on.',
      'It is {bowl} once more.',
    ],
    hatBall: [
      '{bowl} is on a hat-trick.',
      'Hat-trick ball. The field comes in.',
      'Two in two for {bowl}. Can he make it three?',
    ],
    freeHit: [
      'Free hit. {bat} can swing at this.',
      'Free hit coming up. Nothing to lose for {bat}.',
      'He cannot be bowled or caught here. Free hit.',
    ],
    lastBallChase: [
      '{need} needed off the last ball.',
      'It all comes down to this. {need} to win, one ball left.',
      'Last ball. {team} need {need}.',
    ],
    lastBallGone: [
      'One ball left, and it is beyond {team} now.',
      'Last ball of the match.',
    ],
    lastBall: [
      'Last ball of the innings.',
      'One ball to come in the innings.',
    ],

    // ---- nothing off it
    leave: [
      'Left alone.',
      '{bat} lets that one go.',
      'No stroke offered.',
      'Through to the keeper.',
      'Watchful from {bat}. He leaves it.',
      'Good leave.',
      'Shoulders arms. No run.',
    ],
    leaveOff: [
      'Outside off, and left alone.',
      'Wide of off stump. {bat} is not interested.',
      'Hangs it outside off. Left well alone.',
    ],
    padDot: [
      'Off the pad. No run.',
      'Hits him on the pad, going down leg.',
      'Thuds into the pad. Nothing doing.',
    ],
    defend: [
      'Solid in defence.',
      'Defended back down the pitch.',
      '{bat} gets right behind it.',
      'Blocked. No run.',
      'Kept out by {bat}.',
      'Good ball, well played.',
      'Dead bat from {bat}.',
      'Nothing loose there. Dot ball.',
    ],
    beaten: [
      'Beaten! Past the outside edge.',
      'Oh, that is a beauty from {bowl}.',
      'Play and a miss.',
      'Too good for {bat}.',
      'That did everything but take the edge.',
      '{bat} feels for it, and misses.',
      'Whistles past the edge!',
    ],
    beatenIn: [
      'Past the inside edge! Close.',
      'That one came back and beat him.',
      'Through him! How did that miss the stumps?',
      'Cuts him in half. No run.',
    ],
    swingMiss: [
      'Swing and a miss.',
      '{bat} has a big swing and connects with nothing.',
      'He went hard at that, and missed.',
      'A wild swing. No contact.',
      'Missed it. {bowl} wins that one.',
    ],
    edgeSafe: [
      'Off the edge, but it falls safely.',
      'Edged, and it drops short.',
      'A thick edge. No harm done.',
      'Lucky. That flew off the edge.',
    ],
    toFielder: [
      'Straight to {f}. No run.',
      'Picks out {f}.',
      'Well struck, but straight to the fielder.',
      'Finds {f} at {pos}.',
      'No run. {f} was on to that quickly.',
      'Hit firmly, but {f} cuts it off.',
      'Good stop by {f}.',
    ],
    dotHit: [
      'No run.',
      'Dot ball.',
      'Nothing there for {bat}.',
      'Cannot beat the field.',
    ],
    dotStreak: [
      'That is {n} dot balls in a row.',
      '{bowl} is keeping it very tight.',
      'The pressure is building on {bat}.',
      '{n} dots on the trot. Something has to give.',
    ],
    rapid: [
      '{kmh} kilometres an hour. That is rapid.',
      'That one was {kmh} on the gun.',
      'Serious pace from {bowl}. {kmh}.',
    ],
    slower: [
      'The slower ball, and he never picked it.',
      'Well disguised slower ball from {bowl}.',
    ],

    // ---- runs
    single: [
      'Pushed {to} for a single.',
      'Worked {to} for one.',
      '{bat} gets off strike with a single.',
      'Just a single.',
      'Tapped {to}, and they scamper through.',
      'One more to the total.',
      'An easy single {to}.',
      'Quick single taken.',
      'Nudged {to}. One run.',
      'They rotate the strike.',
      '{Shot}. They take one.',
    ],
    two: [
      'Placed {to}, and they come back for two.',
      'Good running. Two more.',
      'They push hard and get the second.',
      'Two runs {to}.',
      'Into the gap {to}. They take two.',
      'Well run. A couple.',
      '{Shot}, and they run two.',
    ],
    // said as the ball leaves the bat; the result follows in a few words
    shotCall: [
      '{Verb} {to}…',
      '{Verb} nicely {to}…',
      '{bat} plays it {to}…',
    ],
    singleShort: ['Just the one.', 'A single.', 'One run.', 'They take the single.', 'Easy single.', 'That will be one.', 'One more.'],
    twoShort: ['Two runs.', 'They come back for two.', 'A couple.', 'Back for the second.', 'Two more.'],
    dotShort: ['No run.', 'Fielded. No run.', 'Straight to the fielder.', 'Cut off by {f}.', '{f} tidies up.', 'Well fielded by {f}.', 'They stay put.'],
    fourShort: ['Four!', 'All the way for four!', 'That is four.', 'Nobody is stopping that. Four.', 'Races away. Four runs.', 'Into the rope. Four.', 'Four more to {bat}.', 'Beats the field. Four!'],
    edgeRuns: [
      'Off the edge, and they take {runsw}.',
      'A streaky {runsw}.',
      'Edged away for {runsw}.',
      'Not out of the middle, but it is {runsw}.',
    ],
    three: [
      'They run three! Great running.',
      'Three to {bat}. Superb running between the wickets.',
      'All run three, {to}.',
    ],
    four: [
      'Four! {Shot} {where}.',
      'That races away {where} for four.',
      'Shot! Four runs {where}.',
      'Beautifully timed. Four {where}.',
      '{bat} finds the gap {where}. Four.',
      'No need to run for those. Four.',
      'Cracking {shot}! Four more.',
      'All the way to the rope {where}.',
      'Timed to perfection by {bat}. Four.',
      'The fielder gives chase, but that is four.',
      'Lovely {shot} from {bat}. Four runs.',
      'Too good. That is four {where}.',
      'Put away {where}. Four more to {bat}.',
      'He leans into it, and that is four.',
    ],
    fourEdge: [
      'Edged, and it flies away for four!',
      'Off the edge, and it runs away to the rope.',
      'Streaky, but they all count. Four.',
      'A thick edge, and that is four {where}.',
      'Not where he meant it, but four all the same.',
    ],
    fourLoft: [
      'Over the infield, and away for four.',
      'Lofted {where}. One bounce and over the rope.',
      'Up and over. Four runs.',
      'Lofted {where}, and it beats the man in the deep.',
      'He clears the ring {where}. Four more.',
      'In the gap {where}, and it bounces away for four.',
      '{bat} goes over the top. Four.',
      'Not all of it, but enough. Four {where}.',
      'Safely over the fielders, and four.',
    ],
    six: [
      'Six! That is huge.',
      '{bat} launches it {where} for six!',
      'Into the crowd! Six runs.',
      'High, handsome, and gone. Six!',
      'That is out of here! Six {where}.',
      'Clean as a whistle. Six!',
      'He has got hold of that one. Six!',
      'Maximum! {bat} clears the rope {where}.',
      'That has gone a long, long way. Six.',
      'Fetch that! Six {where}.',
    ],
    sixAir: [
      'All the way! Six!',
      'And it is gone! Six runs.',
      'It carries! Six {where}.',
      'Over the rope! Six to {bat}.',
    ],
    airGood: ['He has gone big…', 'That is a big hit…', 'Over the top…', 'Launched…', 'He goes after it…', 'Up and away…', 'Hit high…', 'He takes it on…'],
    airBad: ['In the air…', 'Up it goes…', 'Skied…', 'Miscued, in the air…', 'Is this a chance?', 'He has not got all of it…', 'High in the air…'],
    edgeCall: ['Edged!', 'Got an edge…', 'Thick edge…', 'Nicked it…'],
    crack: ['Shot!', 'Cracked away…', 'Hit hard…', 'Oh, well played…'],
    airSafe: ['It drops safely.', 'Lands in no man\'s land.', 'Safe. Nobody underneath it.', 'Falls short of the fielder.'],

    // ---- wickets
    stumped: [
      'Stumped! {bat} came down the pitch and missed it.',
      'He is out of his ground, and the bails are off. Stumped!',
      'Down the wicket, beaten, and the keeper does the rest.',
      'Lightning hands behind the stumps. {bat} is stumped.',
      'He went looking for it and it was not there. Stumped!',
    ],
    bowled: [
      'Bowled him! {bowl} hits the stumps.',
      'Clean bowled! What a delivery.',
      'Through the gate! {bat} is bowled.',
      'Timber! {bowl} strikes.',
      'Knocked him over! The stumps are a mess.',
      'Bowled! {bat} has to go.',
      'Got him! Right through the defence.',
      'He missed, and {bowl} hit. Bowled.',
    ],
    caught: [
      'Caught! {f} takes it.',
      'Straight to {f}, and he holds on. Out!',
      'Taken! {bat} picks out the fielder at {pos}.',
      'Gone! Safe hands from {f}.',
      'Out! Caught by {f} at {pos}.',
      'He has holed out. {f} with the catch.',
      '{f} does not drop those. {bat} is out.',
    ],
    caughtAir: [
      'And taken! {f} holds on.',
      'Caught! {f} was waiting for it.',
      'Straight down his throat. Out!',
      'He does not get enough of it. Caught by {f}.',
      'Taken in the deep! {bat} has to go.',
    ],
    caughtHard: [
      'What a catch from {f}! Brilliant.',
      'Oh, he has taken a stunner! {f}!',
      'Sensational catch! {f} plucks it out of the air.',
      'That is a blinder from {f}. {bat} cannot believe it.',
    ],
    caughtBehind: [
      'Edged and taken! The keeper makes no mistake.',
      'Caught behind! {bowl} gets his man.',
      'Nicked it, and {f} takes it behind the stumps.',
      'Thin edge, and gone! Caught behind.',
      'Feathered through to the keeper. Out!',
    ],
    caughtSlip: [
      'Edged, and taken at slip!',
      'Straight to {f} in the cordon. Out!',
      'Got the edge, and {f} holds on at {pos}.',
      'Caught in the slips! {bowl} has him.',
    ],
    caughtBowled: [
      'Caught and bowled! {bowl} takes it himself.',
      'Straight back to the bowler, and he holds on!',
      '{bowl} does it all himself. Caught and bowled.',
    ],
    lbw: [
      'Trapped in front! That is out, LBW.',
      'Up goes the finger! LBW.',
      'Hit on the pad, and he is given.',
      'Plumb in front. {bat} has to go.',
      'That is dead straight. Out, leg before.',
      'Big appeal, and given! LBW.',
    ],
    runout: [
      'Run out! He is well short.',
      'Oh, a mix-up, and that is a run out!',
      'He is short of his ground. Run out!',
      'Gone! {bat} is run out.',
      'Terrible running. {bat} has to go.',
    ],
    runoutDirect: [
      'Direct hit! {bat} is gone.',
      'What a throw! Direct hit, and he is out.',
      'Hits the stumps direct! Run out.',
    ],
    wicketScore: [
      '{bat} goes for {runs} from {ballsb}. {team} {score}.',
      '{bat} departs for {runs}. {team} are {score}.',
      'He made {runs}. It is {score} now.',
      'That is the end of {bat}. {runs} off {ballsb}.',
      '{team} {score}. {bat} out for {runs}.',
    ],
    duck: [
      '{bat} goes without scoring. {team} {score}.',
      'Out for a duck. {team} are {score}.',
      'No runs for {bat} today. {score}.',
    ],
    golden: [
      'First ball! A golden duck for {bat}.',
      'Gone first ball. {team} {score}.',
    ],
    haul: [
      'That is {n} wickets for {bowl}.',
      '{bowl} has {n} now. He is running through them.',
      'Wicket number {n} for {bowl} today.',
    ],
    fiveFor: [
      'Five wickets for {bowl}! What a spell.',
      'That is a five-for. Take a bow, {bowl}.',
    ],
    hattrick: [
      'Hat-trick! {bowl} has three in three!',
      'He has done it! A hat-trick for {bowl}!',
    ],
    tvAsk: [
      'That is tight. They are going upstairs to the third umpire.',
      'Very close! Let us see what the replays say.',
      'The square-leg umpire wants another look. Off to the third umpire.',
    ],
    rain: [
      'And here comes the rain. The covers are coming on.',
      'The umpires have seen enough of that. Rain stops play.',
      'Out come the covers. This could cost us some overs.',
    ],
    reverse: [
      'That one went the other way. The old ball is reversing.',
      'Reverse swing! Thirty-odd overs old and it is starting to talk.',
    ],
    newBatL: [
      '{bat} comes in. A left-hander, so the field has to change round.',
      'In comes {bat}, a left-hander. The fielders all cross over.',
      'A left-hander next: {bat}. That changes the angles for the bowler.',
    ],
    newBat: [
      '{bat} is the new man in.',
      '{bat} walks out to the middle.',
      'In comes {bat}.',
      'Next in is {bat}.',
      '{bat} to the crease.',
    ],

    // ---- in the field, and extras
    drop: [
      'Dropped! {f} puts it down.',
      'Oh, he has spilled it! A life for {bat}.',
      'Put down! That could be costly.',
      'In and out! {f} cannot hold on.',
      'A chance goes begging. Dropped by {f}.',
    ],
    misfield: [
      'Misfield! That will cost them.',
      'Fumbled by {f}.',
      'Oh, that has gone through {f}.',
      'Sloppy in the field from {f}.',
    ],
    wide: [
      'Wide ball.',
      'Too wide. The umpire signals.',
      'That is a wide. One more to the total.',
      'Wide called. He has lost his line.',
    ],
    wideLeg: [
      'Down the leg side. Wide.',
      'Drifting down leg, and that is a wide.',
    ],
    wideFour: [
      'Wide, and it runs away to the rope. Five wides.',
      'Oh dear. Wide, and four more with it.',
    ],
    noball: [
      'No ball! Free hit to come.',
      'He has overstepped. Free hit next.',
      'No ball called. That is a free hit coming up.',
    ],
    noballHigh: [
      'No ball for height. Free hit next.',
      'Too high! No ball, and a free hit.',
    ],
    byes: [
      'They take {byes}.',
      'Past the bat and they run. {Byes}.',
      'Extras. {Byes} added.',
    ],
    byesFour: [
      'Past the keeper, and away for four byes.',
      'Four byes. Nobody laid a glove on that.',
    ],
    legByesFour: [
      'Off the pad and away. Four leg byes.',
      'Four leg byes, down to the rope.',
    ],

    // ---- the state of the game
    overEnd: [
      'End of the over. {n} from it. {team} {score}.',
      'That is the over. {team} are {score} after {ov}.',
      '{n} off the over. {score}.',
      'Over. {n} from it, and it is {score}.',
      'After {ov}, {team} are {score}.',
    ],
    maiden: [
      'A maiden over from {bowl}. Superb.',
      'Not a run off the over. A maiden for {bowl}.',
      'Six balls, no runs. {bowl} is on top.',
    ],
    bigOver: [
      'A big over. {n} runs from it.',
      '{n} off the over! {bowl} has been taken apart.',
      'That over cost {n}. {team} are {score}.',
      'Expensive. {n} from the over.',
    ],
    tightOver: [
      'Just {n} from the over. Tidy from {bowl}.',
      'Only {n} off it. Good over.',
      'A tight over. {team} {score}.',
    ],
    overEndChase: [
      '{n} from the over. {team} need {need} from {leftb}.',
      'End of the over. {need} to win from {leftb}.',
      '{team} are {score}. They need {need} more from {leftb}.',
      'The equation: {need} needed from {leftb}.',
    ],
    finalOver: [
      'Final over. {team} need {need} to win.',
      '{need} needed from the last over.',
      'Six balls left. {need} to get.',
    ],
    finalOverFirst: [
      'One over to go. {team} are {score}.',
      'Into the last over of the innings. {score}.',
    ],
    need: [
      '{need} needed from {leftb}.',
      '{need} to win from {leftb}.',
      'They need {need} off {leftb} now.',
    ],
    oneHit: [
      'One hit will do it now.',
      'A boundary wins it.',
    ],
    level: [
      'Scores are level!',
      'The scores are tied. One to win.',
    ],
    fifty: [
      'Fifty for {bat}! A fine knock.',
      'That is his half century, from {ballsb}.',
      '{bat} raises his bat. Fifty up.',
      'A well made fifty for {bat}.',
    ],
    hundred: [
      'A hundred for {bat}! Magnificent.',
      'There it is! A century for {bat}, from {ballsb}.',
      'Three figures for {bat}. What an innings.',
    ],
    teamUp: [
      'The {mark} is up for {team}.',
      '{team} bring up the {mark}.',
      'That takes {team} past {mark}.',
    ],
    stand: [
      'That is the fifty partnership.',
      'Fifty runs added by this pair.',
      'A valuable stand, this. Fifty up between them.',
    ],
    stand100: [
      'A hundred partnership! Superb batting.',
      'These two have put on a hundred together.',
    ],
    backToBack: [
      'Back to back boundaries!',
      'Two in a row. {bat} is on the charge.',
      'Another one! {bowl} is under pressure.',
    ],
    fourRow: [
      'Four boundaries in a row now!',
      'That is four on the bounce. Remarkable hitting.',
    ],
    threeRow: [
      'Three boundaries in a row!',
      '{bowl} is being taken apart here.',
      'He cannot bowl there. Boundary after boundary.',
    ],
    colourBat: [
      '{bat} moves on to {runs}.',
      '{bat} has {runs} from {ballsb}.',
    ],
    colourRate: [
      'The run rate is {rr} an over.',
      '{team} are going at {rr} an over.',
    ],

    overEndTest: [
      '{team} are {score}, {gap}.',
      'End of the over. {team} {score}. They are {gap}.',
      '{n} from the over. {team} are {gap}.',
    ],
    overEndTestChase: [
      '{team} need {need} more to win.',
      '{need} to win now. {team} are {score}.',
      'End of the over. {need} still needed.',
    ],
    appealNo: [
      'Big appeal for LBW. Not out, says the umpire.',
      'They all go up! The umpire shakes his head.',
      'A huge shout, but he is not interested.',
    ],
    reviewAsk: [
      '{who} are going to review this.',
      'The signal is made. {who} want another look.',
      'Upstairs it goes. {who} have reviewed.',
    ],
    reviewOut: [
      'Hitting the stumps. That is out.',
      'Three reds. He has to go.',
      'Ball tracking says out.',
    ],
    reviewNotOut: [
      'Not out. The tracking has saved him.',
      'That is not out, and the decision is overturned.',
      'No. He survives.',
    ],
    reviewCall: [
      'Umpire\'s call. The decision stands.',
      'Too close to overturn. Umpire\'s call.',
    ],
    rejoin: [
      'We rejoin the game with {team} {score}.',
      'Back to it. {team} are {score}.',
      'Play moves on. It is {team} {score} now.',
    ],
    stumps: [
      'That is stumps on day {day}. {team} are {score}.',
      'Close of play on day {day}. {team} {score}.',
    ],
    declared: [
      '{team} have declared on {score}.',
      'The declaration comes. {team} close on {score}.',
      'That is the declaration. {score}.',
    ],
    draw: [
      'Time has run out. The match is drawn.',
      'They shake hands, and it is a draw.',
      'No winner here. The Test is drawn.',
    ],

    // ---- the end
    inningsEnd: [
      'That is the innings. {team} finish on {score}.',
      '{team} close on {score}. {opp} need {target} to win.',
      'So {opp} will need {target}. {team} made {runs}.',
    ],
    allOut: [
      'All out! {team} are bowled out for {runs}.',
      'That is the last wicket. {team} all out for {runs}.',
    ],
    winChase: [
      'That is it! {result}.',
      'They have done it! {result}.',
      'Game over. {result}.',
    ],
    winDefend: [
      'It is all over. {result}.',
      'They have defended it! {result}.',
      'That is the match. {result}.',
    ],
    tie: [
      'It is a tie! What a finish.',
      'Scores level, and the match is tied!',
    ],
  };

  // priority (3 cuts in on small talk), excitement 0..1, and how many seconds the line stays worth saying
  const TONE = {
    welcome: [2, 0.4, 12], welcomeTest: [2, 0.4, 12], openers: [2, 0.3, 10], chaseStart: [2, 0.4, 12], replyStart: [2, 0.3, 12],
    appealNo: [2, 0.7, 2.6], reviewAsk: [3, 0.6, 6], reviewOut: [3, 0.9, 8], reviewNotOut: [3, 0.8, 8], reviewCall: [3, 0.6, 8], rejoin: [2, 0.3, 8],
    tossWon: [3, 0.5, 12], walkOut: [2, 0.5, 8], overEndTest: [2, 0.25, 6], overEndTestChase: [2, 0.5, 7], stumps: [3, 0.4, 14], declared: [3, 0.5, 14], draw: [3, 0.6, 20],
    newBowler: [1, 0.2, 1.5], newSpinner: [1, 0.2, 1.2], bowlerBack: [1, 0.2, 1.5],
    hatBall: [2, 0.6, 2.2], freeHit: [1, 0.4, 1.8], lastBallChase: [2, 0.7, 2.2], lastBallGone: [1, 0.3, 1.8], lastBall: [1, 0.3, 1.8],
    leave: [1, 0.12, 2], leaveOff: [1, 0.12, 2], padDot: [1, 0.2, 2], defend: [1, 0.12, 2], toFielder: [1, 0.2, 2.2], dotHit: [1, 0.12, 2],
    beaten: [1, 0.5, 2.6], beatenIn: [1, 0.55, 2.6], swingMiss: [1, 0.4, 2.6], edgeSafe: [1, 0.45, 2.6],
    dotStreak: [1, 0.3, 3], rapid: [0, 0.3, 2.6], slower: [0, 0.3, 2.6],
    single: [1, 0.22, 2.4], two: [1, 0.3, 2.6], three: [1, 0.45, 2.8], edgeRuns: [1, 0.4, 2.6],
    shotCall: [1, 0.35, 1.0], singleShort: [1, 0.22, 2.4], twoShort: [1, 0.3, 2.6], dotShort: [1, 0.15, 2.2], fourShort: [3, 0.8, 5],
    four: [3, 0.75, 5], fourEdge: [3, 0.7, 5], fourLoft: [3, 0.75, 5], six: [3, 1, 5], sixAir: [3, 1, 5],
    airGood: [2, 0.75, 0.9], airBad: [2, 0.7, 0.9], edgeCall: [2, 0.85, 0.7], crack: [2, 0.6, 0.7], airSafe: [1, 0.3, 2.2],
    stumped: [3, 1, 6], bowled: [3, 1, 6], caught: [3, 0.95, 6], caughtAir: [3, 0.95, 6], caughtHard: [3, 1, 6], caughtBehind: [3, 1, 6], caughtSlip: [3, 1, 6],
    caughtBowled: [3, 1, 6], lbw: [3, 1, 6], runout: [3, 1, 6], runoutDirect: [3, 1, 6],
    wicketScore: [2, 0.35, 6], duck: [2, 0.35, 6], golden: [2, 0.5, 6], haul: [2, 0.55, 6], fiveFor: [3, 0.9, 8], hattrick: [3, 1, 8], newBat: [1, 0.2, 4], newBatL: [1, 0.25, 4], rain: [2, 0.3, 8], tvAsk: [3, 0.8, 6], reverse: [2, 0.5, 6],
    drop: [3, 0.9, 3], misfield: [2, 0.6, 2.6], wide: [2, 0.25, 2.6], wideLeg: [2, 0.25, 2.6], wideFour: [3, 0.6, 4],
    noball: [2, 0.5, 3], noballHigh: [2, 0.5, 3], byes: [1, 0.3, 2.6], byesFour: [3, 0.6, 4], legByesFour: [3, 0.6, 4],
    overEnd: [2, 0.25, 6], maiden: [2, 0.4, 6], bigOver: [2, 0.6, 6], tightOver: [2, 0.3, 6], overEndChase: [2, 0.5, 7],
    finalOver: [2, 0.7, 7], finalOverFirst: [2, 0.4, 6], need: [2, 0.6, 4], oneHit: [2, 0.7, 4], level: [3, 0.9, 5],
    fifty: [2, 0.8, 7], hundred: [3, 1, 9], teamUp: [1, 0.4, 5], stand: [1, 0.4, 5], stand100: [2, 0.6, 6],
    backToBack: [2, 0.7, 4], threeRow: [2, 0.8, 4], fourRow: [2, 0.85, 4], colourBat: [0, 0.2, 4], colourRate: [0, 0.2, 4],
    inningsEnd: [3, 0.5, 14], allOut: [3, 0.7, 14], winChase: [3, 0.95, 20], winDefend: [3, 0.9, 20], tie: [3, 1, 20],
  };

  const DEG = 180 / Math.PI;
  const sur = (n) => String(n || '').replace(/^[A-Z]\.\s*/, '');
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const scoreText = (r, w) => (w >= 10 ? r + ' all out' : w === 0 ? r + ' without loss' : r + ' for ' + w);
  const ballsText = (n) => (n === 1 ? '1 ball' : n + ' balls');
  const figsText = (f) => (f.wkts === 0 ? 'none' : f.wkts) + ' for ' + f.runs;
  const MARKS = { 50: 'fifty', 100: 'hundred' };
  // how each stroke is described as it is played
  const VERB = {
    'straight drive': 'Driven', 'cover drive': 'Driven', 'square drive': 'Driven', 'on drive': 'Driven', 'back-foot drive': 'Driven off the back foot',
    'back-foot punch': 'Punched', 'late cut': 'Cut late', 'square cut': 'Cut', 'upper cut': 'Cut', 'flick': 'Flicked', 'leg glance': 'Glanced',
    'fine glance': 'Glanced', 'pull': 'Pulled', 'hook': 'Hooked',
  };
  function verbFor(res) {
    const name = String(res.shot || '').toLowerCase();
    if (res.type === 'push') return 'Pushed';
    if (res.type === 'loft') return 'Lofted';
    return VERB[name] || 'Played';
  }

  // Where a ball has gone, for a right-hander: az in degrees, 0 straight back past the bowler, + to the off side.
  function whereTo(az, aerial) {
    const off = az >= 0, m = Math.abs(az);
    if (aerial) {
      if (m <= 14) return 'straight back over the bowler';
      if (m <= 36) return off ? 'over long-off' : 'over long-on';
      if (m <= 66) return off ? 'over extra cover' : 'over midwicket';
      if (m <= 106) return off ? 'over point' : 'over square leg';
      return off ? 'over third man' : 'over fine leg';
    }
    if (m <= 12) return 'straight down the ground';
    if (m <= 32) return off ? 'past mid-off' : 'past mid-on';
    if (m <= 62) return off ? 'through the covers' : 'through midwicket';
    if (m <= 102) return off ? 'past point' : 'through square leg';
    if (m <= 150) return off ? 'down to third man' : 'down to fine leg';
    return off ? 'very fine, past the keeper' : 'fine down the leg side';
  }
  function toward(az) {
    const off = az >= 0, m = Math.abs(az);
    if (m <= 12) return 'back down the ground';
    if (m <= 32) return off ? 'to mid-off' : 'to mid-on';
    if (m <= 62) return off ? 'into the covers' : 'to midwicket';
    if (m <= 102) return off ? 'to point' : 'to square leg';
    if (m <= 150) return off ? 'down to third man' : 'down to fine leg';
    return off ? 'behind the wicket' : 'fine on the leg side';
  }

  class Commentator {
    // rng: which words are chosen. Give it a generator of its own (a fork of the match's), so that talk never touches the play.
    // box: the recorded lines, if there are any: { state, can(kind, i, v) } (src/ui/box.js)
    constructor(rng, box) { this.box = box || null; this.reset(rng || CK.util.makeRng(1)); }

    reset(rng) {
      if (rng) this.rng = rng;
      this.mem = {};                 // recently used lines, by kind, so nothing comes round too soon
      this.ball = {};                // what has happened on the ball in progress
      this.overKey = ''; this.seen = {};
      this.dots = 0; this.bnd = 0; this.quiet = 0;
      this.streak = { id: null, n: 0 };          // wickets with consecutive balls by one bowler
      this.stand = 0; this.standMark = 0; this.teamMark = 0; this.innKey = -1;
    }

    // ---- choosing a line
    line(kind, v) {
      const list = BANK[kind], tone = TONE[kind];
      if (!list || !tone) return null;
      const mem = this.mem[kind] || (this.mem[kind] = []);
      const ok = [];
      for (let i = 0; i < list.length; i++) {
        let fits = true;
        list[i].replace(/\{(\w+)\}/g, (_, k) => { if (v[k] === undefined || v[k] === null || v[k] === '') fits = false; return ''; });
        if (fits) ok.push(i);
      }
      if (!ok.length) return null;
      if (this.box && this.box.state === 'ready') { const said = ok.filter((i) => this.box.can(kind, i, v)); if (said.length) ok.splice(0, ok.length, ...said); }       // a line that was recorded, if there is one
      let fresh = ok.filter((i) => mem.indexOf(i) < 0);
      if (!fresh.length) fresh = [ok.find((i) => i === mem[0]) !== undefined ? mem[0] : ok[0]];
      const i = fresh[Math.min(fresh.length - 1, Math.floor(this.rng() * fresh.length))];
      mem.push(i);
      while (mem.length > Math.min(6, Math.max(0, ok.length - 1))) mem.shift();
      const text = list[i].replace(/\{(\w+)\}/g, (_, k) => v[k]);
      const vals = {}; list[i].replace(/\{(\w+)\}/g, (_, k) => { vals[k] = v[k]; return ''; });
      return { text, kind, pri: tone[0], mood: tone[1], ttl: tone[2], i, vals };
    }
    add(out, kind, v) { const l = this.line(kind, v); if (l) out.push(l); return l; }
    chance(p) { return this.rng() < p; }

    // names and numbers every line can draw on
    vars(m, extra) {
      const inn = m.inn, b = this.ball;
      const v = {
        team: m.batTeam.name, opp: m.bowlTeam.name, overs: m.isTest ? '' : m.overs,
        score: scoreText(inn.runs, inn.wkts), runsTotal: inn.runs,
        bat: b.bat, bowl: b.bowl,
      };
      const ch = m.chase();
      if (ch && ch.need > 0) { v.need = ch.need; v.left = ch.left; v.leftb = ballsText(ch.left); }
      if (m.isTest) { const ld = m.lead(); v.gap = ld > 0 ? 'leading by ' + ld : ld < 0 ? 'trailing by ' + (-ld) : 'level on runs'; v.day = m.day; }
      return Object.assign(v, extra || {});
    }

    // ---- the start of the match and of the chase
    intro(m) {
      const out = [], inn = m.inn;
      this.syncInnings(m);
      const s = inn.bat[inn.striker], n = inn.bat[inn.nonStriker];
      const bw = inn.bowler ? m.bowlerPlayer() : null;
      const v = this.vars(m, { bat: sur(s.name), bat2: sur(n.name), bowl: bw ? sur(bw.name) : '' });
      if (m.cur === 0) { this.add(out, m.isTest ? 'welcomeTest' : 'welcome', v); this.add(out, 'openers', v); }
      else if (m.lastInnings) { v.target = m.target; if (!m.isTest) v.rrr = (m.target / m.overs).toFixed(1); this.add(out, 'chaseStart', v); }
      else this.add(out, 'replyStart', v);
      this.overKey = m.cur + ':' + m.overNo;       // the opening bowler has been introduced
      if (bw) this.seen[m.cur + ':' + bw.id] = true;
      return out;
    }
    // the toss: winner is a team name, choice 'bat' or 'bowl'
    toss(winner, choice) { const out = []; this.add(out, 'tossWon', { winner, choice }); return out; }
    walkOut() { const out = []; this.add(out, 'walkOut', {}); return out; }
    // one line of a given kind, for moments the game steps outside the ball-by-ball (reviews, simulated overs)
    say(kind, v) { const out = []; this.add(out, kind, v || {}); return out; }
    rejoin(m) { this.innKey = -1; this.syncInnings(m); this.overKey = ''; return this.say('rejoin', this.vars(m, {})); }
    syncInnings(m) {
      if (this.innKey === m.cur) return;
      this.innKey = m.cur;
      this.dots = 0; this.bnd = 0; this.stand = 0; this.standMark = 0; this.streak = { id: null, n: 0 };
      this.teamMark = Math.floor(m.inn.runs / 50);
    }

    // ---- while the ball is alive
    onEvent(e, sim, m) {
      const out = [], b = this.ball;
      switch (e.type) {
        case 'runup': this.startBall(sim, m, out); break;
        case 'release': b.kmh = e.kmh; b.dname = e.name; break;
        case 'bounce': if (e.pitch) { b.len = F.STUMP_Z - e.z; b.lineX = e.x; } break;
        case 'bat': {
          if (e.kind === 'miss') break;
          const bl = sim.ball, sp = Math.hypot(bl.vx, bl.vz);
          b.az = Math.atan2(bl.vx, -bl.vz) * DEG;
          b.edge = e.kind === 'edge' && !e.res.skied;                    // (one off the top edge is a ball in the air first)
          b.aerial = bl.vy > 6.5 && sp > 9;
          if (b.edge) { if (sp > 6) { this.add(out, 'edgeCall', {}); b.called = 'edge'; } }
          // only a ball hit really high gets a shout while it is still up there
          else if (b.aerial && e.res.type === 'loft' && (bl.vy > 11.5 || e.res.skied)) { if (e.res.quality < 0.45 || this.chance(0.5)) { this.add(out, e.res.quality > 0.62 ? 'airGood' : 'airBad', {}); b.called = 'air'; } }
          else if (b.aerial && e.res.type !== 'loft' && bl.vy > 11) { this.add(out, 'airBad', {}); b.called = 'air'; }
          else if (!b.aerial && e.sp > 24 && this.chance(0.25)) { this.add(out, 'crack', {}); b.called = 'crack'; }
          else if (sp > 9 && e.res.type !== 'defend' && this.chance(0.6)) { if (this.add(out, 'shotCall', { Verb: verbFor(e.res), to: toward(b.az), bat: b.bat })) b.called = 'shot'; }
          break;
        }
        case 'pad': b.pad = true; break;
        case 'appeal': if (!e.given) this.add(out, 'appealNo', {}); break;
        case 'catch': b.catcher = e.f; b.hard = !!e.hard; break;
        case 'drop': this.add(out, 'drop', { f: sur(e.name), bat: b.bat }); b.dropped = true; break;
        case 'misfield': if (!e.thrown && !b.misfield) { b.misfield = true; this.add(out, 'misfield', { f: sur(e.name) }); } break;
        case 'field': if (b.fielder === undefined && !e.thrown) { b.fielder = e.f; b.fieldKeeper = !!e.keeper; } break;
        case 'stumps': if (e.runout) b.direct = !!e.direct; break;
        case 'wide': this.add(out, b.lineX !== undefined && b.lineX < 0 ? 'wideLeg' : 'wide', {}); b.calledExtra = true; break;
        case 'noball': this.add(out, e.why === 'height' ? 'noballHigh' : 'noball', {}); b.calledExtra = true; break;
        default: break;
      }
      return out;
    }

    startBall(sim, m, out) {
      this.syncInnings(m);
      const inn = m.inn, s = inn.bat[inn.striker], bp = m.bowlerPlayer();
      const fig = inn.bowl[bp.id];
      this.ball = { bat: sur(s.name), batId: s.id, batRuns: s.runs, bowl: sur(bp.name), bowlId: bp.id, spin: CK.ai.isSpin(bp.bowl) };
      const v = this.vars(m, { figs: fig && fig.balls ? figsText(fig) : '' });
      const ch = m.chase();
      // the moments that need setting up
      if (this.streak.id === bp.id && this.streak.n === 2) { this.add(out, 'hatBall', v); return; }
      if (m.ballsLeft === 1 && (!m.isTest || ch)) { this.add(out, !ch ? 'lastBall' : ch.need <= 6 ? 'lastBallChase' : 'lastBallGone', v); return; }
      if (inn.freeHit) { this.add(out, 'freeHit', v); return; }
      // a word about who is bowling, once an over
      const key = m.cur + ':' + m.overNo;
      if (inn.over.length === 0 && this.overKey !== key) {
        this.overKey = key;
        const sk = m.cur + ':' + bp.id;
        if (!this.seen[sk]) { this.seen[sk] = true; this.add(out, this.ball.spin && this.chance(0.6) ? 'newSpinner' : 'newBowler', v); }
        else if (this.chance(0.55)) this.add(out, 'bowlerBack', v);
      }
    }

    // ---- when the ball is dead and in the book. o: the outcome, res: what Match.apply returned.
    onBall(o, res, m, sim) {
      const out = [], b = this.ball, inn = m.inn;
      this.syncInnings(m);
      const st = inn.bat.find((x) => x.id === b.batId) || { runs: 0, balls: 0 };
      const fig = inn.bowl[b.bowlId] || { wkts: 0, runs: 0, balls: 0 };
      const shot = o.shot && o.shot.kind !== 'miss' ? o.shot : null;
      const bl = sim.ball;
      const azEnd = Math.atan2(bl.x, -(bl.z - F.CREASE_Z)) * DEG;
      const fd = b.fielder !== undefined ? sim.fielders[b.fielder] : null;
      const v = this.vars(m, {
        shot: shot ? shot.shot.toLowerCase() : '', Shot: shot ? shot.shot : '',
        to: b.az !== undefined ? toward(b.az) : '', where: whereTo(o.boundary ? azEnd : (b.az || 0), o.boundary === 6),
        f: fd && !b.fieldKeeper ? sur(fd.name) : '', pos: fd && !b.fieldKeeper && fd.role !== 'bowler' ? fd.label.toLowerCase() : '',
        kmh: b.kmh ? Math.round(b.kmh) : '', n: o.total,
      });
      const legalDot = o.legal && !o.total && !o.wicket;
      let said = false;

      if (o.wicket) {
        said = true;
        this.wicketCall(out, o, v, sim);
        const outB = res.wicket;
        const wv = Object.assign({}, v, { bat: sur(outB.name), runs: outB.runs, ballsb: ballsText(outB.balls) });
        // three in three, or a big haul, outranks the batsman's score
        const mine = o.wicket.how !== 'run out';
        if (mine) { if (this.streak.id === b.bowlId) this.streak.n++; else this.streak = { id: b.bowlId, n: 1 }; }
        if (mine && this.streak.n === 3) this.add(out, 'hattrick', v);
        else if (mine && fig.wkts === 5) this.add(out, 'fiveFor', v);
        else this.add(out, outB.runs === 0 ? (outB.balls <= 1 ? 'golden' : 'duck') : 'wicketScore', wv);
        if (mine && fig.wkts >= 3 && fig.wkts !== 5 && this.streak.n !== 3) this.add(out, 'haul', Object.assign({}, v, { n: fig.wkts }));
        if (res.newBatsman && !res.inningsEnd) {
          const np = m.batTeam.players.find((p) => p.name === res.newBatsman);
          this.add(out, np && np.hand < 0 ? 'newBatL' : 'newBat', { bat: sur(res.newBatsman) });
        }
        this.stand = 0; this.standMark = 0; this.dots = 0; this.bnd = 0;
      } else if (o.boundary) {
        said = true;
        if (o.wide) this.add(out, 'wideFour', v);
        else if (!o.bat) this.add(out, o.lb ? 'legByesFour' : 'byesFour', v);
        else if (o.boundary === 6) this.add(out, b.called === 'air' && this.chance(0.45) ? 'sixAir' : 'six', v);
        else this.add(out, b.edge ? 'fourEdge' : b.called === 'shot' || b.called === 'crack' ? 'fourShort' : b.aerial ? 'fourLoft' : 'four', v);
        if (o.bat) {
          this.bnd++;
          if (this.bnd === 2) this.add(out, 'backToBack', v); else if (this.bnd === 3) this.add(out, 'threeRow', v); else if (this.bnd === 4) this.add(out, 'fourRow', v);
        }
      } else {
        // an ordinary ball: say less about the quiet ones
        const safe = b.called === 'air' && !b.dropped && !!this.add(out, 'airSafe', v);
        v.runsw = o.bat === 1 ? 'a single' : o.bat === 2 ? 'two' : 'three';
        if (o.wide || o.noBall) {
          if (!b.calledExtra) this.add(out, o.wide ? 'wide' : 'noball', v);
          if (o.noBall && o.bat) said = !!this.runsLine(out, o.bat, v);
        } else if (o.b || o.lb) {
          const n = o.b || o.lb, w = o.b ? 'bye' : 'leg bye', t = n === 1 ? 'a ' + w : n + ' ' + w + 's';
          said = !!this.add(out, 'byes', Object.assign({}, v, { byes: t, Byes: cap(n === 1 ? 'one ' + w : t) }));
        } else if (o.bat) {
          // one thing at a time: after a drop or a ball that fell safe, only the bigger scores get a line of their own
          if (safe || b.dropped) said = o.bat >= 2 ? !!this.runsLine(out, o.bat, v) : true;
          else if (b.edge) said = !!this.add(out, 'edgeRuns', v);
          else if (b.called === 'shot' && o.bat < 3) said = !!this.add(out, o.bat === 1 ? 'singleShort' : 'twoShort', v);
          else if (o.bat > 1 || this.quiet >= 1 || this.chance(0.8)) said = !!this.runsLine(out, o.bat, v);
        } else if (!safe) {
          let kind = this.dotKind(o, b, v);
          const lively = kind === 'beaten' || kind === 'beatenIn' || kind === 'swingMiss' || kind === 'edgeSafe' || kind === 'slower';
          if (!lively && b.kmh > 141 && !b.spin && this.chance(0.12)) kind = 'rapid';
          if (b.called === 'shot' && !lively) said = !!this.add(out, 'dotShort', v);
          else if (lively || this.quiet >= 2 || this.chance(0.55)) said = !!this.add(out, kind, v);
        }
      }
      // runs of boundaries and of wickets end with the next ordinary ball
      if (o.legal && !(o.boundary && o.bat && !o.wicket)) this.bnd = 0;
      if (o.legal && !(o.wicket && o.wicket.how !== 'run out') && this.streak.id === b.bowlId) this.streak.n = 0;

      // dots piling up
      if (legalDot) {
        this.dots++;
        if ((this.dots === 3 || this.dots === 5) && !res.overEnd) { this.add(out, 'dotStreak', Object.assign({}, v, { n: this.dots })); said = true; }
      } else if (o.legal || o.total) this.dots = 0;

      // landmarks
      if (!o.wicket) {
        this.stand += o.total;
        if (b.batRuns < 100 && st.runs >= 100) this.add(out, 'hundred', Object.assign({}, v, { ballsb: ballsText(st.balls) }));
        else if (b.batRuns < 50 && st.runs >= 50) this.add(out, 'fifty', Object.assign({}, v, { ballsb: ballsText(st.balls) }));
        if (this.standMark < 2 && this.stand >= 100) { this.standMark = 2; this.add(out, 'stand100', v); }
        else if (this.standMark < 1 && this.stand >= 50) { this.standMark = 1; this.add(out, 'stand', v); }
      }
      const mark = Math.floor(inn.runs / 50);
      if (mark > this.teamMark) {
        this.teamMark = mark;
        if (!res.inningsEnd) this.add(out, 'teamUp', Object.assign({}, v, { mark: MARKS[mark * 50] || String(mark * 50) }));
      }

      // the over, the innings, the match
      const ch = m.chase();
      if (res.matchEnd) {
        const r = m.result;
        this.add(out, r.draw ? 'draw' : r.winner === null ? 'tie' : m.lastInnings && inn.runs >= m.target ? 'winChase' : 'winDefend', { result: r.text });
      } else if (res.inningsEnd) {
        const iv = Object.assign({}, v, { target: m.target !== null && m.targetInn === m.cur + 1 ? m.target : '', runs: inn.runs });
        this.add(out, res.declared ? 'declared' : inn.wkts >= 10 ? 'allOut' : 'inningsEnd', iv);
      } else if (res.stumps) {
        this.add(out, 'stumps', Object.assign({}, v, { day: res.stumps }));
      } else if (res.overEnd && m.isTest) {
        const ov = inn.overs[inn.overs.length - 1];
        const ovv = Object.assign({}, v, { n: ov.runs, ov: m.overNo === 1 ? '1 over' : m.overNo + ' overs' });
        const wk = ov.chips.some((c) => c.k === 'wkt');
        if (ch && ch.need > 0) this.add(out, ch.left <= 60 ? (ch.left === 6 ? 'finalOver' : 'overEndChase') : 'overEndTestChase', ovv);
        else if (ov.runs === 0 && !wk) this.add(out, 'maiden', ovv);
        else if (ov.runs >= 14) this.add(out, 'bigOver', ovv);
        else if (m.cur > 0 && this.chance(0.3)) this.add(out, 'overEndTest', ovv);
        else if (this.chance(0.7)) this.add(out, ov.runs <= 2 ? 'tightOver' : 'overEnd', ovv);
        if (st.runs >= 20 && !o.wicket && this.chance(0.25)) this.add(out, 'colourBat', Object.assign({}, v, { runs: st.runs, ballsb: ballsText(st.balls) }));
      } else if (res.overEnd) {
        const ov = inn.overs[inn.overs.length - 1], done = m.overNo;
        const ovv = Object.assign({}, v, { n: ov.runs, ov: done === 1 ? '1 over' : done + ' overs' });
        const wk = ov.chips.some((c) => c.k === 'wkt');
        if (ch && ch.need > 0) this.add(out, ch.left === 6 ? 'finalOver' : 'overEndChase', ovv);
        else if (m.ballsLeft === 6) this.add(out, 'finalOverFirst', ovv);
        else if (ov.runs === 0 && !wk) this.add(out, 'maiden', ovv);
        else if (ov.runs >= 14) this.add(out, 'bigOver', ovv);
        else if (ov.runs <= 3) this.add(out, 'tightOver', ovv);
        else this.add(out, 'overEnd', ovv);
        // a little more if there is nothing else going on
        if (st.runs >= 20 && !o.wicket && this.chance(0.4)) this.add(out, 'colourBat', Object.assign({}, v, { runs: st.runs, ballsb: ballsText(st.balls) }));
        else if (inn.balls >= 12 && this.chance(0.3)) this.add(out, 'colourRate', Object.assign({}, v, { rr: m.runRate().toFixed(1) }));
      } else if (ch && ch.need > 0) {
        // a tight finish gets the sum after every ball
        const alive = ch.need <= ch.left * 3;           // still gettable
        if (ch.need === 1) this.add(out, 'level', v);
        else if (alive && (ch.left <= 6 || ch.need <= 10 || (ch.left <= 18 && ch.left % 2 === 0))) this.add(out, ch.need <= 4 && this.chance(0.5) ? 'oneHit' : 'need', v);
      }
      this.quiet = said || out.length ? 0 : this.quiet + 1;
      return out;
    }

    runsLine(out, n, v) { return this.add(out, n === 1 ? 'single' : n === 2 ? 'two' : 'three', v); }

    dotKind(o, b, v) {
      const sh = o.shot;
      if (!sh) return b.pad ? 'padDot' : b.lineX > 0.3 && this.chance(0.6) ? 'leaveOff' : 'leave';
      if (sh.kind === 'miss') {
        if (b.pad && this.chance(0.5)) return 'padDot';
        if (b.dname === 'Slower ball' && this.chance(0.5)) return 'slower';
        return sh.why === 'beaten outside' ? 'beaten' : sh.why === 'beaten inside' ? 'beatenIn' : sh.type === 'defend' ? 'beaten' : 'swingMiss';
      }
      if (sh.kind === 'edge') return 'edgeSafe';
      if (sh.type === 'defend') return 'defend';
      return v.f ? 'toFielder' : 'dotHit';
    }

    wicketCall(out, o, v, sim) {
      const w = o.wicket, b = this.ball;
      const wv = Object.assign({}, v, { bat: sur(w.name) });
      if (w.how === 'bowled') return this.add(out, 'bowled', wv);
      if (w.how === 'lbw') return this.add(out, 'lbw', wv);
      if (w.how === 'stumped') return this.add(out, 'stumped', wv);
      if (w.how === 'run out') return this.add(out, b.direct ? 'runoutDirect' : 'runout', wv);
      // caught: by whom, and where
      const c = b.catcher !== undefined ? sim.fielders[b.catcher] : null;
      wv.f = sur(w.fielder || (c && c.name));
      wv.pos = c && c.role !== 'keeper' && c.role !== 'bowler' ? c.label.toLowerCase() : '';
      if (w.keeper) return this.add(out, 'caughtBehind', wv);
      if (w.cb) return this.add(out, 'caughtBowled', wv);
      if (b.hard && this.chance(0.75)) return this.add(out, 'caughtHard', wv);
      if (c && /slip|gully/i.test(c.label)) return this.add(out, 'caughtSlip', wv);
      return this.add(out, b.called === 'air' && this.chance(0.6) ? 'caughtAir' : 'caught', wv);
    }
  }

  CK.Commentator = Commentator;
  CK.talk = { BANK, TONE, whereTo, toward, sur };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
