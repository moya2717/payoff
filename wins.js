// Small wins that make paying off debt feel like progress, because it is.
// Everything here is earned by things you already do (paying, checking off,
// checking in), so there's nothing extra to keep up with. Streaks count months,
// not days: missing a Tuesday never breaks anything.

import { isoDate, addMonths } from "./pay_schedule.js"
import { round, sum } from "./helpers.js"

const BADGES = [
  { id: "first-swing", emoji: "🥊", name: "First swing", goal: "Check off your first card payment.", earned: c => c.cardPayments > 0 },
  { id: "checked-in", emoji: "📋", name: "Checked in", goal: "Do your first monthly check-in.", earned: c => c.checkIns > 0 },
  { id: "clean-sweep", emoji: "🧹", name: "Clean sweep", goal: "Check off everything on a paycheck.", earned: c => c.cleanSweep },
  { id: "paid-500", emoji: "💪", name: "$500 knocked out", goal: "Pay down $500 of debt.", earned: c => c.paid >= 500 },
  { id: "percent-10", emoji: "🌱", name: "10% gone", goal: "Pay off 10% of your debt.", earned: c => c.percent >= 10 },
  { id: "paid-1000", emoji: "💵", name: "$1,000 knocked out", goal: "Pay down $1,000 of debt.", earned: c => c.paid >= 1000 },
  { id: "safety-net", emoji: "🛟", name: "Safety net", goal: "Have $1,000 in savings.", earned: c => c.saved >= 1000 },
  { id: "first-boss", emoji: "⚔️", name: "First boss defeated", goal: "Pay off a card.", earned: c => c.defeated > 0 },
  { id: "streak-3", emoji: "🔥", name: "3 months on time", goal: "Pay every card on time, 3 months running.", earned: c => c.bestStreak >= 3 },
  { id: "percent-25", emoji: "🥉", name: "A quarter gone", goal: "Pay off 25% of your debt.", earned: c => c.percent >= 25 },
  { id: "paid-5000", emoji: "🚀", name: "$5,000 knocked out", goal: "Pay down $5,000 of debt.", earned: c => c.paid >= 5000 },
  { id: "streak-6", emoji: "☄️", name: "6 months on time", goal: "Pay every card on time, 6 months running.", earned: c => c.bestStreak >= 6 },
  { id: "percent-50", emoji: "🥈", name: "Halfway there", goal: "Pay off half your debt.", earned: c => c.percent >= 50 },
  { id: "percent-75", emoji: "🥇", name: "Three-quarters gone", goal: "Pay off 75% of your debt.", earned: c => c.percent >= 75 },
  { id: "streak-12", emoji: "🏅", name: "A year on time", goal: "Pay every card on time for 12 months.", earned: c => c.bestStreak >= 12 },
  { id: "debt-free", emoji: "👑", name: "Debt-free!", goal: "Pay off every card.", earned: c => c.hadDebt && c.debt === 0 }
]

// The badges you've just earned, given where things stand.
export function newBadges(earned, context) {
  return BADGES.filter(badge => !earned[badge.id] && badge.earned(context))
}

// How it's going, read from what's in the ledger.
export class Wins {
  constructor(ledger) {
    this.ledger = ledger
    this.data = ledger.data
  }

  get badges() { return BADGES.map(badge => ({ ...badge, earnedOn: this.data.badges[badge.id] ?? null })) }

  // Months in a row with every card paid on time.
  get streak() {
    const activity = [...this.ledger.cardPayments.map(({ on }) => on), ...this.data.cards.map(card => card.lastPaymentOn)]
    return onTimeStreak({ activity, misses: [...this.#caughtUpDates, ...this.#missedDates] })
  }

  // Due dates you missed: the ones you've caught up on, and the ones you haven't.
  get #caughtUpDates() { return this.data.payments.filter(({ type }) => type === "pastdue").map(({ key }) => key.split(":")[2]) }
  get #missedDates() { return this.ledger.lateCards().flatMap(({ status }) => status.missed.map(isoDate)) }

  // What badges are earned with.
  get cardPayments() { return this.ledger.cardPayments.length }
  get checkIns() { return Number(this.data.checkIns) || 0 }
  get paid() { return this.ledger.progress.paid }
  get percent() { return this.ledger.progress.percent }
  get saved() { return this.ledger.knowsSavedSoFar ? this.ledger.savedSoFar : 0 }
  get defeated() { return this.ledger.defeated.length }
  get bestStreak() { return this.streak.best }
  get debt() { return this.ledger.debtTotal }
  get hadDebt() { return Number(this.data.startDebt) > 0 && this.data.cards.length > 0 }

  // A paycheck with everything checked off, this month or last.
  get cleanSweep() {
    const { ledger } = this
    if (!ledger.payroll.isDated || this.data.payments.length === 0) return false
    const now = new Date()
    return [...ledger.checksIn(addMonths(now, -1), now), ...ledger.checksIn(now, now)].some(check => {
      const steps = ledger.checklist(check)
      return ledger.receiptFor(check).payment && steps.length > 0 && steps.every(step => step.payment)
    })
  }

  // A month at a glance: what you paid, what moved, what you won.
  recap(month = monthKey(new Date())) {
    const inMonth = iso => Boolean(iso?.startsWith(month))
    const payments = this.ledger.cardPayments.filter(({ check, on }) => inMonth(check ?? on))
    const start = this.data.history[month]?.debt
    const end = this.data.history[nextMonth(month)]?.debt ?? (month === monthKey(new Date()) ? this.debt : undefined)

    return {
      month,
      paid: sum(payments, "amount"),
      payments: payments.length,
      debtDown: start === undefined || end === undefined ? null : round(start - end),
      days: Math.round(sum(payments, ({ impact }) => impact?.days)),
      interest: sum(payments, ({ impact }) => impact?.interest),
      defeated: this.data.cards.filter(card => inMonth(card.paidOffOn)),
      badges: this.badges.filter(badge => inMonth(badge.earnedOn)),
      missed: this.#caughtUpDates.filter(inMonth).length,
      stillLate: this.#missedDates.filter(inMonth).length,
      streak: this.streak.current
    }
  }

  // Last month's recap, until you've seen it.
  get recapReady() {
    const last = nextMonth(monthKey(new Date()), -1)
    if (this.data.recapSeen >= last) return null
    const recap = this.recap(last)
    return recap.payments > 0 || recap.badges.length || recap.defeated.length ? recap : null
  }
}

// Months in a row with card payments and nothing missed. The current month
// doesn't break a streak just because you haven't paid yet.
// activity and misses are ISO dates ("2026-12-04").
export function onTimeStreak({ activity = [], misses = [], now = new Date() }) {
  const monthOf = iso => iso.slice(0, 7)
  const active = new Set(activity.filter(Boolean).map(monthOf))
  const missed = new Set(misses.filter(Boolean).map(monthOf))
  const thisMonth = monthKey(now)
  const first = [...active, ...missed].sort()[0]
  if (!first) return { current: 0, best: 0 }

  let run = 0
  let best = 0
  for (let month = first; month <= thisMonth; month = nextMonth(month)) {
    if (missed.has(month)) run = 0
    else if (active.has(month)) run++
    else if (month !== thisMonth) run = 0
    best = Math.max(best, run)
  }
  return { current: run, best }
}

export function monthKey(date) { return isoDate(date).slice(0, 7) }

export function nextMonth(key, step = 1) {
  const [year, month] = key.split("-").map(Number)
  return monthKey(new Date(year, month - 1 + step, 1))
}
