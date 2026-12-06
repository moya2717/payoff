// The Ledger is everything you've told the app: your pay schedule, bills,
// spending budget, windfalls, and credit cards. It saves itself to this device and nowhere else.
//
// Records are plain objects so they serialize cleanly for backups.

import { PayoffPlan } from "./payoff_plan.js"
import { PaySchedule, parseDate, firstOfMonth, addMonths } from "./pay_schedule.js"
import { PaycheckPlan } from "./paycheck_plan.js"

const EMPTY = {
  pay: { frequency: "biweekly", paycheck: 0, payday: "", firstDay: null, secondDay: null },
  debtPayment: null,
  strategy: "avalanche",
  bills: [],
  spending: [],
  windfalls: [],
  cards: []
}

export class Ledger extends EventTarget {
  constructor(storage = globalThis.localStorage, key = "payoff.ledger") {
    super()
    this.storage = storage
    this.key = key
    this.data = { ...structuredClone(EMPTY), ...this.#read() }
  }

  // Money in, money out

  get paySchedule() { return new PaySchedule(this.data.pay) }

  // Budgeted on the paychecks you get every month. Extra checks are windfalls.
  get income() { return this.paySchedule.monthlyIncome }
  get billsTotal() { return total(this.data.bills) }
  get spendingTotal() { return total(this.data.spending) }
  get leftover() { return round(this.income - this.billsTotal - this.spendingTotal) }

  // When we know your paydays and you haven't picked a fixed amount, the plan
  // follows your actual paychecks month by month.
  get followsPaychecks() {
    const { paycheck, isDated } = this.paySchedule
    return paycheck > 0 && isDated && (this.data.debtPayment === null || this.data.debtPayment === "")
  }

  // What goes to the cards each month. Defaults to everything left over,
  // unless you've chosen a specific amount.
  get debtPayment() {
    const chosen = this.data.debtPayment
    return chosen === null || chosen === "" ? Math.max(0, this.leftover) : Number(chosen)
  }

  get debtTotal() { return round(this.data.cards.reduce((sum, card) => sum + (Number(card.balance) || 0), 0)) }
  get chargesTotal() { return round(this.data.cards.reduce((sum, card) => sum + (Number(card.monthlyCharges) || 0), 0)) }
  get strategy() { return this.data.strategy }

  // extraMonthly answers "what if I found another $100 a month?"
  // charges: false answers "what if I stopped using the cards?"
  plan(strategy = this.strategy, { extraMonthly = 0, charges = true, from = new Date() } = {}) {
    const extras = this.extraMoney(from).filter(item => !this.followsPaychecks || item.record)

    return new PayoffPlan({
      cards: this.data.cards,
      monthlyPayment: this.followsPaychecks ? index => this.#cardMoneyIn(addMonths(from, index)) + extraMonthly : this.debtPayment + extraMonthly,
      strategy,
      startOn: from,
      extras,
      charges
    })
  }

  // Paycheck math repeats a lot while planning, so remember it until data changes.
  #cardMoney = new Map()
  #cardMoneyIn(month) {
    const key = `${month.getFullYear()}-${month.getMonth()}`
    if (!this.#cardMoney.has(key)) this.#cardMoney.set(key, this.paychecks(month).cardMoney)
    return this.#cardMoney.get(key)
  }

  minimumsOnlyPlan() {
    return new PayoffPlan({ cards: this.data.cards, monthlyPayment: 0, rollover: false })
  }

  // Windfalls you've entered plus extra paychecks, for the next year.
  extraMoney(from = new Date(), months = 12) {
    const start = firstOfMonth(from)
    const finish = addMonths(start, months)

    const windfalls = this.data.windfalls
      .map(windfall => ({ name: windfall.name, amount: Number(windfall.amount) || 0, on: parseDate(`${windfall.month}-01`), record: windfall }))
      .filter(windfall => windfall.on && windfall.on >= start && windfall.on < finish)

    const paychecks = this.paySchedule.extraPaychecks(start, months)
      .map(({ on, count, amount }) => ({ name: count > 1 ? `${count} extra paychecks` : "Extra paycheck", amount, on }))

    return [...windfalls, ...paychecks].sort((a, b) => a.on - b.on)
  }

  paychecks(month = new Date()) {
    return new PaycheckPlan({
      schedule: this.paySchedule,
      month,
      bills: this.data.bills,
      cards: this.data.cards,
      spendingTotal: this.spendingTotal
    })
  }

  // Records

  all(kind) { return this.data[kind] }
  find(kind, id) { return this.data[kind].find(record => record.id === id) }

  save(kind, attributes) {
    const existing = attributes.id && this.find(kind, attributes.id)
    if (existing) Object.assign(existing, attributes)
    else this.data[kind].push({ ...attributes, id: crypto.randomUUID() })
    this.#commit()
  }

  destroy(kind, id) {
    this.data[kind] = this.data[kind].filter(record => record.id !== id)
    this.#commit()
  }

  update(settings) {
    Object.assign(this.data, settings)
    this.#commit()
  }

  updatePay(settings) {
    this.data.pay = { ...this.data.pay, ...settings }
    this.#commit()
  }

  // Backups

  export() { return JSON.stringify({ app: "payoff", version: 1, ...this.data }, null, 2) }

  import(json) {
    const { app, version, ...data } = JSON.parse(json)
    if (app !== "payoff") throw new Error("That file isn't a Payoff backup.")
    this.data = { ...structuredClone(EMPTY), ...data }
    this.data.pay = { ...EMPTY.pay, ...data.pay }
    this.#commit()
  }

  reset() {
    this.data = structuredClone(EMPTY)
    this.#commit()
  }

  #read() {
    try { return JSON.parse(this.storage.getItem(this.key)) ?? {} }
    catch { return {} }
  }

  #commit() {
    this.#cardMoney.clear()
    this.storage.setItem(this.key, JSON.stringify(this.data))
    this.dispatchEvent(new Event("change"))
  }
}

function total(records) { return round(records.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)) }
function round(dollars) { return Math.round(dollars * 100) / 100 }
