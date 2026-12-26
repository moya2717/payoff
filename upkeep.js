// What it costs to keep things running, and what you put into the things you
// care about: the car, the house, a hobby, your health. Every expense gets
// logged against the thing it was for, and the totals answer "how much does
// this really cost me?"
//
// The monthly average is the last 12 months divided by 12. Setting that aside
// each month means the next repair is already paid for instead of landing on
// a credit card.

import { parseDate, firstOfMonth, addMonths, addDays, dayInMonth, isoDate, startOfDay } from "./pay_schedule.js"
import { round } from "./helpers.js"

// Each category keeps its color everywhere, even when others are filtered out.
export const CATEGORIES = {
  vehicle: { name: "Vehicles", one: "Vehicle", emoji: "🚗" },
  home: { name: "Home", one: "Home", emoji: "🏠" },
  hobby: { name: "Hobbies", one: "Hobby", emoji: "🎨" },
  health: { name: "Health", one: "Health", emoji: "💪" },
  other: { name: "Other", one: "Other", emoji: "📦" }
}

export const ENTRY_TYPES = {
  routine: "🔧 Maintenance",
  repair: "🛠️ Repair",
  upgrade: "⬆️ Upgrade",
  gear: "🛒 Gear",
  membership: "🎟️ Membership",
  session: "🗓️ Session or visit",
  race: "🏁 Race or competition",
  injury: "🩹 Injury",
  travel: "✈️ Travel"
}

// Memberships and subscriptions repeat. Enter when one started, and every
// payment from then until today (or until it ended) is counted.
export const REPEATS = {
  once: "One time",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly"
}

const PER_MONTH = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 }
const MOST_PAYMENTS = 1000

export function repeats(entry) { return Boolean(PER_MONTH[entry.repeats]) }

// Each payment an entry stands for, up to today. A one-time entry is itself.
export function occurrences(entry, now = new Date()) {
  if (!repeats(entry)) return [entry]
  const start = parseDate(entry.date)
  if (!start) return []

  const today = startOfDay(now)
  const ended = parseDate(entry.endedOn)
  const last = ended && ended < today ? ended : today
  const dates = []
  for (let i = 0; i < MOST_PAYMENTS; i++) {
    const date = paymentDate(entry.repeats, start, i)
    if (date > last) break
    dates.push(date)
  }
  return dates.map((date, i) => ({ ...entry, date: isoDate(date), recurring: true, occurrenceOf: entry.id, payment: i + 1 }))
}

export function expand(entries, now = new Date()) { return entries.flatMap(entry => occurrences(entry, now)) }

// "$45 monthly since Jan 2024: 36 payments, $1,620 so far."
export function recurringSummary(entry, now = new Date()) {
  const paid = occurrences(entry, now)
  const ended = parseDate(entry.endedOn)
  return {
    count: paid.length,
    total: round(paid.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)),
    perMonth: round((Number(entry.amount) || 0) * (PER_MONTH[entry.repeats] ?? 0)),
    since: parseDate(entry.date),
    ended: ended && ended <= startOfDay(now) ? ended : null
  }
}

function paymentDate(frequency, start, i) {
  if (frequency === "weekly") return addDays(start, 7 * i)
  if (frequency === "monthly") return dayInMonth(addMonths(start, i), start.getDate())
  return dayInMonth(new Date(start.getFullYear() + i, start.getMonth(), 1), start.getDate())
}

// Older things had no category. Guess from the name; you can always change it.
export function guessCategory(name = "") {
  if (/car|truck|van|suv|jeep|bike|motorcycle|boat|honda|toyota|ford|chevy|tesla|nissan|vehicle/i.test(name)) return "vehicle"
  if (/house|home|condo|apartment|yard|roof|pool|hvac|kitchen/i.test(name)) return "home"
  if (/gym|health|doctor|dental|therapy|fitness|yoga|run|medical|vision/i.test(name)) return "health"
  return "other"
}

// Spending per month for the last `months` months, oldest first, split by
// category. categoryOf(entry) says which category an entry belongs to.
export function monthlySeries(entries, categoryOf, now = new Date(), months = 12) {
  const start = addMonths(firstOfMonth(now), -(months - 1))
  const series = Array.from({ length: months }, (_, i) => ({ month: addMonths(start, i), total: 0, count: 0, byCategory: {} }))

  for (const entry of entries) {
    const on = parseDate(entry.date)
    if (!on || on < start) continue
    const index = (on.getFullYear() - start.getFullYear()) * 12 + on.getMonth() - start.getMonth()
    const month = series[index]
    if (!month) continue
    const amount = Number(entry.amount) || 0
    const category = categoryOf(entry)
    month.total = round(month.total + amount)
    if (!entry.recurring) month.count++ // a membership payment isn't a visit
    month.byCategory[category] = round((month.byCategory[category] ?? 0) + amount)
  }
  return series
}

// Totals by some key, biggest first: [{ key, total, count }].
export function totalsBy(entries, keyOf) {
  const totals = new Map()
  for (const entry of entries) {
    const key = keyOf(entry)
    const current = totals.get(key) ?? { key, total: 0, count: 0 }
    current.total = round(current.total + (Number(entry.amount) || 0))
    current.count++
    totals.set(key, current)
  }
  return [...totals.values()].sort((a, b) => b.total - a.total)
}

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

