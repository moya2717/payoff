// The budget report: your whole financial picture on two pages.
// Page one is the story (key numbers, where each dollar goes, insights, your
// cards, and debt over time). Page two is the detail (the monthly budget,
// recent months, and maintenance).

import { PdfDocument } from "./pdf_document.js"
import { FREQUENCIES, addMonths, firstOfMonth, parseDate } from "./pay_schedule.js"
import { CATEGORIES } from "./upkeep.js"
import { minimumCentsFor } from "./payoff_plan.js"
import { budgetInsights } from "./insights.js"
import { monthKey, nextMonth } from "./wins.js"
import { INK, MUTED, RULE, TILE, ACCENT, MARGIN, CATEGORY_COLORS, tiles, heading, footers, dollars, monthYear, fullDate } from "./report_parts.js"

const TONES = { warn: "#c27c00", good: ACCENT, info: "#8e8e93" }
// Four parts of a paycheck, in the validated color order.
const SHARE_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600"]

export function buildBudgetReport(ledger, { now = new Date() } = {}) {
  const pdf = new PdfDocument({ title: `Budget report, ${monthLong(now)}` })
  const width = pdf.width - MARGIN * 2
  const plan = ledger.debtTotal > 0 ? ledger.plan(ledger.strategy, { from: now }) : null
  let y = MARGIN

  // Title
  pdf.text("PAYOFF · BUDGET REPORT", MARGIN, y + 8, { size: 8, bold: true, color: ACCENT })
  pdf.text(monthLong(now), MARGIN, y + 36, { size: 26, bold: true, color: INK })
  pdf.text(`Prepared ${fullDate(now)}`, MARGIN + width, y + 36, { size: 9, color: MUTED, align: "right" })
  y += 54

  // Key numbers
  y = tiles(pdf, y, [
    ["Take-home pay / month", dollars(ledger.income, true)],
    ["Card debt", dollars(ledger.debtTotal, true)],
    ["Debt-free by", plan ? (plan.paysOff ? monthYear(plan.debtFreeOn) : "Not on track") : "Done!"],
    ["Interest still to pay", plan?.paysOff ? dollars(plan.totalInterest, true) : "—"]
  ]) + 26

  // Where each dollar goes
  const shares = [
    ["Savings", ledger.savingsTotal],
    ["Bills", ledger.billsTotal],
    ["Everyday spending", ledger.spendingTotal],
    ["Credit cards", Math.max(0, ledger.leftover)]
  ]
  const whole = shares.reduce((sum, [, amount]) => sum + amount, 0)
  if (whole > 0) {
    y = heading(pdf, "Where each dollar goes", y)
    let x = MARGIN
    shares.forEach(([, amount], i) => {
      const segment = amount / whole * width
      if (segment > 0) pdf.rect(x, y, Math.max(0, segment - 2), 14, SHARE_COLORS[i])
      x += segment
    })
    y += 28
    const column = width / shares.length
    shares.forEach(([label, amount], i) => {
      const left = MARGIN + i * column
      pdf.rect(left, y - 7, 7, 7, SHARE_COLORS[i])
      pdf.text(label, left + 11, y, { size: 8, color: MUTED })
      pdf.text(`${Math.round(amount / whole * 100)}%  ${dollars(amount, true)}`, left + 11, y + 13, { size: 10, bold: true, color: INK })
    })
    if (ledger.leftover < 0) {
      pdf.text(`You're spending ${dollars(-ledger.leftover)} more than you earn each month.`, MARGIN, y + 30, { size: 9, color: TONES.warn })
      y += 14
    }
    y += 32
  }

  // Insights
  const insights = budgetInsights(ledger, { now })
  if (insights.length) {
    y = heading(pdf, "What stands out", y)
    for (const { tone, text } of insights) {
      const lines = pdf.wrap(text, width - 16, 10)
      pdf.circle(MARGIN + 3, y + 4, 3, TONES[tone])
      lines.forEach((line, i) => pdf.text(line, MARGIN + 14, y + 8 + i * 13, { size: 10, color: INK }))
      y += lines.length * 13 + 6
    }
    y += 12
  }

  // Your cards, in the order they'll be paid off
  const cards = [...ledger.all("cards")].filter(card => Number(card.balance) > 0)
    .sort((a, b) => (plan?.payoffMonthFor(a.id) ?? Infinity) - (plan?.payoffMonthFor(b.id) ?? Infinity))
  if (cards.length) {
    y = ensure(pdf, y, 40 + cards.length * 18)
    y = heading(pdf, "Your cards, in payoff order", y)
    const columns = [["Card", MARGIN, "left"], ["Balance", MARGIN + 250, "right"], ["APR", MARGIN + 300, "right"], ["Minimum", MARGIN + 365, "right"], ["Credit used", MARGIN + 440, "right"], ["Paid off", MARGIN + width, "right"]]
    columns.forEach(([label, x, align]) => pdf.text(label, x, y + 6, { size: 8, color: MUTED, align }))
    y += 12
    pdf.line(MARGIN, y, MARGIN + width, y, { color: RULE })
    for (const card of cards) {
      y += 17
      const limit = Number(card.creditLimit) || 0
      const isFocus = plan && (plan.focusIn(0) ?? plan.topPriority)?.id === card.id
      const values = [
        isFocus ? `${card.name}  (focus)` : card.name,
        dollars(card.balance),
        `${Number(card.apr) || 0}%`,
        dollars(minimumCentsFor(card) / 100),
        limit ? `${Math.round(card.balance / limit * 100)}%` : "—",
        plan?.payoffDateFor(card.id) ? monthYear(plan.payoffDateFor(card.id)) : "—"
      ]
      columns.forEach(([, x, align], i) => pdf.text(values[i], x, y, { size: 10, bold: i === 0 && isFocus, color: INK, align }))
    }
    y += 8
    pdf.line(MARGIN, y, MARGIN + width, y, { color: RULE })
    pdf.text("Total", MARGIN, y + 14, { size: 10, bold: true, color: INK })
    pdf.text(dollars(ledger.debtTotal), MARGIN + 250, y + 14, { size: 10, bold: true, color: INK, align: "right" })
    y += 32
  }

  // Debt over time: what it was, and where the plan takes it.
  if (plan?.paysOff) {
    const past = Object.entries(ledger.data.history ?? {})
      .filter(([month]) => month < monthKey(now))
      .sort(([a], [b]) => a.localeCompare(b)).slice(-6)
      .map(([month, { debt }]) => ({ label: month, value: debt, actual: true }))
    const projected = [{ value: ledger.debtTotal, label: monthKey(now) }, ...plan.months.map((month, i) => ({ value: month.remainingCents / 100, label: monthKey(addMonths(firstOfMonth(now), i + 1)) }))]
    const step = Math.ceil(projected.length / 24)
    const bars = [...past, ...projected.filter((_, i) => i % step === 0 || i === projected.length - 1)]

    y = ensure(pdf, y, 140)
    y = heading(pdf, past.length ? "Debt over time: actual, then the plan" : "Debt over time, on the plan", y)
    const chartHeight = 72
    const max = Math.max(...bars.map(bar => bar.value), 1)
    const slot = width / bars.length
    const barWidth = Math.min(22, slot - 4)
    const base = y + chartHeight + 10
    pdf.line(MARGIN, base, MARGIN + width, base, { color: RULE })
    bars.forEach((bar, i) => {
      const x = MARGIN + i * slot + (slot - barWidth) / 2
      const height = bar.value / max * chartHeight
      if (height > 0) pdf.rect(x, base - height, barWidth, height, bar.actual ? "#9a9aa0" : ACCENT)
      const labeled = i === 0 || i === bars.length - 1 || (!bar.actual && bars[i - 1]?.actual)
      if (labeled && bar.value > 0) pdf.text(dollars(bar.value, true), x + barWidth / 2, base - height - 4, { size: 7, color: INK, align: "center" })
      if (bar.value <= 0) pdf.text("Debt-free", x + barWidth / 2, base - 4, { size: 7, bold: true, color: ACCENT, align: "center" })
      if (i % Math.ceil(bars.length / 12) === 0 || i === bars.length - 1) {
        pdf.text(shortMonth(bar.label), x + barWidth / 2, base + 11, { size: 7, color: MUTED, align: "center" })
      }
    })
    y = base + 22
    if (past.length) {
      pdf.rect(MARGIN, y, 7, 7, "#9a9aa0")
      pdf.text("Actual (start of month)", MARGIN + 11, y + 7, { size: 8, color: MUTED })
      pdf.rect(MARGIN + 120, y, 7, 7, ACCENT)
      pdf.text("Projected", MARGIN + 131, y + 7, { size: 8, color: MUTED })
      y += 16
    }
    y += 10
  }

  // Page two: the detail
  pdf.addPage()
  y = MARGIN
  y = heading(pdf, "Monthly budget", y)
  const half = (width - 32) / 2
  const right = MARGIN + half + 32
  const incomes = ledger.payroll.schedules.map(schedule => [schedule.name, FREQUENCIES[schedule.frequency].name.toLowerCase(), schedule.monthlyIncome])
  const bills = [...ledger.all("bills")].sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99)).map(bill => [bill.name, bill.dueDay ? `due ${ordinal(bill.dueDay)}` : "", Number(bill.amount) || 0])
  const goals = ledger.all("savings").map(goal => [goal.name, "", Number(goal.amount) || 0])
  const spending = [...ledger.all("spending")].sort((a, b) => b.amount - a.amount).map(item => [item.name, "", Number(item.amount) || 0])

  const leftEnd = list(pdf, list(pdf, y, MARGIN, half, "Income", incomes, ledger.income) + 14, MARGIN, half, "Savings", goals, ledger.savingsTotal)
  const rightEnd = list(pdf, list(pdf, y, right, half, "Bills", bills, ledger.billsTotal) + 14, right, half, "Everyday spending", spending, ledger.spendingTotal)
  y = Math.max(leftEnd, rightEnd) + 18

  pdf.rect(MARGIN, y, width, 30, TILE)
  pdf.text("Left for credit cards each month", MARGIN + 12, y + 19, { size: 10, bold: true, color: INK })
  pdf.text(dollars(ledger.leftover), MARGIN + width - 12, y + 19, { size: 12, bold: true, color: ledger.leftover < 0 ? TONES.warn : ACCENT, align: "right" })
  y += 54

  // Recent months
  const months = []
  for (let month = nextMonth(monthKey(now), -5); month <= monthKey(now); month = nextMonth(month)) months.push(month)
  const upkeep = ledger.expensesByMonth({}, now, 6)
  const rows = months.map((month, i) => {
    const recap = ledger.recap(month)
    return { month, paid: recap.paid, debt: ledger.data.history?.[month]?.debt, upkeep: upkeep[i]?.total ?? 0 }
  }).filter(row => row.paid > 0 || row.debt !== undefined || row.upkeep > 0)

  if (rows.length) {
    y = ensure(pdf, y, 40 + rows.length * 17)
    y = heading(pdf, "Recent months", y)
    const columns = [["Month", MARGIN, "left"], ["Debt at the start", MARGIN + 250, "right"], ["Paid to cards", MARGIN + 380, "right"], ["Maintenance & more", MARGIN + width, "right"]]
    columns.forEach(([label, x, align]) => pdf.text(label, x, y + 6, { size: 8, color: MUTED, align }))
    y += 12
    pdf.line(MARGIN, y, MARGIN + width, y, { color: RULE })
    for (const row of rows) {
      y += 17
      const values = [monthLong(parseDate(`${row.month}-01`)), row.debt === undefined ? "—" : dollars(row.debt, true), dollars(row.paid, true), dollars(row.upkeep, true)]
      columns.forEach(([, x, align], i) => pdf.text(values[i], x, y, { size: 10, color: INK, align }))
    }
    y += 30
  }

  // Maintenance and activities
  const byCategory = ledger.expensesByCategory({})
  const yearAgo = ledger.expenseSummary({}, now)
  if (byCategory.length) {
    y = ensure(pdf, y, 50 + byCategory.length * 17)
    y = heading(pdf, "Maintenance & more", y)
    pdf.text(`${dollars(yearAgo.lastTwelveMonths, true)} in the last 12 months, about ${dollars(yearAgo.monthlyAverage, true)} a month.`, MARGIN, y + 4, { size: 10, color: INK })
    y += 18
    const max = byCategory[0].total
    for (const row of byCategory) {
      y += 17
      pdf.text(CATEGORIES[row.key].name, MARGIN, y, { size: 10, color: INK })
      pdf.rect(MARGIN + 110, y - 8, Math.max(2, row.total / max * (width - 230)), 9, CATEGORY_COLORS[row.key])
      pdf.text(`${dollars(row.total, true)} all time`, MARGIN + width, y, { size: 10, color: INK, align: "right" })
    }
  }

  footers(pdf, `Budget report · ${monthLong(now)} · Payoff`)
  return pdf.output()
}

// A titled list of [label, detail, amount] with a total. Returns the y below it.
function list(pdf, y, x, width, title, rows, total) {
  pdf.text(title, x, y + 8, { size: 9, bold: true, color: MUTED })
  pdf.text(dollars(total), x + width, y + 8, { size: 9, bold: true, color: MUTED, align: "right" })
  y += 14
  pdf.line(x, y, x + width, y, { color: RULE })
  if (rows.length === 0) {
    pdf.text("None yet", x, y + 15, { size: 10, color: MUTED })
    return y + 22
  }
  for (const [label, detail, amount] of rows) {
    y += 15
    const name = fit(pdf, label, width - 120, 10)
    pdf.text(name, x, y, { size: 10, color: INK })
    if (detail) pdf.text(detail, x + 6 + pdf.textWidth(name, 10), y, { size: 8, color: MUTED })
    pdf.text(dollars(amount), x + width, y, { size: 10, color: INK, align: "right" })
  }
  return y + 8
}

function ensure(pdf, y, space) {
  if (y + space <= 792 - 56) return y
  pdf.addPage()
  return MARGIN
}

function fit(pdf, text, width, size) {
  let fitted = String(text ?? "")
  while (fitted.length > 1 && pdf.textWidth(fitted, size) > width) fitted = fitted.slice(0, -1)
  return fitted === String(text ?? "") ? fitted : `${fitted.trimEnd()}…`
}

function monthLong(date) { return date.toLocaleDateString("en-US", { month: "long", year: "numeric" }) }
function shortMonth(key) {
  const [year, month] = key.split("-").map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "short" })
}
function ordinal(day) {
  const n = Number(day)
  return `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`
}
