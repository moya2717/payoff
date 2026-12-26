// The closet on paper: what's in stock, with a small photo, a box to tick, and room
// to write down each sale, then what's sold. It leaves out your cards and balances, so
// it's safe to leave lying around.

import { PdfDocument } from "./pdf_document.js"
import { SQUARE } from "./photos.js"
import { parseDate } from "./pay_schedule.js"
import { INK, MUTED, RULE, MARGIN, PAGE_BOTTOM, tiles, heading, footers } from "./report_parts.js"
import { fullDate, isSet, sum, money } from "./helpers.js"

const NAME = MARGIN + 20
const NAME_WIDTH = 250
const LINE = 13
const PHOTO = 34

// squares is a Map of photo id → JPEG bytes, from Photos.
export function buildClosetList(ledger, { now = new Date(), squares = new Map() } = {}) {
  const { inStock, sold } = ledger.clothes
  const pdf = new PdfDocument({ title: "Closet for cash" })
  const right = pdf.width - MARGIN
  const pieces = items => sum(items, item => ledger.clothes.pieces(item))
  const rows = items => items.map(item => ({ item, square: squares.get(ledger.clothes.coverOf(item)), pieces: ledger.clothes.pieces(item), contents: ledger.clothes.contents(item) }))

  pdf.text("Closet for cash", MARGIN, MARGIN + 20, { size: 22, bold: true, color: INK })
  pdf.text(`Made with Payoff on ${fullDate(now)}`, MARGIN, MARGIN + 38, { size: 9, color: MUTED })
  let y = tiles(pdf, MARGIN + 52, [
    ["Pieces in stock", String(pieces(inStock))],
    ["Asking", money(sum(inStock, "asking"))],
    ["Pieces sold", String(pieces(sold))],
    ["Sold for", money(sum(sold, "soldFor"))]
  ]) + 20

  y = table(pdf, y, "In stock", rows(inStock), {
    columns: [["Asking", 380], ["Sold for", 470], ["Date sold", right]],
    empty: "Nothing in stock.",
    draw(item, y) {
      box(pdf, MARGIN, y - 9)
      if (isSet(item.asking)) pdf.text(money(item.asking), 380, y, { size: 10, color: INK, align: "right" })
      pdf.line(405, y + 2, 470, y + 2, { color: MUTED })
      pdf.line(490, y + 2, right, y + 2, { color: MUTED })
    }
  })

  table(pdf, y + 16, "Sold", rows(sold), {
    columns: [["Asking", 380], ["Sold for", 470], ["Date sold", right]],
    empty: "Nothing sold yet.",
    draw(item, y) {
      if (isSet(item.asking)) pdf.text(money(item.asking), 380, y, { size: 10, color: MUTED, align: "right" })
      pdf.text(money(item.soldFor), 470, y, { size: 10, bold: true, color: INK, align: "right" })
      pdf.text(fullDate(parseDate(item.soldOn)), right, y, { size: 10, color: INK, align: "right" })
    }
  })

  footers(pdf, "Closet for cash · Payoff")
  return pdf.output()
}

// One row per item, with the column names again at the top of each new page. A
// bundle says how many pieces it is, with what's inside listed under it.
function table(pdf, y, title, rows, { columns, empty, draw }) {
  const right = pdf.width - MARGIN
  const indent = rows.some(row => row.square) ? PHOTO + 10 : 0
  const top = (y, text) => {
    y = heading(pdf, text, y)
    pdf.text("Item", NAME + indent, y + 6, { size: 8, color: MUTED })
    columns.forEach(([label, x]) => pdf.text(label, x, y + 6, { size: 8, color: MUTED, align: "right" }))
    pdf.line(MARGIN, y + 12, right, y + 12, { color: RULE })
    return y + 12
  }
  const newPage = () => { pdf.addPage(); return MARGIN }

  if (y + 80 > PAGE_BOTTOM) y = newPage()
  y = top(y, title)

  if (rows.length === 0) {
    pdf.text(empty, NAME, y + 18, { size: 10, color: MUTED })
    return y + 26
  }

  for (const { item, square, pieces, contents } of rows) {
    const width = NAME_WIDTH - indent
    const lines = pdf.wrap(pieces > 1 ? `${item.name} (${pieces} pieces)` : item.name, width, 10)
    const inside = pdf.wrap(contents.map(({ name }) => name).join(", "), width, 8)
    const height = Math.max(Math.max(1, lines.length) * LINE + inside.length * 10 + 11, square ? PHOTO + 8 : 0)
    if (y + height > PAGE_BOTTOM) y = top(newPage(), `${title} (continued)`)
    if (square) pdf.jpeg(square, NAME, y + 4, PHOTO, PHOTO, { pixels: SQUARE })
    lines.forEach((line, i) => pdf.text(line, NAME + indent, y + 16 + i * LINE, { size: 10, color: INK }))
    inside.forEach((line, i) => pdf.text(line, NAME + indent, y + 14 + lines.length * LINE + i * 10, { size: 8, color: MUTED }))
    draw(item, y + 16)
    y += height
    pdf.line(MARGIN, y, right, y, { color: RULE })
  }
  return y
}

function box(pdf, x, y, size = 10) {
  pdf.line(x, y, x + size, y, { color: INK, width: 0.75 })
  pdf.line(x + size, y, x + size, y + size, { color: INK, width: 0.75 })
  pdf.line(x + size, y + size, x, y + size, { color: INK, width: 0.75 })
  pdf.line(x, y + size, x, y, { color: INK, width: 0.75 })
}
