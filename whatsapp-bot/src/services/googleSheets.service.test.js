import test from 'node:test';
import assert from 'node:assert/strict';
import { columnToLetter, GoogleSheetsService } from './googleSheets.service.js';
import { config } from '../config.js';

test('columnToLetter mapea índices de columna', () => {
  assert.equal(columnToLetter(0), 'A');
  assert.equal(columnToLetter(12), 'M');
  assert.equal(columnToLetter(13), 'N');
  assert.equal(columnToLetter(25), 'Z');
  assert.equal(columnToLetter(26), 'AA');
});


test('appendRow completa los encabezados y updateManagedCells preserva las columnas administrativas', async (t) => {
  for (const [key, value] of Object.entries({
    googleSheetsEnabled: true,
    googleSheetsSpreadsheetId: 'test-sheet',
    googleSheetsTabName: 'Registro',
    googleServiceAccountEmail: 'local@example.test',
    googlePrivateKey: 'test-key',
  })) {
    const previous = config[key];
    config[key] = value;
    t.after(() => { config[key] = previous; });
  }

  const calls = [];
  const sheets = new GoogleSheetsService({
    async read(range) {
      calls.push(['read', range]);
      return [['Nombre', 'Nota interna']];
    },
    async update(range, rows) { calls.push(['update', range, rows]); },
    async append(range, rows) {
      calls.push(['append', range, rows]);
      return 'Registro!A2:C2';
    },
    async batchUpdate(data) { calls.push(['batchUpdate', data]); },
  });
  assert.deepEqual(await sheets.appendRow({
    rowValues: ['Ana', '', 'ana@example.test'],
    headers: ['Nombre', 'Email'],
  }), { skipped: false, updatedRange: 'Registro!A2:C2' });

  assert.deepEqual(await sheets.updateManagedCells('Registro', ['Nombre', 'Nota interna', 'Email'], 2, {
    Email: '=literal',
    Desconocido: 'ignorar',
  }), { skipped: false, updated: true, cells: 1 });
  assert.deepEqual(calls, [
    ['read', 'Registro!A:Z'],
    ['update', 'Registro!A1:C1', [['Nombre', 'Nota interna', 'Email']]],
    ['append', 'Registro!A:Z', [['Ana', '', 'ana@example.test']]],
    ['batchUpdate', [{ range: 'Registro!C2', values: [['=literal']] }]],
  ]);
});
