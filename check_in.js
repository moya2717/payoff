// A CheckIn works out what happened since last time from the balances you type in,
// so you never have to log every transaction.
//
// Checking should hold what it did, plus what's landed since. Whatever's missing left
// without a word: a bill you didn't check off, a payment that shows up on a card, a
// move to savings. The rest is everyday spending. A card should owe what it did, plus
// interest. If it owes more, that's new charges. If it owes less, you paid it.

import { daysBetween, isoDate, startOfDay } from "./pay_schedule.js"
import { rateOn } from "./payoff_plan.js"
import { round, isSet, sum } from "./helpers.js"

const LONGEST = 45 // days between check-ins. Any further apart, too much could have happened.
const CLOSE = 0.25
const REFUND = 25 // a card can dip this much without a payment

export class CheckIn {
  constructor(ledger, { balances = {}, accounts = {} } = {}, now = new Date()) {
    this.ledger = ledger
    this.today = startOfDay(now)
    // A balance you left as it was isn't news.
    this.accounts = whatChanged(accounts, name => ledger.data.accounts[name])
    this.balances = whatChanged(balances, id => ledger.find("cards", id)?.balance)
    this.steps = ledger.maybePaid(now)
    this.readsChecking = isSet(this.accounts.checking) && ledger.tracks("checking")
    const days = this.readsChecking ? this.#daysSince("checking") ?? 0 : 0
    this.usual = ledger.pace(now).after(days)
    this.give = ledger.pace(now).give(days)
  }

  // The steps these balances say are done, by key. Your paycheck is taken to be in
  // checking, unless it's payday and the numbers fit better without it.
  get likely() {
    const done = this.#story()
    if (!this.readsChecking) return isSet(this.accounts.checking) ? [...this.#paychecks, ...done.keys] : done.keys

    const early = this.steps.some(({ type, due }) => type === "paycheck" && +due === +this.today) && this.#story({ paid: false })
    return early && Math.abs(early.left) < Math.abs(done.left) ? early.keys : [...this.#paychecks, ...done.keys]
  }

  // What to remember: how much each balance you typed lost (or a card gained) since
  // the last time, once the steps that are done are taken out.
  stretches(done = this.likely) {
    const { spent, moved } = this.#afterwards(done)
    const cards = Object.keys(this.balances).map(id => ({ account: id, spent: round(-moved.get(id)) })).filter(({ spent }) => spent > -REFUND)
    const checking = this.readsChecking ? [{ account: "checking", spent, expected: this.usual }] : []

    return [...checking, ...cards]
      .map(stretch => ({ ...stretch, days: this.#daysSince(stretch.account) }))
      .filter(({ days }) => days !== null && days <= LONGEST)
      .map(({ days, ...stretch }) => ({ ...stretch, from: isoDate(this.ledger.typedOn(stretch.account)), on: isoDate(this.today) }))
  }

  get #paychecks() { return this.steps.filter(({ type }) => type === "paycheck").map(({ key }) => key) }

  #daysSince(account) {
    const typed = this.ledger.typedOn(account)
    return typed && daysBetween(typed, this.today)
  }

  // Goes through the bills and minimums, biggest first, and counts one as done when that
  // explains the balances better than leaving it undone.
  #story({ paid = true } = {}) {
    const moved = this.#moved()
    const keys = []
    let left = this.#unexplained({ paid }) - arrivals(moved)
    const undone = []

    for (const step of this.steps.filter(({ type }) => type !== "paycheck").sort((a, b) => b.owed - a.owed)) {
      const arrived = moved.get(arrivesAt(step)) ?? 0
      const seen = arrived > step.owed / 2
      if (!seen && (isOptional(step) || left <= step.owed / 2)) { undone.push(step); continue }
      keys.push(step.key)
      left -= seen ? step.owed - arrived : step.owed
      if (seen) moved.set(arrivesAt(step), arrived - step.owed)
    }

    // Savings and extra payments are yours to send or not. Without a balance that shows
    // them arriving, they only count when all of them together match what's gone.
    const planned = undone.filter(step => isOptional(step) && !moved.has(arrivesAt(step)))
    const total = sum(planned, "owed")
    if (total > this.give && Math.abs(left - total) < total * CLOSE) {
      keys.push(...planned.map(({ key }) => key))
      left -= total
    }
    return { keys, left }
  }

  #afterwards(done) {
    const moved = this.#moved()
    let left = this.#unexplained()

    for (const step of this.steps) {
      if ((step.type === "paycheck") === done.includes(step.key)) continue
      left -= step.owed
      if (moved.has(arrivesAt(step))) moved.set(arrivesAt(step), moved.get(arrivesAt(step)) - step.owed)
    }
    left -= this.#explainedBy(moved, left)
    return { spent: round(left + this.usual), moved }
  }

  // Money that turned up on a card or in savings wasn't spent, and money that left
  // savings came to checking. Neither can explain more than there is to explain,
  // because it may have moved before the last check-in.
  #explainedBy(moved, left) {
    const arrived = arrivals(moved)
    return arrived > 0 ? Math.min(arrived, Math.max(0, left)) : Math.max(arrived, Math.min(0, left))
  }

  // What's gone from checking beyond everyday spending, if nothing due had been paid.
  #unexplained({ paid = true } = {}) {
    if (!this.readsChecking) return 0
    const paychecks = paid ? this.steps.filter(({ type }) => type === "paycheck").reduce((sum, { owed }) => sum + owed, 0) : 0
    return Number(this.ledger.data.accounts.checking) + paychecks + this.ledger.closetMoneySince(this.today) - this.accounts.checking - this.usual
  }

  // What each balance you typed says it received: a payment to a card, or money to savings.
  #moved() {
    const cards = Object.entries(this.balances).map(([id, typed]) => {
      const card = this.ledger.find("cards", id)
      const balance = Number(card.balance) || 0
      const interest = balance * rateOn(card, this.today) / 100 * (this.#daysSince(id) ?? 0) / 365
      return [id, round(balance + interest - typed)]
    })
    const { savings } = this.accounts
    const saved = isSet(savings) && this.ledger.tracks("savings") ? [["savings", round(savings - this.ledger.data.accounts.savings)]] : []
    return new Map([...cards, ...saved])
  }
}

// A card that grew is new charges, not money it sent back. Savings can go either way.
function arrivals(moved) {
  return [...moved].reduce((sum, [account, amount]) => sum + (account === "savings" ? amount : Math.max(0, amount)), 0)
}

export function isOptional({ type }) { return type === "extra" || type === "savings" }

function arrivesAt({ type, refId }) { return type === "savings" ? type : refId }

function whatChanged(typed, before) {
  return Object.fromEntries(Object.entries(typed).filter(([name, amount]) => isSet(amount) !== isSet(before(name)) || Number(amount) !== Number(before(name))))
}
