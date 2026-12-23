// The same triangles in the order that lets a graphics chip use a point it has just worked out for the next ones too. A point of a player
// costs it four bones and the hang of the clothes, a spectator's five poses, so this is worth more than the triangles are.
//   const { inOrder, cost } = await require('./order.js')();
// inOrder(corners): a new list. cost(corners): how many points a chip works out for it if it remembers the last 16
//   node tools/cook/order.js        puts the lists in assets/gear.json and assets/fan.json in order (their cooks do so too)
const fs = require('fs'), path = require('path');
module.exports = async () => {
  const { MeshoptEncoder: E } = await import('meshoptimizer'); await E.ready;
  return {
    inOrder(ix) { if (!ix.length) return Array.from(ix); const a = Uint32Array.from(ix), [to, n] = E.reorderMesh(a, true, false), back = new Uint32Array(n); to.forEach((t, v) => { if (t !== 0xffffffff) back[t] = v; }); return Array.from(a, (i) => back[i]); },
    cost(ix) { const q = []; let n = 0; for (const v of ix) if (!q.includes(v)) { n++; q.push(v); if (q.length > 16) q.shift(); } return n; },
  };
};
if (require.main === module) module.exports().then(({ inOrder, cost }) => {
  const un = (s) => { const u = new Uint8Array(Buffer.from(s, 'base64')); return new Uint16Array(u.buffer); }, to = (a) => Buffer.from(Uint16Array.from(a).buffer).toString('base64'), at = (f) => path.join(__dirname, '../../assets', f);
  const again = (name, s) => { const a = un(s), b = inOrder(a); console.log(name.padEnd(10), a.length / 3, 'triangles, points worked out', cost(a), '>', cost(b)); return to(b); };
  const G = JSON.parse(fs.readFileSync(at('gear.json'))); for (const k in G) G[k].l = G[k].l.map((s) => again(k, s)); fs.writeFileSync(at('gear.json'), JSON.stringify(G));
  const F = JSON.parse(fs.readFileSync(at('fan.json'))); for (const k of ['index', 'far', 'tiny']) if (F[k]) F[k] = again('fan ' + k, F[k]); fs.writeFileSync(at('fan.json'), JSON.stringify(F));
});
