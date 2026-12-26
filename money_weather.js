// MoneyWeather answers one question: "Will my checking account make it through
// the next two weeks?"
//
// It follows the same checklist as the Paychecks tab: what you've ticked off is
// already in your balance, so only what's left moves it. A bill leaves on its
// due date, or today if that's passed. Savings and extra card payments leave when
// the paycheck lands. Everyday spending goes out a little each day, starting
// tomorrow, because today's is mostly spent by the time you look.

import { addDays, addMonths, startOfDay, daysBetween } from "./pay_schedule.js"
import { round } from "./helpers.js"

const DAYS = 14
const TIGHT = 100 // less than this left is worth a second look
const MUST_PAY = ["bill", "card", "pastdue"]

export class MoneyWeather {
  constructor(ledger, now = new Date()) {
    this.ledger = ledger
    this.today = startOfDay(now)
    this.lastDay = addDays(this.today, DAYS - 1)
    this.knowsBalance = ledger.tracks("checking")
    this.checks = this.#checksAhead()
    this.moves = this.#movesAhead()
    this.days = this.#forecast()
  }

  get isKnown() { return this.checks.length > 0 }

  // The first day you'd run out, and how short you'd be before the next paycheck.
  get storm() {
    const first = this.days.find(day => day.sky === "storm")
    if (!first) return null

    const payday = this.ledger.payroll.nextPaydayAfter(first.on)
    const spell = this.days.filter(day => day.on >= first.on && day.on < payday)
    const low = lowest(spell)
    return { on: first.on, payday, short: round(-low.balance), causes: this.#causesOf(low.on), ...this.#fixesFor(low) }
  }

  // The day with the least left in checking.
  get tightest() { return this.knowsBalance ? lowest(this.days) : null }

  // Everything that goes out before the next paycheck, for when we don't know your balance.
  get dueBeforePayday() {
    const payday = this.ledger.payroll.nextPaydayAfter(this.today)
    const total = round(this.moves.filter(({ on, amount }) => on < payday && amount < 0).reduce((sum, { amount }) => sum - amount, 0))
    return { payday, total }
  }

  // A paycheck that should have landed by now but isn't ticked off yet.
  get unticked() { return this.moves.find(({ type, payday }) => type === "paycheck" && payday < this.today) ?? null }

  // The check you're living on, and every one that lands in the next two weeks.
  #checksAhead() {
    if (!this.ledger.payroll.isDated) return []
    return [-1, 0, 1]
      .flatMap(offset => this.ledger.checksIn(addMonths(this.today, offset), this.today))
      .filter(check => check.until > this.today && check.payday <= this.lastDay)
  }

  // A missed payment can sit on two checks at once, this month's and last month's.
  // It's still one payment.
  #movesAhead() {
    const moves = [...this.#closetMoney(), ...this.checks.flatMap(check => this.#movesFrom(check))].filter(({ on }) => on <= this.lastDay)
    return moves.filter((move, i) => i === moves.findIndex(({ key }) => key === move.key))
  }

  #movesFrom(check) {
    const notYet = date => date > this.today ? date : this.today
    const receipt = this.ledger.receiptFor(check)
    const paycheck = { key: receipt.key, type: "paycheck", name: receipt.name, payday: check.payday, on: notYet(check.payday), amount: check.amount }
    const steps = this.ledger.checklist(check)
      .filter(step => step.owed > 0)
      .map(step => ({ key: step.key, type: step.type, name: step.name, card: this.ledger.find("cards", step.refId)?.name, on: notYet(step.item?.due ?? check.payday), amount: -step.owed }))

    return this.#stillToLand(check) ? [paycheck, ...steps] : steps
  }

  // Closet sales sitting in checking are on their way to a card.
  #closetMoney() {
    const amount = this.ledger.safeToSpend(this.today)?.fromCloset
    if (!amount) return []
    const card = this.ledger.saleCard.name
    return [{ key: "closet", type: "extra", name: `Closet sales to ${card}`, card, on: this.today, amount: -amount }]
  }

  // A balance you typed in after payday already has that paycheck in it.
  #stillToLand(check) {
    if (this.ledger.receiptFor(check).payment) return false
    if (check.payday >= this.today) return true
    return this.knowsBalance && check.payday > startOfDay(new Date(Number(this.ledger.data.checkInAt) || 0))
  }

  #forecast() {
    let balance = this.knowsBalance ? Number(this.ledger.data.accounts.checking) : null

    return Array.from({ length: DAYS }, (_, i) => {
      const on = addDays(this.today, i)
      const moves = this.moves.filter(move => +move.on === +on)
      const spending = i === 0 ? 0 : this.#everydaySpendingOn(on)
      if (this.knowsBalance) balance = round(balance + moves.reduce((sum, { amount }) => sum + amount, 0) - spending)
      return { on, moves, spending, balance, sky: skyFor(balance) }
    })
  }

  // A check's spending budget spread over its days, adding up to the cent.
  #everydaySpendingOn(date) {
    const check = this.checks.find(({ payday, until }) => date >= payday && date < until)
    if (!check) return 0
    const spentBy = day => round(check.spending * day / check.days)
    const day = daysBetween(check.payday, date)
    return round(spentBy(day + 1) - spentBy(day))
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
    const { savings } = this.ledger.data.accounts
    const optional = type => {
      const moves = this.moves.filter(move => move.type === type && move.on <= date)
      return { type, cards: [...new Set(moves.map(({ card }) => card))], amount: moves.reduce((sum, { amount }) => sum - amount, 0) }
    }
    const sources = [optional("extra"), optional("savings"), { type: "saved", amount: Number(savings) || 0 }]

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

function skyFor(balance) {
  if (balance === null) return null
  if (Math.round(balance) < 0) return "storm"
  return balance < TIGHT ? "rain" : "sun"
}
