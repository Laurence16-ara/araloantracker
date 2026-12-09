import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { buildXlsx } from './xlsx.js'

test('xlsx has the workbook parts and escapes text', () => {
  const files = unzipSync(buildXlsx([{ name: 'Nov/2026', rows: [{ Name: 'A & <B>', Amount: 5000.5 }] }]))
  for (const f of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(files[f], f)
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
  assert.match(sheet, /A &amp; &lt;B&gt;/)
  assert.match(sheet, /<v>5000.5<\/v>/)
  assert.match(strFromU8(files['xl/workbook.xml']), /name="Nov 2026"/)
})
