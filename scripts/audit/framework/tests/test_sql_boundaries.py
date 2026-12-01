"""SQL boundary scanner: Map.delete / router.delete false positives and interpolations."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from framework.scanners.heuristics import has_direct_sql, has_executable_sql  # noqa: E402
from framework.scanners.sql_boundaries import scan  # noqa: E402


class SqlBoundariesTests(unittest.TestCase):
    def test_map_delete_is_not_sql_outside_repository(self):
        rel = "whatsapp-bot/src/middleware/conversation-search-rate-limit.middleware.js"
        text = """
const buckets = new Map();
function purgeExpiredBuckets(now) {
  for (const [key, entry] of buckets.entries()) {
    if (now - entry.windowStart >= 60_000) buckets.delete(key);
  }
}
"""
        self.assertFalse(has_direct_sql(text))
        self.assertFalse(has_executable_sql(text))
        outside = [item for item in scan({rel: text}) if item.subcategory == "sql-outside-repository"]
        self.assertEqual(outside, [])

    def test_router_delete_is_not_sql_outside_repository(self):
        rel = "whatsapp-bot/src/routes/flow-management.routes.js"
        text = """
import express from 'express';
const nodesRouter = express.Router();
nodesRouter.delete('/:nodeId', deleteNode);
nodesRouter.patch('/:nodeId', updateNode);
"""
        self.assertFalse(has_direct_sql(text))
        self.assertFalse(has_executable_sql(text))
        outside = [item for item in scan({rel: text}) if item.subcategory == "sql-outside-repository"]
        self.assertEqual(outside, [])

    def test_query_call_outside_repository_is_flagged(self):
        rel = "whatsapp-bot/src/middleware/example-sql.middleware.js"
        text = """
import { query } from '../db/index.js';
export async function peek(req, res) {
  const { rows } = await query('SELECT 1 AS ok');
  res.json(rows);
}
"""
        self.assertTrue(has_direct_sql(text))
        self.assertTrue(has_executable_sql(text))
        outside = [item for item in scan({rel: text}) if item.subcategory == "sql-outside-repository"]
        self.assertEqual(len(outside), 1)
        self.assertEqual(outside[0].file, rel)

    def test_quoted_timezone_interpolation_is_high(self):
        rel = "whatsapp-bot/src/monitoring/example.repository.js"
        text = (
            "const SQL = `SELECT CAST(($1 AT TIME ZONE 'UTC') "
            "AT TIME ZONE N'${TZ}' AS date) AS day_ar`;"
        )
        quoted = [item for item in scan({rel: text}) if item.subcategory == "sql-interpolation"]
        self.assertEqual(len(quoted), 1)
        self.assertEqual(quoted[0].severity, "high")
        self.assertGreaterEqual(quoted[0].evidence.get("quoted") or 0, 1)

    def test_bind_timezone_parameter_is_not_quoted_interpolation(self):
        rel = "whatsapp-bot/src/monitoring/example.repository.js"
        text = (
            "const SQL = `SELECT CAST(($1 AT TIME ZONE 'UTC') "
            "AT TIME ZONE $3 AS date) AS day_ar`;\n"
            "await query(SQL, [asOf, days, ARGENTINA_PRESENTATION_TZ]);"
        )
        interps = [item for item in scan({rel: text}) if item.subcategory == "sql-interpolation"]
        self.assertEqual(interps, [])

    def test_flow_catalog_closed_set_assignments_are_not_runtime(self):
        rel = "whatsapp-bot/src/repositories/flow-catalog.repository.js"
        text = """
const VERSION_PATCH_COLUMNS = Object.freeze({ status: 'status' });
export function bindClosedAssignments(columnMap, patch) {
  const assignments = [];
  const values = [];
  for (const [key, col] of Object.entries(columnMap)) {
    if (patch[key] === undefined) continue;
    values.push(patch[key]);
    assignments.push(`${col} = $${values.length}`);
  }
  return { assignments, values };
}
async function updateVersion(versionId, patch) {
  const { assignments, values } = bindClosedAssignments(VERSION_PATCH_COLUMNS, patch);
  values.push(versionId);
  await query(
    `UPDATE dbo.flow_versions SET ${assignments.join(', ')}
     OUTPUT INSERTED.* WHERE id = $${values.length}`,
    values,
  );
}
"""
        interps = [item for item in scan({rel: text}) if item.subcategory == "sql-interpolation"]
        self.assertEqual(len(interps), 1)
        self.assertEqual(interps[0].evidence.get("runtime"), 0)
        self.assertGreater(interps[0].evidence.get("other") or 0, 0)
        self.assertEqual(interps[0].severity, "low")


if __name__ == "__main__":
    unittest.main()
