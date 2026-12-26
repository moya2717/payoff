// MoneyForecast answers one question: "Will my checking account make it to the
// next paycheck?"
//
// It follows the same checklist as your paychecks: what you've ticked off is
// already in your balance, so only what's left moves it. A bill leaves on its
// due date, or today if that's passed. Savings and extra card payments leave when
// the paycheck lands. Everyday spending goes out a little each day, at the pace your
// balances show (see spending_pace.js), counting the days since you last typed one.
//
// No day turns out quite average, so every balance comes with a range it usually
// lands in.

import { addDays, addMonths, startOfDay, daysBetween } from "./pay_schedule.js"
import { isOptional } from "./check_in.js"
import { round } from "./helpers.js"

const DAYS = 14
const SOON = 3 // days after payday to still expect savings and extra payments to go out
const MUST_PAY = ["bill", "card", "pastdue"]

export class MoneyForecast {
  constructor(ledger, now = new Date()) {
    this.ledger = ledger
    this.today = startOfDay(now)
    this.knowsBalance = ledger.tracks("checking")
    this.pace = ledger.pace(now)
    this.age = daysBetween(ledger.typedOn("checking") ?? this.today, this.today)
    if (!this.isKnown) return

    this.nextPayday = ledger.payroll.nextPaydayAfter(this.today)
    // Two weeks, or to the eve of payday when that's further.
    this.lastDay = new Date(Math.max(addDays(this.today, DAYS - 1), addDays(this.nextPayday, -1)))
    this.checks = this.#checksAhead()
    this.moves = this.#movesAhead(now)
    this.days = this.#forecast()
  }

  get isKnown() { return this.ledger.payroll.isDated }

  // What's gone from the balance you typed, for days that have passed since.
  get spentSince() { return this.pace.after(this.age) }

  // The first day you'd run out, and how short you'd be before the next paycheck.
  get shortfall() {
    const first = this.knowsBalance && this.days.find(({ balance }) => Math.round(balance) < 0)
    if (!first) return null

    const payday = this.ledger.payroll.nextPaydayAfter(first.on)
    const spell = this.days.filter(day => day.on >= first.on && day.on < payday)
    const low = lowest(spell)
    return { on: first.on, payday, short: round(-low.balance), causes: this.#causesOf(low.on), ...this.#fixesFor(low) }
  }

  // The day with the least left in checking.
  get lowest() { return this.knowsBalance ? lowest(this.days) : null }

  // Everything that goes out before the next paycheck, for when we don't know your balance.
  get dueBeforePayday() {
    const total = round(this.moves.filter(({ on, amount }) => on < this.nextPayday && amount < 0).reduce((sum, { amount }) => sum - amount, 0))
    return { payday: this.nextPayday, total }
  }

  // A paycheck that should have landed by now but isn't ticked off yet.
  get unticked() { return this.moves.find(({ type, due }) => type === "paycheck" && due < this.today) ?? null }

  #checksAhead() {
    return [-1, 0, 1]
      .flatMap(offset => this.ledger.checksIn(addMonths(this.today, offset), this.today))
      .filter(check => check.until > this.today && check.payday <= this.lastDay)
  }

  #movesAhead(now) {
    const overdue = this.ledger.unticked(now).filter(({ owed }) => owed > 0)
    this.unsent = overdue.filter(step => this.#isUnsent(step))
    const coming = this.checks.flatMap(check => [
      { ...this.ledger.receiptFor(check), due: check.payday, owed: check.amount },
      ...this.ledger.checklist(check).filter(({ owed }) => owed > 0).map(step => ({ ...step, due: step.item?.due ?? check.payday }))
    ]).filter(({ due }) => due > this.today && due <= this.lastDay)

    return [...this.#closetMoney(), ...[...overdue, ...coming].filter(step => !this.unsent.includes(step)).map(({ key, type, name, refId, due, owed }) => ({
      key, type, name, due,
      card: this.ledger.find("cards", refId)?.name,
      on: due > this.today ? due : this.today,
      amount: type === "paycheck" ? owed : -owed
    }))]
  }

  // Savings or an extra payment you still hadn't sent, days after payday, the last time you
  // typed your balance. It's yours to move, so the forecast stops counting on it.
  #isUnsent(step) { return isOptional(step) && this.ledger.typedOn("checking") > addDays(step.due, SOON) }

  // Closet sales sitting in checking are on their way to a card.
  #closetMoney() {
    const amount = this.ledger.safeToSpend(this.today)?.fromCloset
    if (!amount) return []
    const card = this.ledger.saleCard.name
    return [{ key: "closet", type: "extra", name: `Closet sales to ${card}`, card, due: this.today, on: this.today, amount: -amount }]
  }

  #forecast() {
    let settled = this.knowsBalance ? Number(this.ledger.data.accounts.checking) : null

    return Array.from({ length: daysBetween(this.today, this.lastDay) + 1 }, (_, i) => {
      const on = addDays(this.today, i)
      const moves = this.moves.filter(move => +move.on === +on)
      const spending = i === 0 ? 0 : round(this.pace.after(this.age + i) - this.pace.after(this.age + i - 1))
      if (!this.knowsBalance) return { on, moves, spending, balance: null }

      settled = round(settled + moves.reduce((sum, { amount }) => sum + amount, 0))
      const balance = round(settled - this.pace.after(this.age + i))
      const give = this.pace.give(this.age + i)
      return { on, moves, spending, balance, low: round(balance - give), high: round(balance + give) }
    })
  }

  // The biggest things you have to pay between the last paycheck and the low point.
  #causesOf(date) {
    const lastPayday = this.checks.filter(({ payday }) => payday <= date).at(-1).payday
    return this.moves
      .filter(({ type, on }) => MUST_PAY.includes(type) && on >= lastPayday && on <= date)
      .sort((a, b) => a.amount - b.amount)
      .slice(0, 2)
  }

  // What could cover it, starting with money that's still yours to move: extra
  // card payments, then savings about to go out, then what you've already saved.
  #fixesFor({ on: date, balance }) {
    const optional = type => {
      const moves = this.moves.filter(move => move.type === type && move.on <= date)
      return { type, cards: [...new Set(moves.map(({ card }) => card))], amount: moves.reduce((sum, { amount }) => sum - amount, 0) }
    }
    const sources = [optional("extra"), optional("savings"), { type: "saved", amount: this.ledger.tracks("savings") ? this.ledger.savedSoFar : 0 }]

    let short = -balance
    const fixes = sources.flatMap(source => {
      const amount = round(Math.min(short, source.amount))
      short = round(short - amount)
      return amount > 0 ? [{ ...source, amount }] : []
    })
    return { fixes, stillShort: short }
  }
}

function lowest(days) { return days.reduce((low, day) => day.balance < low.balance ? day : low) }
