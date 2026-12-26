// SpendingPace answers one question: "How fast does everyday money really leave
// this account?"
//
// It learns from the balances you type in. Between two of them, whatever left
// without an explanation (see check_in.js) is a stretch of everyday spending. Your
// budget is the first guess, and it fades as the stretches add up. Only the last 60
// days count, because habits change. And a week far above the usual counts as twice
// the usual, so one big day doesn't run the forecast.

import { addDays, daysBetween, isoDate, parseDate } from "./pay_schedule.js"
import { round } from "./helpers.js"

const RECENT = 60
const TRUST = 14 // the budget counts as much as this many days of real spending
const ODD = 2
const SWING = 1.3 // how much a day jumps around, next to the average day, until we've seen yours
const USUALLY = 1.5 // standard deviations either side, which held about 8 times in 10 when we tried it

export class SpendingPace {
  constructor(stretches, { budget = 0, now = new Date() } = {}) {
    const oldest = isoDate(addDays(now, -RECENT))
    this.budget = budget
    this.stretches = stretches.filter(({ on }) => on > oldest)
    this.weeks = evenedOut(this.stretches.reduce(intoWeeks, []), budget)
    this.days = total(this.weeks, "days")
    this.trust = budget > 0 ? TRUST : 0
  }

  // What leaves on an average day.
  get perDay() {
    const days = this.trust + this.days
    return days ? Math.max(0, (this.budget * this.trust + total(this.weeks, "spent")) / days) : 0
  }

  // What will have left after so many days, and how far off that could usually be.
  after(days) { return round(this.perDay * days) }
  give(days) { return round(USUALLY * this.#swing * Math.sqrt(days + days ** 2 / (TRUST + this.days))) }

  // How far one day strays from the average, judged by how far your weeks do.
  get #swing() {
    const strays = this.weeks.reduce((sum, { spent, days }) => sum + (spent - this.perDay * days) ** 2 / days, 0)
    const guess = SWING * this.perDay
    return Math.sqrt((guess ** 2 * GUESSED_WEEKS + strays) / (GUESSED_WEEKS + this.weeks.length))
  }

  get latest() { return this.stretches.at(-1) ?? null }
}

const GUESSED_WEEKS = 3

// Short stretches say little on their own (a grocery run, then three quiet days),
// so they're joined until each covers a week or more.
function intoWeeks(weeks, { from, on, spent }) {
  const days = daysBetween(parseDate(from), parseDate(on))
  const last = weeks.at(-1)
  if (last?.days < 7) Object.assign(last, { days: last.days + days, spent: last.spent + spent })
  else weeks.push({ days, spent })
  return weeks
}

function evenedOut(weeks, budget) {
  const most = ODD * Math.max(budget, median(weeks.map(({ spent, days }) => spent / days)))
  return weeks.map(({ days, spent }) => ({ days, spent: Math.min(Math.max(0, spent), most * days) }))
}

function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  if (!sorted.length) return 0
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function total(records, field) { return records.reduce((sum, record) => sum + record[field], 0) }
