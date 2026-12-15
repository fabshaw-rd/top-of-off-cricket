// Usage: node tools/cook/validate.js <file.glb>
const fs = require('fs'), validator = require('gltf-validator');
validator.validateBytes(new Uint8Array(fs.readFileSync(process.argv[2]))).then((r) => {
  const i = r.issues;
  console.log('errors', i.numErrors, 'warnings', i.numWarnings, 'infos', i.numInfos, 'hints', i.numHints);
  const seen = {};
  for (const m of i.messages) { const k = m.code; seen[k] = (seen[k] || 0) + 1; if (seen[k] <= 2) console.log(' ', m.severity, m.code, m.pointer || '', m.message); }
  console.log(JSON.stringify(r.info));
});
