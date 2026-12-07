// The look shared by every PDF report: quiet ink, one accent, generous space.

export const INK = "#191919"
export const MUTED = "#6e6e73"
export const RULE = "#e3e3e8"
export const TILE = "#f4f4f7"
export const ACCENT = "#1a7f3b"
export const MARGIN = 48
export const PAGE_BOTTOM = 792 - 56

// Category colors, the same as the app's (light mode).
export const CATEGORY_COLORS = { vehicle: "#257de0", home: "#f47230", hobby: "#00b894", health: "#f2a600", other: "#ee7fac" }

// A row of figures in soft boxes: [[label, value], ...]
export function tiles(pdf, y, items, width = pdf.width - MARGIN * 2) {
  const gap = 8
  const tileWidth = (width - gap * (items.length - 1)) / items.length
  items.forEach(([label, value], i) => {
    const x = MARGIN + i * (tileWidth + gap)
    pdf.rect(x, y, tileWidth, 50, TILE)
    pdf.text(label, x + 10, y + 18, { size: 8, color: MUTED })
    pdf.text(value, x + 10, y + 38, { size: value.length > 10 ? 12 : 15, bold: true, color: INK })
  })
  return y + 50
}

export function heading(pdf, text, y) {
  pdf.text(text, MARGIN, y + 12, { size: 13, bold: true, color: INK })
  return y + 24
}

// A thin rule and page numbers on every page.
export function footers(pdf, label) {
  const width = pdf.width - MARGIN * 2
  pdf.pages.forEach((ops, i) => {
    pdf.ops = ops
    pdf.line(MARGIN, 792 - 40, MARGIN + width, 792 - 40, { color: RULE })
    pdf.text(label, MARGIN, 792 - 28, { size: 8, color: MUTED })
    pdf.text(`Page ${i + 1} of ${pdf.pages.length}`, MARGIN + width, 792 - 28, { size: 8, color: MUTED, align: "right" })
  })
}

export function dollars(amount, whole = false) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: whole ? 0 : 2 }).format(Number(amount) || 0)
}

export function monthYear(date) { return date ? date.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "" }
export function fullDate(date) { return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) }
