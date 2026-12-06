// How to spend each paycheck. The rule is simple: a paycheck pays for
// everything due from that payday up to the day before the next one.
// So the Nov 28 check covers rent on Dec 1, and nothing sneaks up on you.
//
// After bills, card minimums, and its share of savings and everyday spending, whatever a
// check has left over goes to the focus card, unless a check coming up soon
// will be short. Then this one holds back just enough to cover it.

import { minimumCentsFor } from "./payoff_plan.js"
import { dayInMonth, firstOfMonth, addMonths, daysBetween } from "./pay_schedule.js"

export class PaycheckPlan {
  constructor({ payroll, month, bills = [], cards = [], spendingTotal = 0, savingsTotal = 0 }) {
    this.payroll = payroll
    this.month = firstOfMonth(month)
    this.bills = bills
    this.cards = cards.filter(card => Number(card.balance) > 0)
    this.spendingTotal = Number(spendingTotal) || 0
    this.savingsTotal = Number(savingsTotal) || 0

    // Look a month ahead, so this month's checks can save for next month's.
    this.checks = this.#checksIn(this.month)
    holdBackForShortChecks([...this.checks, ...this.#checksIn(addMonths(this.month, 1))])
  }

  get isEmpty() { return this.checks.length === 0 }

  // What this month's paychecks leave for credit cards, minimums included.
  get cardMoney() { return round(this.checks.reduce((sum, check) => sum + check.forCards, 0)) }

  #checksIn(month) {
    const paydays = this.payroll.paydaysIn(month)
    if (paydays.length === 0) return []

    const after = this.payroll.nextPaydayAfter(paydays.at(-1).on)

    return paydays.map(({ on: payday, amount, sources }, i) => {
      const until = paydays[i + 1]?.on ?? after
      const isFirst = i === 0
      const items = [
        ...this.bills.flatMap(bill => this.#dueIn(bill, payday, until, isFirst).map(due => ({ kind: "bill", record: bill, due, amount: Number(bill.amount) || 0 }))),
        ...this.cards.flatMap(card => this.#dueIn(card, payday, until, isFirst).map(due => ({ kind: "card", record: card, due, amount: minimumCentsFor(card) / 100 })))
      ].sort(byDueDate)

      const days = daysBetween(payday, until)
      const spending = round(this.spendingTotal * days * 12 / 365)
      const saving = round(this.savingsTotal * days * 12 / 365)
      const bills = items.filter(item => item.kind === "bill").reduce((sum, item) => sum + item.amount, 0)
      const minimums = items.filter(item => item.kind === "card").reduce((sum, item) => sum + item.amount, 0)
      const forCards = round(amount - saving - bills - spending)

      return { payday, until, days, amount, sources, items, saving, spending, forCards, leftover: round(forCards - minimums) }
    })
  }

  // Due dates for a bill or card that fall in [from, until). Anything without
  // a due day is paid from the month's first check.
  #dueIn(record, from, until, isFirst) {
    if (!record.dueDay) return isFirst ? [null] : []

    const dates = []
    for (let month = firstOfMonth(from); month < until; month = addMonths(month, 1)) {
      const due = dayInMonth(month, record.dueDay)
      if (due >= from && due < until) dates.push(due)
    }
    return dates
  }
}

// Working backward from the last check: each check first covers any shortfall
// in the checks after it (hold), and only the rest goes to the focus card (send).
function holdBackForShortChecks(checks) {
  let needed = 0
  for (const check of [...checks].reverse()) {
    const available = round(check.leftover - needed)
    if (available >= 0) {
      Object.assign(check, { send: available, hold: needed })
      needed = 0
    } else {
      Object.assign(check, { send: 0, hold: Math.max(0, check.leftover) })
      needed = -available
    }
  }
}

// Dated items in order, then anything without a due day.
function byDueDate(a, b) {
  if (!a.due || !b.due) return Boolean(b.due) - Boolean(a.due)
  return a.due - b.due
}

function round(dollars) { return Math.round(dollars * 100) / 100 }
