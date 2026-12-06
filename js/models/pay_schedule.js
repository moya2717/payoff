// When money arrives. Knows every payday, and which months bring an extra
// paycheck (a third check when paid every two weeks, a fifth when weekly).
//
// We budget on the paychecks you get *every* month. The extra ones are a bonus
// that goes straight to debt, so a tight month never depends on them.

export const FREQUENCIES = {
  weekly: { name: "Every week", short: "Weekly", perMonth: 4, everyDays: 7 },
  biweekly: { name: "Every 2 weeks", short: "Every 2 wks", perMonth: 2, everyDays: 14 },
  semimonthly: { name: "Twice a month", short: "Twice a mo", perMonth: 2 },
  monthly: { name: "Once a month", short: "Monthly", perMonth: 1 }
}

const DAY = 24 * 60 * 60 * 1000

export class PaySchedule {
  constructor({ frequency = "biweekly", paycheck = 0, payday = "", firstDay = null, secondDay = null } = {}) {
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
    return this.paydaysBetween(new Date(day.getTime() + DAY), addMonths(day, 2))[0]
  }

  // Months in the window with more paychecks than usual, and how much extra.
  extraPaychecks(from = new Date(), months = 12) {
    return Array.from({ length: months }, (_, i) => addMonths(firstOfMonth(from), i)).flatMap(month => {
      const extra = this.paydaysIn(month).length - this.perMonth
      return extra > 0 && this.paycheck > 0 ? [{ on: month, count: extra, amount: round(extra * this.paycheck) }] : []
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
export function daysBetween(a, b) { return Math.round((startOfDay(b) - startOfDay(a)) / DAY) }

function round(dollars) { return Math.round(dollars * 100) / 100 }
