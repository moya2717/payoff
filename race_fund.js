// A RaceFund answers one question: "What does each paycheck set aside, so this
// race or competition is paid for before it comes?"
//
// What's still to save is split evenly over the paychecks that land before the
// day, in whole dollars. It always starts from what you've really set aside, so a
// skipped paycheck, or a cost that grew, spreads over the ones that are left.
// Once it's paid for, or the day has passed, setting aside stops.

import { parseDate, isoDate, startOfDay } from "./pay_schedule.js"
import { round, sum } from "./helpers.js"

const OUTSIDE = ["checking", "cash", ""] // paid with money that was never in the fund

export class RaceFund {
  // payments are the set-asides you've ticked off, expenses are what it has cost so
  // far, and paydays start with the paycheck you're living on.
  constructor(race, { payments = [], expenses = [], paydays = [], now = new Date() }) {
    this.race = race
    this.on = parseDate(race.on)
    this.cost = Number(race.cost) || 0
    this.saved = round((Number(race.saved) || 0) + sum(payments, "amount"))
    this.spent = sum(expenses, "amount")
    this.spentOutside = sum(expenses.filter(({ paidFrom }) => OUTSIDE.includes(paidFrom ?? "")), "amount")
    this.isOver = this.on < startOfDay(now)

    const ticked = payments.map(({ check }) => check)
    this.paydays = paydays.map(isoDate).filter(day => day < race.on && day >= (race.startsOn ?? "") && !ticked.includes(day))
  }

  get isPaid() { return this.spent >= this.cost }
  get isDone() { return this.isPaid || this.isOver && this.spent > 0 }

  get toSave() { return this.isPaid || this.isOver ? 0 : round(Math.max(0, this.cost - this.saved - this.spentOutside)) }

  // Set aside and not spent yet. When it's done, whatever's left is yours again.
  get unspent() { return round(Math.max(0, this.saved - (this.spent - this.spentOutside))) }
  get held() { return this.isDone ? 0 : this.unspent }

  // What each paycheck still to come sets aside.
  get shares() {
    let left = this.toSave
    return this.paydays.map((payday, i) => {
      const amount = Math.min(left, Math.ceil(left / (this.paydays.length - i)))
      left = round(left - amount)
      return { key: `race:${this.race.id}:${payday}`, refId: this.race.id, name: `Set aside for ${this.race.name}`, payday, amount }
    }).filter(({ amount }) => amount > 0)
  }
}
