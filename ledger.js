// The Ledger is everything you've told the app: the household's incomes,
// savings, bills, spending budget, windfalls, credit cards, and the maintenance log
// for the things you own (assets and their upkeep). It saves itself to this device and nowhere else.
//
// Records are plain objects so they serialize cleanly for backups.

import { PayoffPlan } from "./payoff_plan.js"
import { PaySchedule, Payroll, parseDate, firstOfMonth, addMonths } from "./pay_schedule.js"
import { PaycheckPlan } from "./paycheck_plan.js"
import { upkeepSummary, byNewest } from "./upkeep.js"

const EMPTY = {
  incomes: [],
  savings: [],
  debtPayment: null,
  strategy: "avalanche",
  bills: [],
  spending: [],
  windfalls: [],
  cards: [],
  assets: [],
  upkeep: []
}

export class Ledger extends EventTarget {
  constructor(storage = globalThis.localStorage, key = "payoff.ledger") {
    super()
    this.storage = storage
    this.key = key
    this.data = upgrade(this.#read())
  }

  // Money in, money out

  get payroll() { return new Payroll(this.data.incomes.map(income => new PaySchedule(income))) }

  // Budgeted on the paychecks that come every month. Extra checks are windfalls.
  get income() { return this.payroll.monthlyIncome }
  get billsTotal() { return total(this.data.bills) }
  get spendingTotal() { return total(this.data.spending) }

  // Savings comes out first: pay yourself, then the bills, then the cards.
  get savingsTotal() { return total(this.data.savings) }
  get savedSoFar() { return round(this.data.savings.reduce((sum, goal) => sum + (Number(goal.saved) || 0), 0)) }
  get knowsSavedSoFar() { return this.data.savings.some(goal => goal.saved !== null && goal.saved !== undefined && goal.saved !== "") }

  get leftover() { return round(this.income - this.savingsTotal - this.billsTotal - this.spendingTotal) }

  // When we know your paydays and you haven't picked a fixed amount, the plan
  // follows your actual paychecks month by month.
  get followsPaychecks() {
    return this.payroll.isDated && (this.data.debtPayment === null || this.data.debtPayment === "")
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
  // extraNow answers "what if I put $300 more toward cards just this month?"
  // charges: false answers "what if I stopped using the cards?"
  plan(strategy = this.strategy, { extraMonthly = 0, extraNow = 0, charges = true, from = new Date() } = {}) {
    const extras = this.extraMoney(from).filter(item => !this.followsPaychecks || item.record)
    if (extraNow > 0) extras.push({ on: firstOfMonth(from), amount: extraNow })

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

    const paychecks = this.payroll.extraPaychecks(start, months)
      .map(({ on, name, count, amount }) => ({ name: `${name}: ${count > 1 ? `${count} extra paychecks` : "extra paycheck"}`, amount, on }))

    return [...windfalls, ...paychecks].sort((a, b) => a.on - b.on)
  }

  paychecks(month = new Date()) {
    return new PaycheckPlan({
      payroll: this.payroll,
      month,
      bills: this.data.bills,
      cards: this.data.cards,
      spendingTotal: this.spendingTotal,
      savingsTotal: this.savingsTotal
    })
  }

  // Maintenance

  upkeepFor(assetId) { return this.data.upkeep.filter(entry => entry.assetId === assetId).sort(byNewest) }
  upkeepSummary(assetId, now = new Date()) { return upkeepSummary(this.upkeepFor(assetId), now) }

  // Budget for a thing's upkeep as a spending category, so repairs are saved
  // for instead of charged.
  setAsideFor(assetId, amount) {
    const name = `${this.find("assets", assetId).name} upkeep`
    const existing = this.data.spending.find(category => category.name === name)
    this.save("spending", { id: existing?.id, name, amount: Math.round(amount * 100) / 100 })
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
    if (kind === "assets") this.data.upkeep = this.data.upkeep.filter(entry => entry.assetId !== id)
    this.#commit()
  }

  update(settings) {
    Object.assign(this.data, settings)
    this.#commit()
  }

  // Backups

  export() { return JSON.stringify({ app: "payoff", version: 1, ...this.data }, null, 2) }

  import(json) {
    const { app, version, ...data } = JSON.parse(json)
    if (app !== "payoff") throw new Error("That file isn't a Payoff backup.")
    this.data = upgrade(data)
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

// Fills in anything missing, and carries older data forward. Early versions
// had a single paycheck ("pay"); it becomes the household's first income.
function upgrade({ pay, ...data }) {
  const upgraded = { ...structuredClone(EMPTY), ...data }
  if (!data.incomes && pay && (Number(pay.paycheck) > 0 || pay.payday || pay.firstDay)) {
    upgraded.incomes = [{ ...pay, name: "My paycheck", id: crypto.randomUUID() }]
  }
  return upgraded
}

function total(records) { return round(records.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)) }
function round(dollars) { return Math.round(dollars * 100) / 100 }
