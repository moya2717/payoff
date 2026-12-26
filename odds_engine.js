// The OddsEngine answers one question: "What are my chances, really?"
//
// The plan gives you one date, as if nothing will ever go wrong. The engine plays
// your future 1,000 times with setbacks thrown in, and counts how many still make
// it. Savings cover a setback first. Whatever they can't cover goes on a card, and
// the payoff plan takes it from there. Then it tries a few changes against the very
// same futures, to see which one helps most.
//
// The luck comes from a fixed seed, so the odds only move when your numbers do.

import { addMonths, parseDate, startOfDay } from "./pay_schedule.js"
import { PayoffPlan, rateOn } from "./payoff_plan.js"
import { round, isSet, sum } from "./helpers.js"

const FUTURES = 1000
const LONGEST = 600 // months, as far as a payoff plan looks
const STEP = 25
const MOST_EXTRA = 1000

// How often a setback comes along (every so many months) and what it usually costs.
const GUESSES = { surpriseEvery: 6, surpriseCost: 500, shortEvery: 6, shortBy: 200 }

export class OddsEngine {
  constructor(ledger, now = new Date()) {
    this.plan = ledger.plan(ledger.strategy, { from: now })
    this.setbacks = setbacksFor(ledger, now)
    this.surprises = playFutures(this.setbacks, { saved: ledger.knowsSavedSoFar ? ledger.savedSoFar : 0, savedMonthly: ledger.savingsTotal })
    this.now = this.#play(this.plan)
    this.changes = changesFor(this.plan)
      .map(({ plan, ...change }) => ({ ...change, ...this.#play(plan) }))
      .sort((a, b) => b.chance - a.chance || a.average - b.average)
  }

  get target() { return this.plan.debtFreeOn }
  get chance() { return this.now.chance }

  // The month by which half your futures are debt-free, or nine in ten.
  get likely() { return this.#finishedBy(0.5) }
  get nearlySure() { return this.#finishedBy(0.9) }

  // The change that raises your chances most, if any does.
  get best() {
    const [best] = this.changes
    const helps = best.chance > this.chance || best.chance === this.chance && best.average < this.now.average
    return helps ? best : null
  }

  // The least extra a month, to the nearest $25, that makes the date at least a
  // coin flip. Null when that would take more than $1,000.
  get extraForEvenOdds() {
    const enough = step => this.#play(payingExtra(this.plan, step * STEP)).chance >= 0.5
    let [low, high] = [0, MOST_EXTRA / STEP]
    if (!enough(high)) return null
    while (high - low > 1) {
      const middle = Math.round((low + high) / 2)
      enough(middle) ? high = middle : low = middle
    }
    return high * STEP
  }

  // Every future, with this plan in charge: how many are debt-free in time? They all
  // have the same money each month, so it's worked out once.
  #play(plan) {
    const money = Array.from({ length: LONGEST }, (_, index) => plan.paymentFor(index))
    const shared = { ...plan.options, monthlyPayment: index => money[index], mostPayable: mostPayable(plan) }
    const months = this.surprises.map(surprises => {
      const future = new PayoffPlan({ ...shared, surprises })
      return future.paysOff ? future.monthsToFreedom : Infinity
    }).sort((a, b) => a - b)

    return {
      months,
      chance: months.filter(count => count <= this.plan.monthsToFreedom).length / months.length,
      average: months.reduce((sum, count) => sum + Math.min(count, LONGEST), 0) / months.length
    }
  }

  #finishedBy(share) {
    const months = this.now.months[Math.ceil(share * this.now.months.length) - 1]
    return Number.isFinite(months) ? addMonths(this.plan.startOn, months - 1) : null
  }
}

// What you typed in, or else a guess: your own repair log when there's enough of it.
export function setbacksFor(ledger, now = new Date()) {
  const typed = Object.fromEntries(Object.entries(ledger.data.setbacks).filter(([, value]) => isSet(value)))
  return { ...guessSetbacks(ledger, now), ...typed }
}

export function guessSetbacks(ledger, now = new Date()) {
  return { ...GUESSES, ...surprisesInLog(ledger, now) }
}

// The last year of repairs and injuries, spread out evenly. Skips anything you
// already set aside for in your budget, and needs a few months of history.
export function surprisesInLog(ledger, now = new Date()) {
  const today = startOfDay(now)
  const yearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate())
  const dates = ledger.all("upkeep").map(entry => parseDate(entry.date)).filter(Boolean)
  const months = Math.min(12, Math.round((today - Math.min(...dates)) / (30.44 * 24 * 60 * 60 * 1000)))
  const budgeted = new Set(ledger.all("spending").map(category => category.name))

  const surprises = ledger.expensePayments({}, now).filter(entry => {
    const on = parseDate(entry.date)
    return ["repair", "injury"].includes(entry.type) && !entry.recurring && on > yearAgo && on <= today && !budgeted.has(`${ledger.find("assets", entry.assetId)?.name} upkeep`)
  })
  if (months < 6 || surprises.length < 2) return null

  const total = sum(surprises, "amount")
  const surpriseEvery = Math.max(1, Math.round(months / surprises.length))
  return { surpriseEvery, surpriseCost: Math.round(total * surpriseEvery / months) }
}

// The changes worth trying, each one a payoff plan of its own.
function changesFor(plan) {
  const { strategy, startOn, options, chargesTotal, cards } = plan
  const other = strategy === "avalanche" ? "snowball" : "avalanche"
  const priciest = [...cards].sort((a, b) => rateOn(b, startOn) - rateOn(a, startOn))[0]

  return [
    { key: "monthly", plan: payingExtra(plan, 50) },
    { key: "once", plan: plan.with({ extras: [...options.extras, { on: startOn, amount: 500 }] }) },
    rateOn(priciest, startOn) >= 10 && { key: "rate", card: priciest, plan: plan.with({ cards: cards.map(card => card === priciest ? { ...card, apr: card.apr - 5 } : card) }) },
    chargesTotal > 0 && { key: "charges", amount: chargesTotal, plan: plan.with({ charges: false }) },
    cards.length > 1 && { key: "strategy", strategy: other, plan: plan.with({ strategy: other }) }
  ].filter(Boolean)
}

function payingExtra(plan, extra) { return plan.with({ monthlyPayment: index => plan.regularMoneyIn(index) + extra }) }

// The most debt each month could still get paid off by the end, even if nothing else goes
// wrong: that month's money, plus what the later months can handle at the lowest rate on
// any card. A little extra covers rounding.
function mostPayable(plan) {
  const lowestRate = Math.min(...plan.cards.map(({ apr, promoApr, promoEndsOn }) => Math.min(Number(apr) || 0, promoEndsOn ? Number(promoApr) || 0 : Infinity)))
  const most = []
  for (let index = LONGEST - 1; index >= 0; index--) {
    most[index] = plan.moneyIn(index) + (most[index + 1] ?? 100) / (1 + lowestRate / 100 / 12)
  }
  return most
}

// What lands on a card each month, in each future, once savings run out.
function playFutures({ surpriseEvery, surpriseCost, shortEvery, shortBy }, { saved, savedMonthly }) {
  return Array.from({ length: FUTURES }, (_, future) => {
    const luck = seededRandom(future + 1)
    const setback = (every, cost) => {
      const [happens, size] = [luck(), luck()]
      return happens < 1 / every ? cost * (0.5 + size) : 0 // from half the usual to half again
    }

    let savings = saved
    return Array.from({ length: LONGEST }, (_, month) => {
      if (month > 0) savings += savedMonthly
      const cost = setback(surpriseEvery, surpriseCost) + setback(shortEvery, shortBy)
      const covered = Math.min(savings, cost)
      savings -= covered
      return round(cost - covered)
    })
  })
}

// A small random number generator (mulberry32) that always starts the same way.
function seededRandom(seed) {
  let state = Math.imul(seed, 0x9e3779b1)
  return () => {
    state = state + 0x6d2b79f5 | 0
    let mixed = Math.imul(state ^ state >>> 15, 1 | state)
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296
  }
}
