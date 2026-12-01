import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitSqlBatches,
  listMigrationFiles,
  assertSqlServerDatabaseName,
  quoteSqlServerIdentifier,
} from './migration-runner.js';

test('splitSqlBatches separa por GO', () => {
  const sql = 'SELECT 1;\nGO\nSELECT 2;';
  const batches = splitSqlBatches(sql);
  assert.equal(batches.length, 2);
});

test('assertSqlServerDatabaseName acepta tea-bot y rechaza identificadores inseguros', () => {
  assert.equal(assertSqlServerDatabaseName('tea-bot'), 'tea-bot');
  assert.equal(assertSqlServerDatabaseName('tea_bot_test_local'), 'tea_bot_test_local');
  assert.throws(() => assertSqlServerDatabaseName("x'; DROP DATABASE master;--"), /inválido/);
  assert.throws(() => assertSqlServerDatabaseName(''), /inválido/);
  assert.throws(() => assertSqlServerDatabaseName('1leading-digit'), /inválido/);
});

test('quoteSqlServerIdentifier delimita con corchetes SQL Server', () => {
  assert.equal(quoteSqlServerIdentifier('tea-bot'), '[tea-bot]');
  assert.equal(quoteSqlServerIdentifier('tea_bot'), '[tea_bot]');
});

test('listMigrationFiles devuelve solo .sql ordenados', async () => {
  const files = await listMigrationFiles();
  assert.ok(files.length >= 1);
  assert.ok(files.every((f) => f.endsWith('.sql')));
  const sorted = [...files].sort();
  assert.deepEqual(files, sorted);
});
