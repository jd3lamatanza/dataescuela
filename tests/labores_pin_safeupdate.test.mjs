import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { strict as assert } from 'node:assert'

test('las actualizaciones del PIN identifican la única fila para safeupdate', () => {
  const sql = readFileSync(new URL('../supabase/migrations/0140_labores_pin_safeupdate.sql', import.meta.url), 'utf8')
  const updates = sql.match(/update public\.labores_pin\b[^;]*;/gi) ?? []
  assert.equal(updates.length, 4)
  for (const update of updates) assert.match(update, /\bwhere\s+id\s*=\s*true\s*;/i)
})
