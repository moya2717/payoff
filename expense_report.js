// The PDF timeline of expenses and repairs: a summary, spending by month,
// where the money went, then every entry in date order. Handy for selling a
// car, an insurance claim, a landlord, or just seeing it all in one place.

import { PdfDocument } from "./pdf_document.js"
import { CATEGORIES, ENTRY_TYPES, upkeepSummary, monthlySeries, totalsBy, repeats, recurringSummary } from "./upkeep.js"
import { parseDate } from "./pay_schedule.js"
import { INK, MUTED, RULE, TILE, MARGIN, PAGE_BOTTOM, CATEGORY_COLORS as COLORS, tiles as drawTiles, footers, dollars, monthYear, fullDate } from "./report_parts.js"

export function buildExpenseReport(ledger, { category = null, assetId = null, now = new Date() } = {}) {
  const asset = assetId && ledger.find("assets", assetId)
  const filter = { category, assetId }
  const records = ledger.expenses(filter)
  // Every payment, with memberships counted out to today.
  const entries = ledger.expensePayments(filter, now)
  const subject = asset ? asset.name : category ? CATEGORIES[category].name : "All expenses"
  const pdf = new PdfDocument({ title: `${subject}: expense timeline` })
  const width = pdf.width - MARGIN * 2
  let y = MARGIN

  const ensure = space => {
    if (y + space <= PAGE_BOTTOM) return
    pdf.addPage()
    y = MARGIN
    pdf.text(`${subject}: expense timeline (continued)`, MARGIN, y + 10, { size: 10, bold: true, color: MUTED })
    y += 28
  }

  // Title
  const dated = entries.map(entry => parseDate(entry.date)).filter(Boolean).sort((a, b) => a - b)
  const span = dated.length ? `${monthYear(dated[0])} to ${monthYear(dated.at(-1))}` : "no dates yet"
  pdf.text(subject, MARGIN, y + 20, { size: 22, bold: true, color: INK })
  y += 38
  pdf.text(`Expense and repair timeline · ${entries.length} ${entries.length === 1 ? "payment" : "payments"}, ${span} · Made with Payoff on ${fullDate(now)}`, MARGIN, y, { size: 9, color: MUTED })
  y += 20

  // Summary tiles
  const summary = upkeepSummary(entries, now)
  const tiles = [["All time", summary.allTime], [`${now.getFullYear()} so far`, summary.thisYear], ["Last 12 months", summary.lastTwelveMonths], ["Per month (avg.)", summary.monthlyAverage]]
  y = drawTiles(pdf, y, tiles.map(([label, amount]) => [label, dollars(amount)])) + 18

  // Spending by month, stacked by category, each column labeled with its total.
  const series = monthlySeries(entries, entry => ledger.categoryOf(entry), now, 12)
  if (series.some(month => month.total > 0)) {
    pdf.text("Spending by month, last 12 months", MARGIN, y + 10, { size: 11, bold: true, color: INK })
    y += 18
    const present = Object.keys(CATEGORIES).filter(key => series.some(month => month.byCategory[key]))
    if (present.length > 1) {
      let x = MARGIN
      for (const key of present) {
        pdf.rect(x, y + 1, 8, 8, COLORS[key])
        pdf.text(CATEGORIES[key].name, x + 12, y + 8, { size: 8, color: MUTED })
        x += 24 + pdf.textWidth(CATEGORIES[key].name, 8)
      }
      y += 16
    }
    const chartHeight = 110
    const max = Math.max(...series.map(month => month.total))
    const slot = width / 12
    const barWidth = slot - 14
    const base = y + chartHeight + 12
    pdf.line(MARGIN, base, MARGIN + width, base, { color: RULE })
    series.forEach((month, i) => {
      const x = MARGIN + i * slot + 7
      let top = base
      for (const key of present.filter(key => month.byCategory[key])) {
        const height = month.byCategory[key] / max * chartHeight
        top -= height
        pdf.rect(x, top, barWidth, Math.max(0.5, height - 1), COLORS[key])
      }
      if (month.total > 0) pdf.text(dollars(month.total, true), x + barWidth / 2, top - 4, { size: 7, color: INK, align: "center" })
      pdf.text(month.month.toLocaleDateString("en-US", { month: "short" }), x + barWidth / 2, base + 12, { size: 7, color: MUTED, align: "center" })
    })
    y = base + 30
  }

  // Where it went
  const tables = [
    !category && !asset && ["By category", totalsBy(entries, entry => ledger.categoryOf(entry)).map(row => [CATEGORIES[row.key].name, row.count, row.total, COLORS[row.key]])],
    !asset && ["By thing", totalsBy(entries, entry => entry.assetId).map(row => [ledger.find("assets", row.key)?.name ?? "Deleted", row.count, row.total, COLORS[ledger.find("assets", row.key)?.category ?? "other"]])],
    ["By type", totalsBy(entries, entry => entry.type || "").map(row => [typeName(row.key) || "Not set", row.count, row.total])],
    ["Paid from", totalsBy(entries, entry => entry.paidFrom || "").map(row => [ledger.accountName(row.key) || "Not set", row.count, row.total])]
  ].filter(table => table && table[1].length)

  const columnWidth = (width - 24) / 2
  for (let i = 0; i < tables.length; i += 2) {
    const pair = tables.slice(i, i + 2)
    const rows = Math.max(...pair.map(([, list]) => list.length))
    ensure(24 + rows * 15)
    pair.forEach(([title, list], j) => {
      const x = MARGIN + j * (columnWidth + 24)
      pdf.text(title, x, y + 10, { size: 11, bold: true, color: INK })
      list.forEach(([label, count, total, color], k) => {
        const rowY = y + 28 + k * 15
        if (color) pdf.rect(x, rowY - 7, 7, 7, color)
        pdf.text(label, x + (color ? 12 : 0), rowY, { size: 9, color: INK })
        pdf.text(`${count}×`, x + columnWidth - 70, rowY, { size: 9, color: MUTED, align: "right" })
        pdf.text(dollars(total), x + columnWidth, rowY, { size: 9, color: INK, align: "right" })
      })
    })
    y += 28 + rows * 15 + 10
  }

  // Memberships and subscriptions, each with what it's cost so far.
  const recurring = records.filter(repeats)
  if (recurring.length) {
    ensure(40 + recurring.length * 32)
    pdf.text("Recurring", MARGIN, y + 12, { size: 14, bold: true, color: INK })
    y += 26
    for (const entry of recurring) {
      ensure(32)
      const summary = recurringSummary(entry, now)
      const per = { weekly: "week", monthly: "month", yearly: "year" }[entry.repeats]
      const thing = ledger.find("assets", entry.assetId)
      const span = summary.ended ? `${shortDate(entry.date)} to ${shortDate(entry.endedOn)}` : `since ${shortDate(entry.date)}, ongoing`
      pdf.circle(MARGIN + 4, y + 4, 3.5, COLORS[thing?.category ?? "other"])
      pdf.text(entry.name, MARGIN + 14, y + 8, { size: 10, bold: true, color: INK })
      pdf.text(dollars(summary.total), MARGIN + width, y + 8, { size: 10, bold: true, color: INK, align: "right" })
      pdf.text([!asset && thing?.name, `${dollars(entry.amount)} a ${per}, ${span}`, entry.paidFrom && `from ${ledger.accountName(entry.paidFrom)}`].filter(Boolean).join(" · "), MARGIN + 14, y + 20, { size: 8, color: MUTED })
      pdf.text(`${summary.count} ${summary.count === 1 ? "payment" : "payments"}`, MARGIN + width, y + 20, { size: 8, color: MUTED, align: "right" })
      y += 32
    }
    y += 10
  }

  // The timeline, oldest first, grouped by year.
  ensure(60)
  pdf.text("Timeline", MARGIN, y + 12, { size: 14, bold: true, color: INK })
  y += 26
  const dateX = MARGIN
  const dotX = MARGIN + 74
  const textX = MARGIN + 86
  const amountX = MARGIN + width
  const textWidth = width - 86 - 150

  const chronological = records.filter(entry => !repeats(entry)).sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")))
  let year = null
  for (const entry of chronological) {
    const entryYear = String(entry.date ?? "").slice(0, 4) || "No date"
    const thing = ledger.find("assets", entry.assetId)
    const details = [!asset && thing?.name, typeName(entry.type)].filter(Boolean).join(" · ")
    const notes = pdf.wrap(entry.notes, textWidth, 8)
    const height = 14 + (details ? 11 : 0) + notes.length * 10 + 8

    if (entryYear !== year) {
      ensure(height + 26)
      year = entryYear
      const yearTotal = chronological.filter(e => (String(e.date ?? "").slice(0, 4) || "No date") === year).reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
      pdf.rect(MARGIN, y, width, 20, TILE)
      pdf.text(year, MARGIN + 8, y + 14, { size: 10, bold: true, color: INK })
      pdf.text(dollars(yearTotal), amountX - 8, y + 14, { size: 10, bold: true, color: INK, align: "right" })
      y += 28
    } else {
      ensure(height)
    }

    const color = COLORS[thing?.category ?? "other"]
    pdf.line(dotX, y - 6, dotX, y + height - 6, { color: RULE, width: 1 })
    pdf.circle(dotX, y + 4, 3.5, color)
    pdf.text(shortDate(entry.date), dateX, y + 8, { size: 9, color: MUTED })
    pdf.text(entry.name, textX, y + 8, { size: 10, bold: true, color: INK })
    pdf.text(dollars(entry.amount), amountX, y + 8, { size: 10, bold: true, color: INK, align: "right" })
    if (entry.paidFrom) pdf.text(ledger.accountName(entry.paidFrom), amountX - 80, y + 8, { size: 8, color: MUTED, align: "right" })
    let lineY = y + 8
    if (details) {
      lineY += 11
      pdf.text(details, textX, lineY, { size: 8, color: MUTED })
    }
    for (const line of notes) {
      lineY += 10
      pdf.text(line, textX, lineY, { size: 8, color: MUTED })
    }
    y += height
  }

  if (chronological.length === 0) pdf.text(recurring.length ? "Only recurring payments so far." : "Nothing logged yet.", MARGIN, y + 10, { size: 10, color: MUTED })

  footers(pdf, `${subject} · Payoff`)
  return pdf.output()
}

function typeName(key) { return ENTRY_TYPES[key]?.replace(/^\S+\s/, "") ?? "" }
function shortDate(iso) {
  const date = parseDate(iso)
  return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "No date"
}
