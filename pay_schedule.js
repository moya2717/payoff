// When money arrives. A PaySchedule is one person's paycheck; a Payroll is the
// whole household's, merged into one timeline. Both know every payday, and
// which months bring an extra paycheck (a third check when paid every two
// weeks, a fifth when weekly).
//
// We budget on the paychecks that come *every* month. The extra ones are a
// bonus that goes straight to debt, so a tight month never depends on them.

import { round, sum } from "./helpers.js"

export const FREQUENCIES = {
  weekly: { name: "Every week", short: "Weekly", perMonth: 4, everyDays: 7 },
  biweekly: { name: "Every 2 weeks", short: "Every 2 wks", perMonth: 2, everyDays: 14 },
  semimonthly: { name: "Twice a month", short: "Twice a mo", perMonth: 2 },
  monthly: { name: "Once a month", short: "Monthly", perMonth: 1 }
}

const DAY = 24 * 60 * 60 * 1000

export class PaySchedule {
  constructor({ name = "Paycheck", frequency = "biweekly", paycheck = 0, payday = "", firstDay = null, secondDay = null } = {}) {
    this.name = name
    this.frequency = FREQUENCIES[frequency] ? frequency : "biweekly"
    this.paycheck = Number(paycheck) || 0
    this.payday = parseDate(payday)
    this.days = [firstDay, secondDay].map(Number).filter(day => day >= 1 && day <= 31)
    if (this.frequency === "monthly") this.days = this.days.slice(0, 1)
  }

  get rule() { return FREQUENCIES[this.frequency] }
  get byInterval() { return Boolean(this.rule.everyDays) }
  get perMonth() { return this.rule.perMonth }
  get monthlyIncome() { return round(this.paycheck * this.perMonth) }

  // Have we been told enough to place paydays on a calendar?
  get isDated() {
    if (this.byInterval) return Boolean(this.payday)
    return this.days.length === (this.frequency === "monthly" ? 1 : 2)
  }

  // Every payday from start (inclusive) to finish (exclusive).
  paydaysBetween(start, finish) {
    if (!this.isDated) return []
    return this.byInterval ? this.#intervalDays(start, finish) : this.#monthDays(start, finish)
  }

  paydaysIn(month) {
    const start = firstOfMonth(month)
    return this.paydaysBetween(start, addMonths(start, 1))
  }

  nextPaydayAfter(date) {
    const day = startOfDay(date)
    return this.paydaysBetween(addDays(day, 1), addMonths(day, 2))[0]
  }

  // Months in the window with more paychecks than usual, and how much extra.
  extraPaychecks(from = new Date(), months = 12) {
    return Array.from({ length: months }, (_, i) => addMonths(firstOfMonth(from), i)).flatMap(month => {
      const extra = this.paydaysIn(month).length - this.perMonth
      return extra > 0 && this.paycheck > 0 ? [{ on: month, name: this.name, count: extra, perMonth: this.perMonth, amount: round(extra * this.paycheck) }] : []
    })
  }

  #intervalDays(start, finish) {
    const step = this.rule.everyDays
    const anchor = startOfDay(this.payday)
    const offset = Math.ceil(daysBetween(anchor, startOfDay(start)) / step) * step
    const days = []
    for (let date = addDays(anchor, offset); date < finish; date = addDays(date, step)) days.push(date)
    return days
  }

  #monthDays(start, finish) {
    const days = []
    for (let month = firstOfMonth(start); month < finish; month = addMonths(month, 1)) {
      for (const day of this.days) {
        const date = dayInMonth(month, day)
        if (date >= startOfDay(start) && date < finish) days.push(date)
      }
    }
    return days.sort((a, b) => a - b)
  }
}

// Everyone's paychecks together. Paydays that land on the same date combine.
export class Payroll {
  constructor(schedules = []) {
    this.schedules = schedules.filter(schedule => schedule.paycheck > 0)
  }

  get isEmpty() { return this.schedules.length === 0 }
  get monthlyIncome() { return sum(this.schedules, "monthlyIncome") }

  // We can only lay out paychecks once we know when *everyone* gets paid.
  get isDated() { return !this.isEmpty && this.schedules.every(schedule => schedule.isDated) }

  paydaysIn(month) {
    const byDate = new Map()
    for (const schedule of this.schedules) {
      for (const on of schedule.paydaysIn(month)) {
        const payday = byDate.get(on.getTime()) ?? { on, amount: 0, sources: [] }
        payday.amount = round(payday.amount + schedule.paycheck)
        payday.sources.push({ name: schedule.name, amount: schedule.paycheck })
        byDate.set(on.getTime(), payday)
      }
    }
    return [...byDate.values()].sort((a, b) => a.on - b.on)
  }

  nextPaydayAfter(date) {
    const next = this.schedules.map(schedule => schedule.nextPaydayAfter(date)).filter(Boolean)
    return next.length ? new Date(Math.min(...next)) : undefined
  }

  extraPaychecks(from = new Date(), months = 12) {
    return this.schedules.flatMap(schedule => schedule.extraPaychecks(from, months)).sort((a, b) => a.on - b.on)
  }
}

// Day 31 in a 30-day month means the last day of that month.
export function dayInMonth(month, day) {
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  return new Date(month.getFullYear(), month.getMonth(), Math.min(Number(day), last))
}

export function parseDate(value) {
  if (value instanceof Date) return value
  if (!value) return null
  const date = new Date(`${value}T00:00:00`)
  return isNaN(date) ? null : date
}

export function firstOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1) }
export function addMonths(date, months) { return new Date(date.getFullYear(), date.getMonth() + months, 1) }
export function addDays(date, days) { return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days) }
export function startOfDay(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()) }
// A date as "2027-01-15", in local time.
export function isoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

export function monthsBetween(a, b) { return (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() }
export function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / DAY) }

