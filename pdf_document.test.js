import { test } from "node:test"
import assert from "node:assert/strict"
import { PdfDocument } from "./pdf_document.js"

test("writes a valid PDF: every cross-reference points at its object", () => {
  const pdf = new PdfDocument({ title: "Test" })
  pdf.text("Hello (world) \\ “quotes” – café 🚗", 48, 60, { size: 12, bold: true })
  pdf.addPage().rect(10, 10, 50, 20, "#257de0")
  const file = pdf.output()

  assert.ok(file.startsWith("%PDF-1.4"))
  assert.ok(file.endsWith("%%EOF\n"))
  assert.ok([...file].every(char => char.charCodeAt(0) < 128))

  const xref = Number(file.match(/startxref\n(\d+)/)[1])
  assert.ok(file.slice(xref).startsWith("xref"))
  const offsets = [...file.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(match => Number(match[1]))
  offsets.forEach((offset, i) => assert.ok(file.slice(offset).startsWith(`${i + 1} 0 obj`)))
  assert.match(file, /\/Count 2/)
})

test("escapes PDF syntax, keeps Latin characters, and drops emoji", () => {
  const pdf = new PdfDocument()
  pdf.text("A (b) \\ “c” – é 🚗", 0, 0)
  assert.match(pdf.ops[0], /\(A \\\(b\\\) \\\\ \\223c\\224 \\226 \\351\)/)
})

test("measures and wraps text", () => {
  const pdf = new PdfDocument()
  assert.equal(pdf.textWidth("MM", 10), 16.66)
  assert.deepEqual(pdf.wrap("one two three four", pdf.textWidth("one two three", 10)), ["one two three", "four"])
})
