// What it costs to keep things running: the car, the house, the boat.
// Every repair or service gets logged against the thing it was for, and the
// totals answer "how much does this really cost me?"
//
// The monthly average is the last 12 months divided by 12. Setting that aside
// each month means the next repair is already paid for instead of landing on
// a credit card.

import { parseDate } from "./pay_schedule.js"

export function upkeepSummary(entries, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startOfYear = new Date(today.getFullYear(), 0, 1)
  const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1)
  const dated = entries.map(entry => ({ on: parseDate(entry.date), amount: Number(entry.amount) || 0 }))

  const total = list => round(list.reduce((sum, entry) => sum + entry.amount, 0))
  const lastTwelveMonths = total(dated.filter(entry => entry.on && entry.on >= yearAgo && entry.on <= today))

  return {
    count: entries.length,
    allTime: total(dated),
    thisYear: total(dated.filter(entry => entry.on && entry.on >= startOfYear && entry.on <= today)),
    lastTwelveMonths,
    monthlyAverage: round(lastTwelveMonths / 12)
  }
}

// Newest first; undated entries last.
export function byNewest(a, b) {
  return String(b.date ?? "").localeCompare(String(a.date ?? ""))
}

function round(dollars) { return Math.round(dollars * 100) / 100 }
