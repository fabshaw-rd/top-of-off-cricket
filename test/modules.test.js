// How the source files lean on each other. The engine knows nothing of the page, nobody imports in a circle (so that no file can
// run before something it needs), and nothing is left lying about in the global scope.
import fs from 'fs';
import path from 'path';
const root = new URL('../src/', import.meta.url).pathname, ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const files = fs.readdirSync(root, { recursive: true }).filter((f) => /\.js$/.test(f)), code = (f) => fs.readFileSync(root + f, 'utf8'), bare = (f) => code(f).replace(/^\s*\/\/.*$/gm, '');
const uses = Object.fromEntries(files.map((f) => [f, [...code(f).matchAll(/^(?:import|export)\b[^'\n]*from '([^']+)';/gm)].map((m) => (m[1][0] === '.' ? path.join(path.dirname(f), m[1]) : m[1]))]));
const lost = files.flatMap((f) => uses[f].filter((u) => !/^three(\/tsl)?$/.test(u) && !files.includes(u)).map((u) => f + ' wants ' + u)); ok(!lost.length, files.length + ' modules, every import leads somewhere' + (lost.length ? ': ' + lost : ''));
const layer = (f) => f.split('/')[0], bad = files.flatMap((f) => uses[f].filter((u) => (layer(f) === 'core' && layer(u) !== 'core') || (layer(f) === 'view' && layer(u) === 'ui' && u !== 'ui/loader.js')).map((u) => f + ' -> ' + u));
ok(!bad.length, 'src/core imports only src/core, and src/view nothing of the page but its data' + (bad.length ? ': ' + bad.join(', ') : ''));
const seen = {}, rings = []; const go = (f, way) => { if (way.includes(f)) { rings.push(way.slice(way.indexOf(f)).concat(f).join(' > ')); return; } if (seen[f]) return; for (const u of uses[f] || []) go(u, way.concat(f)); seen[f] = 1; }; files.forEach((f) => go(f, []));
ok(!rings.length, 'nobody imports in a circle' + (rings.length ? ': ' + rings.join(' | ') : ''));
// the page has two names of ours: TOPOFOFF, by which the loader starts the game, and __harness, by which a test asks for its insides
const names = files.flatMap((f) => [...bare(f).matchAll(/\b(?:window|globalThis)\.(CK|[A-Z]\w+|__\w+)\s*(?:=[^=]|\()/g)].map((m) => m[1])).filter((n) => !['TOPOFOFF', '__harness'].includes(n)); ok(!names.length && !files.some((f) => /\bCK\b/.test(bare(f))), 'nothing in the global scope' + (names.length ? ': ' + [...new Set(names)] : ''));
const before = new Set(Object.getOwnPropertyNames(globalThis)); const Core = await import('../src/core/index.js'); const left = Object.getOwnPropertyNames(globalThis).filter((k) => !before.has(k)); ok(!left.length && Core.Match && Core.Sim, 'the engine loads by itself in Node and leaves nothing behind' + (left.length ? ': ' + left : ''));
