// How to spend each paycheck. The rule is simple: a paycheck pays for
// everything due from that payday up to the day before the next one.
// So the Nov 28 check covers rent on Dec 1, and nothing sneaks up on you.
//
// After bills, card minimums, and its share of savings, races, and everyday spending,
// whatever a check has left over goes to the focus card, unless a check coming up soon
// will be short. Then this one holds back just enough to cover it.

import { minimumCentsFor } from "./payoff_plan.js"
import { dayInMonth, firstOfMonth, addMonths, daysBetween, isoDate } from "./pay_schedule.js"
import { round, sum } from "./helpers.js"

export class PaycheckPlan {
  constructor({ payroll, month, bills = [], cards = [], spendingTotal = 0, savingsTotal = 0, setAsides = [], paidCardIds = [], paid = new Map(), catchUps = [] }) {
    this.payroll = payroll
    this.month = firstOfMonth(month)
    this.bills = bills
    // A card you just paid off stays, so the payment you checked off still shows.
    this.cards = cards.filter(card => Number(card.balance) > 0 || paidCardIds.includes(card.id))
    this.spendingTotal = Number(spendingTotal) || 0
    this.savingsTotal = Number(savingsTotal) || 0
    // Money for races, each with the payday it comes out of.
    this.setAsides = setAsides
    // What you actually paid for items already checked off, by key. A bill
    // that came in higher leaves less for the cards, and the math follows.
    this.paid = paid
    // Missed card payments to make up, placed on the check you're living on. Each one
    // already covers the minimums from its due date through the last one missed.
    this.catchUps = catchUps

    // Look a month ahead, so this month's checks can save for next month's.
    this.checks = this.#checksIn(this.month)
    holdBackForShortChecks(this.checks)
    const sentOnItsOwn = this.#sent
    holdBackForShortChecks([...this.checks, ...this.#checksIn(addMonths(this.month, 1))])
    this.heldForNextMonth = round(sentOnItsOwn - this.#sent)
  }

  get isEmpty() { return this.checks.length === 0 }

  get #sent() { return this.checks.reduce((sum, check) => sum + check.send, 0) }

  // What this month's paychecks leave for credit cards, minimums included,
  // before anything is held for next month (or was held from last month).
  get cardMoney() { return round(this.checks.reduce((sum, check) => sum + check.forCards, 0)) }

  #checksIn(month) {
    const paydays = this.payroll.paydaysIn(month)
    if (paydays.length === 0) return []

    const after = this.payroll.nextPaydayAfter(paydays.at(-1).on)

    return paydays.map(({ on: payday, amount, sources }, i) => {
      const until = paydays[i + 1]?.on ?? after
      const isFirst = i === 0
      const item = (kind, record, due, planned) => {
        const key = `${kind}:${record.id}:${isoDate(due ?? payday)}`
        const missed = kind === "card" && this.catchUps.some(catchUp => catchesUp(catchUp, record, due))
        return { kind, record, due, key, missed, planned, amount: this.paid.get(key) ?? (missed ? 0 : planned) }
      }
      const items = [
        ...this.bills.flatMap(bill => this.#dueIn(bill, payday, until, isFirst).map(due => item("bill", bill, due, Number(bill.amount) || 0))),
        ...this.cards.flatMap(card => this.#dueIn(card, payday, until, isFirst).map(due => item("card", card, due, minimumCentsFor(card) / 100)))
      ].sort(byDueDate)

      for (const catchUp of this.catchUps) {
        if (catchUp.on >= payday && catchUp.on < until) items.unshift({ kind: "pastdue", record: catchUp.record, due: catchUp.due, key: catchUp.key, planned: catchUp.amount, amount: this.paid.get(catchUp.key) ?? catchUp.amount })
      }

      const days = daysBetween(payday, until)
      const spending = round(this.spendingTotal * days * 12 / 365)
      const saving = round(this.savingsTotal * days * 12 / 365)
      const setAsides = this.setAsides.filter(setAside => setAside.payday === isoDate(payday))
      const bills = items.filter(item => item.kind === "bill").reduce((sum, item) => sum + item.amount, 0)
      const minimums = items.filter(item => item.kind !== "bill").reduce((sum, item) => sum + item.amount, 0)
      const forCards = round(amount - saving - sum(setAsides, "amount") - bills - spending)

      return { payday, until, days, amount, sources, items, saving, setAsides, spending, forCards, leftover: round(forCards - minimums) }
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
// reserve is everything the later checks are counting on, including what an
// earlier check already held.
function holdBackForShortChecks(checks) {
  let needed = 0
  for (const check of [...checks].reverse()) {
    check.reserve = needed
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

// Is this due date one of those a catch-up makes good?
export function catchesUp({ record, due, through }, card, on) { return record.id === card.id && on >= due && on <= through }

// Dated items in order, then anything without a due day.
function byDueDate(a, b) {
  if (!a.due || !b.due) return Boolean(b.due) - Boolean(a.due)
  return a.due - b.due
}

