// Builds an .ics calendar file: the next 12 months of paydays, bills, and card
// payments, with reminders before anything is due. Card payments use the plan's
// actual amount for that month, so the reminder says exactly what to send.
//
// Each event gets a stable UID, so re-importing updates events instead of
// duplicating them (in calendars that honor UIDs).

import { dayInMonth, addMonths, addDays, startOfDay, isoDate } from "./pay_schedule.js"
import { money, shortDate } from "./helpers.js"

export function buildCalendar(ledger, { from = new Date(), months = 12 } = {}) {
  const today = startOfDay(from)
  const plan = ledger.plan(ledger.strategy, { from })
  const events = []

  for (let i = 0; i < months; i++) {
    const month = addMonths(today, i)

    for (const bill of ledger.all("bills")) {
      if (!bill.dueDay) continue
      events.push({
        uid: `bill-${bill.id}-${stamp(dayInMonth(month, bill.dueDay))}`,
        on: dayInMonth(month, bill.dueDay),
        summary: `${bill.name} due: ${money(bill.amount)}`,
        remindDaysBefore: 2
      })
    }

    for (const { card, amount } of plan.months[i]?.payments ?? []) {
      if (!card.dueDay || amount <= 0) continue
      const inLine = plan.months[i].extras.findIndex(extra => extra.card.id === card.id)
      events.push({
        uid: `card-${card.id}-${stamp(dayInMonth(month, card.dueDay))}`,
        on: dayInMonth(month, card.dueDay),
        summary: `Pay ${card.name}: ${money(amount)}`,
        description: inLine === 0 ? "Focus card: this includes your extra payment." : inLine > 0 ? "This includes the extra money left after your focus card." : "Minimum payment. Never skip it: late fees and penalty APRs undo your progress.",
        remindDaysBefore: 3
      })
    }

    for (const check of ledger.checksIn(month, from)) {
      const lines = [
        ...check.items.filter(({ amount }) => amount > 0).map(item => `• ${item.kind === "card" ? `${item.record.name} minimum` : item.record.name}: ${money(item.amount)}${item.due ? ` (due ${shortDate(item.due)})` : ""}`),
        ...(check.saving > 0 ? [`• Savings: ${money(check.saving)}`] : []),
        ...check.setAsides.map(({ name, amount }) => `• ${name}: ${money(amount)}`),
        `• Everyday spending: ${money(check.spending)}`,
        ...(check.leftover < 0 ? [`Short by ${money(-check.leftover)}: covered by what you held back from the last check.`] : []),
        ...(check.hold > 0 ? [`Keep ${money(check.hold)} in checking for a short check coming up.`] : []),
        ...check.extras.map(({ card, amount }) => `Send to ${card.name}: ${money(amount)}`),
        ...(check.spare > 0 ? [`Left over: ${money(check.spare)}`] : [])
      ]
      events.push({
        uid: `payday-${stamp(check.payday)}`,
        on: check.payday,
        summary: ledger.payroll.schedules.length > 1
          ? `Payday (${check.sources.map(source => source.name).join(" + ")}): ${money(check.amount)}`
          : `Payday: ${money(check.amount)}`,
        description: `This check covers what's due through ${shortDate(addDays(check.until, -1))}:\n${lines.join("\n")}`
      })
    }
  }

  const upcoming = events.filter(event => event.on >= today).sort((a, b) => a.on - b.on)
  return toICS(upcoming, from)
}

function toICS(events, now) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Payoff//Debt Payoff Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Payoff",
    ...events.flatMap(event => [
      "BEGIN:VEVENT",
      `UID:${event.uid}@payoff`,
      `DTSTAMP:${now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")}`,
      `DTSTART;VALUE=DATE:${stamp(event.on)}`,
      `DTEND;VALUE=DATE:${stamp(addDays(event.on, 1))}`,
      `SUMMARY:${escape(event.summary)}`,
      ...(event.description ? [`DESCRIPTION:${escape(event.description)}`] : []),
      "TRANSP:TRANSPARENT",
      ...(event.remindDaysBefore ? [
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escape(event.summary)}`,
        // All-day events start at midnight; back up to 9am N days before.
        `TRIGGER:-P${event.remindDaysBefore - 1}DT15H`,
        "END:VALARM"
      ] : []),
      "END:VEVENT"
    ]),
    "END:VCALENDAR"
  ]

  return lines.map(fold).join("\r\n") + "\r\n"
}

// The spec wants lines under 75 bytes; longer ones continue with a space.
function fold(line) {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line

  const parts = []
  let current = ""
  for (const char of line) {
    if (new TextEncoder().encode(current + char).length > (parts.length ? 74 : 75)) {
      parts.push(current)
      current = ""
    }
    current += char
  }
  parts.push(current)
  return parts.join("\r\n ")
}

function escape(text) { return String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n") }
function stamp(date) { return isoDate(date).replaceAll("-", "") }
