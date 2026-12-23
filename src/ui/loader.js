// What the loader hands the game when it starts it. The loader (starter.js, vault.js) is a small script of its own that runs
// while the game is still on its way; LOADER is the argument it calls the game with (tools/build.js puts the bundle in a function).
//   asset: the game's data (vault.js)   mark(name): notes the time for tools/cachetest.js   here: resolves when all the data has come
export const { asset, mark, here, times } = LOADER;
