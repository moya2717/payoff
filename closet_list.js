// The closet on paper: what's in stock, with a box to tick and room to write
// down each sale, then what's sold. It leaves out your cards and balances, so
// it's safe to leave lying around.

import { PdfDocument } from "./pdf_document.js"
import { parseDate } from "./pay_schedule.js"
import { INK, MUTED, RULE, MARGIN, PAGE_BOTTOM, tiles, heading, footers, dollars } from "./report_parts.js"
import { fullDate, isSet, sum } from "./helpers.js"

const NAME = MARGIN + 20
const NAME_WIDTH = 250
const LINE = 13

export function buildClosetList(ledger, { now = new Date() } = {}) {
  const { inStock, sold } = ledger
  const pdf = new PdfDocument({ title: "Closet for cash" })
  const right = pdf.width - MARGIN

  pdf.text("Closet for cash", MARGIN, MARGIN + 20, { size: 22, bold: true, color: INK })
  pdf.text(`Made with Payoff on ${fullDate(now)}`, MARGIN, MARGIN + 38, { size: 9, color: MUTED })
  let y = tiles(pdf, MARGIN + 52, [
    ["In stock", String(inStock.length)],
    ["Asking", dollars(sum(inStock, "asking"))],
    ["Sold", String(sold.length)],
    ["Sold for", dollars(sum(sold, "soldFor"))]
  ]) + 20

  y = table(pdf, y, "In stock", inStock, {
    columns: [["Asking", 380], ["Sold for", 470], ["Date sold", right]],
    empty: "Nothing in stock.",
    draw(item, y) {
      box(pdf, MARGIN, y - 9)
      if (isSet(item.asking)) pdf.text(dollars(item.asking), 380, y, { size: 10, color: INK, align: "right" })
      pdf.line(405, y + 2, 470, y + 2, { color: MUTED })
      pdf.line(490, y + 2, right, y + 2, { color: MUTED })
    }
  })

  table(pdf, y + 16, "Sold", sold, {
    columns: [["Asking", 380], ["Sold for", 470], ["Date sold", right]],
    empty: "Nothing sold yet.",
    draw(item, y) {
      if (isSet(item.asking)) pdf.text(dollars(item.asking), 380, y, { size: 10, color: MUTED, align: "right" })
      pdf.text(dollars(item.soldFor), 470, y, { size: 10, bold: true, color: INK, align: "right" })
      pdf.text(fullDate(parseDate(item.soldOn)), right, y, { size: 10, color: INK, align: "right" })
    }
  })

  footers(pdf, "Closet for cash · Payoff")
  return pdf.output()
}

// One row per item, with the column names again at the top of each new page.
function table(pdf, y, title, items, { columns, empty, draw }) {
  const right = pdf.width - MARGIN
  const top = (y, text) => {
    y = heading(pdf, text, y)
    pdf.text("Item", NAME, y + 6, { size: 8, color: MUTED })
    columns.forEach(([label, x]) => pdf.text(label, x, y + 6, { size: 8, color: MUTED, align: "right" }))
    pdf.line(MARGIN, y + 12, right, y + 12, { color: RULE })
    return y + 12
  }
  const newPage = () => { pdf.addPage(); return MARGIN }

  if (y + 80 > PAGE_BOTTOM) y = newPage()
  y = top(y, title)

  if (items.length === 0) {
    pdf.text(empty, NAME, y + 18, { size: 10, color: MUTED })
    return y + 26
  }

  for (const item of items) {
    const lines = pdf.wrap(item.name, NAME_WIDTH, 10)
    const height = Math.max(1, lines.length) * LINE + 11
    if (y + height > PAGE_BOTTOM) y = top(newPage(), `${title} (continued)`)
    lines.forEach((line, i) => pdf.text(line, NAME, y + 16 + i * LINE, { size: 10, color: INK }))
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
