// What the props are painted with: colour (sRGB), roughness, metal, how much it wears (0 none), and light of its own.
export const PAINTS = {
  green: { c: '#1d5230', r: 0.42, m: 0.0, w: 0.8 }, cream: { c: '#dcd6c2', r: 0.45, m: 0, w: 0.6 }, white: { c: '#e9e9e4', r: 0.38, m: 0, w: 0.45 }, red: { c: '#b3231f', r: 0.38, m: 0, w: 0.45 },
  navy: { c: '#1b2f52', r: 0.45, m: 0, w: 0.5 }, yellow: { c: '#e0a81c', r: 0.45, m: 0, w: 0.7 }, orange: { c: '#d9591c', r: 0.6, m: 0, w: 0.3 },
  dark: { c: '#1b1d1f', r: 0.62, m: 0.1, w: 0.4 }, black: { c: '#101113', r: 0.5, m: 0, w: 0.15 }, rubber: { c: '#17181a', r: 0.88, m: 0, w: 0.5 }, vinyl: { c: '#202226', r: 0.6, m: 0, w: 0.3 }, tread: { c: '#4a4d4f', r: 0.55, m: 0.6, w: 0.8 },
  steel: { c: '#a9adb0', r: 0.38, m: 0.85, w: 0.4 }, alu: { c: '#c3c7ca', r: 0.45, m: 0.7, w: 0.25 }, drum: { c: '#8d8c88', r: 0.36, m: 0.85, w: 1.0 }, rust: { c: '#6a4a36', r: 0.8, m: 0.4, w: 1.0 },
  tarp: { c: '#6f8794', r: 0.62, m: 0, w: 0.5 }, tarp2: { c: '#dfe3e2', r: 0.6, m: 0, w: 0.5 }, strap: { c: '#23262a', r: 0.8, m: 0, w: 0.1 }, wood: { c: '#8a5a33', r: 0.55, m: 0, w: 0.3 }, ply: { c: '#3a3d40', r: 0.85, m: 0, w: 0.6 }, grass: { c: '#4c6a2a', r: 0.95, m: 0, w: 0.2 },
  teal: { c: '#1f7a6a', r: 0.55, m: 0, w: 0.4 }, blue: { c: '#1f56a8', r: 0.4, m: 0, w: 0.3 },
  team: { c: '#ffffff', r: 0.42, m: 0, w: 0.15, team: 1 },                                     // the side's own colour, put on in the game
  lamp: { c: '#e8edf0', r: 0.15, m: 0.2, w: 0 }, amber: { c: '#e08a1a', r: 0.25, m: 0, w: 0, glow: 0.35 }, tally: { c: '#ff2a18', r: 0.3, m: 0, w: 0, glow: 2.2 }, screen: { c: '#7fb0d8', r: 0.25, m: 0, w: 0, glow: 0.7 }, green2: { c: '#0f8a4c', r: 0.35, m: 0, w: 0, glow: 0.25 },
  silver: { c: '#d9dadb', r: 0.16, m: 1.0, w: 0 }, gold: { c: '#e2b352', r: 0.20, m: 1.0, w: 0 }, lacquer: { c: '#1b1310', r: 0.18, m: 0, w: 0 }, leather: { c: '#8e1414', r: 0.38, m: 0, w: 0 }, seam: { c: '#efe8d6', r: 0.7, m: 0, w: 0 },
  tealwater: { c: '#8fd0e6', r: 0.12, m: 0, w: 0 },
  lens: { c: '#1b2a44', r: 0.05, m: 0.5, w: 0 },
  wsand: { c: '#b9b19a', r: 0.9, m: 0, w: 0.6 },
  steelw: { c: '#d5d8d8', r: 0.5, m: 0.2, w: 0.6 },
  glass: { c: '#b9ccd6', r: 0.08, m: 0, w: 0, glass: 1 },
};
