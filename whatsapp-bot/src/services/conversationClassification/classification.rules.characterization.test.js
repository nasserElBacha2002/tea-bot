import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchAllNodePatterns,
  matchNodePattern,
  accumulateNodeDimensions,
  isGenericNode,
} from './classification.rules.js';

test('matchAllNodePatterns acumula múltiples coincidencias en orden de reglas', () => {
  const patches = matchAllNodePatterns('no_pd_informes', 'main-menu', null);
  assert.ok(patches.length >= 2);
  assert.equal(patches[0].matchedRule, 'node_family:pd');
  const hasInformes = patches.some((p) => p.specificReason === 'informes');
  assert.equal(hasInformes, true);
});

test('matchNodePattern devuelve solo el primer patch', () => {
  const first = matchNodePattern('no_pd_informes', 'main-menu', null);
  assert.equal(first.matchedRule, 'node_family:pd');
});

test('accumulateNodeDimensions aplica patches en orden de visita', () => {
  const dims = accumulateNodeDimensions(
    ['welcome', 'no_pd_menu', 'no_pd_informes'],
    'main-menu',
    'v11',
  );
  assert.equal(dims.programName, 'periodismo_deportivo');
  assert.equal(dims.specificReason, 'informes');
  assert.equal(dims.matchedRule, 'node_suffix:informes');
});

test('nodos genéricos no aportan dimensiones', () => {
  const dims = accumulateNodeDimensions(['human_handoff', 'welcome'], 'main-menu', 'v11');
  assert.equal(dims.matchedNode, null);
  assert.equal(isGenericNode('no_menu'), true);
});

test('sin coincidencia matchNodePattern es null', () => {
  assert.equal(matchNodePattern('totally_unknown_xyz'), null);
});