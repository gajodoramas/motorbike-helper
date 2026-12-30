// node --test : checks that the 3D model, the parts list and the texts agree.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { readFileSync } = require('node:fs'), { gunzipSync } = require('node:zlib'), vm = require('node:vm');

const read = f => readFileSync(`${__dirname}/../src/${f}`, 'utf8');
const { EN, ES, SYSTEMS, PARTS, MODEL } = vm.runInNewContext(['en', 'es', 'bike', 'model'].map(f => read(f + '.js')).join('\n') + '\n;({EN, ES, SYSTEMS, PARTS, MODEL})');
const shape = (o, p = '') => typeof o !== 'object' ? [p] : Object.keys(o).flatMap(k => shape(o[k], p + '.' + k)).sort();

const data = gunzipSync(Buffer.from(MODEL, 'base64')), glb = data.subarray(data.indexOf('glTF\x02'));
const { nodes } = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
const fasteners = nodes.filter(n => n.extras?.parent), solids = nodes.filter(n => n.mesh !== undefined && !n.extras?.parent);
const ids = [...PARTS].map(p => p.id);

test('both languages have the same keys', () => assert.equal(shape(ES).join('\n'), shape(EN).join('\n')));
test('part ids are unique and match the model', () => {
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(solids.map(n => n.name).sort(), [...ids].sort());
});
test('every part and system has text', () => {
  for (const id of ids) assert.equal(EN.parts[id]?.length, 2, id);
  for (const s of SYSTEMS) assert.ok(EN.systems[s.id]?.name && EN.systems[s.id].how, s.id);
});
test('fasteners have unique ids and belong to a part', () => {
  assert.equal(new Set(fasteners.map(n => n.name)).size, fasteners.length);
  for (const n of fasteners) assert.ok(ids.includes(n.extras.parent), n.name);
});
