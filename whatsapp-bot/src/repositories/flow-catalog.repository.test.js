import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VERSION_PATCH_COLUMNS,
  NODE_PATCH_COLUMNS,
  TRANSITION_PATCH_COLUMNS,
  bindClosedAssignments,
} from './flow-catalog.repository.js';

const SQL_IDENT = /^[a-z][a-z0-9_]*$/;

test('columnas de patch son un conjunto cerrado de identificadores SQL', () => {
  for (const col of Object.values(VERSION_PATCH_COLUMNS)) {
    assert.match(col, SQL_IDENT);
  }
  for (const col of Object.values(NODE_PATCH_COLUMNS)) {
    assert.match(col, SQL_IDENT);
  }
  for (const col of Object.values(TRANSITION_PATCH_COLUMNS)) {
    assert.match(col, SQL_IDENT);
  }
});

test('bindClosedAssignments solo interpola columnas del mapa y bindea valores', () => {
  const { assignments, values } = bindClosedAssignments(VERSION_PATCH_COLUMNS, {
    status: 'published',
    metadataJson: { k: 1 },
    ignored: 'no-col',
  });
  assert.deepEqual(assignments, ['status = $1', 'metadata_json = $2']);
  assert.equal(values[0], 'published');
  assert.equal(values[1], JSON.stringify({ k: 1 }));
});

test('bindClosedAssignments vacío no inventa SET', () => {
  const { assignments, values } = bindClosedAssignments(NODE_PATCH_COLUMNS, {});
  assert.deepEqual(assignments, []);
  assert.deepEqual(values, []);
});
