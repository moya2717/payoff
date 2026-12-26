import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { OddsEngine, guessSetbacks } from "./odds_engine.js"
import { PayoffPlan } from "./payoff_plan.js"
import { renderOdds } from "./odds.js"

const NOW = new Date()

const ledgerWith = (settings = {}) => {
  const saved = new Map()
  const ledger = new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
  ledger.update({
    cards: [
      { id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 120 },
      { id: "store", name: "Store", balance: 2000, apr: 18, minimumPayment: 60 }
    ],
    debtPayment: 500,
    ...settings
  })
  return ledger
}

const never = { surpriseCost: 0, shortBy: 0 }
const monthsAgo = months => {
  const date = new Date(NOW.getFullYear(), NOW.getMonth() - months, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`
}

test("with nothing going wrong, every future is the plan", () => {
  const ledger = ledgerWith({ setbacks: never })
  const engine = new OddsEngine(ledger)

  assert.equal(engine.chance, 1)
  assert.equal(+engine.likely, +ledger.plan().debtFreeOn)
  assert.equal(+engine.nearlySure, +ledger.plan().debtFreeOn)
})

test("the odds don't move when nothing changed", () => {
  const ledger = ledgerWith()
  const [first, second] = [new OddsEngine(ledger), new OddsEngine(ledger)]

  assert.ok(first.chance > 0 && first.chance < 1)
  assert.deepEqual(first.now, second.now)
  assert.deepEqual(first.changes, second.changes)
})

test("setbacks come along as often as you say, and cost about what you say", () => {
  const { surprises } = new OddsEngine(ledgerWith({ setbacks: { surpriseEvery: 5, surpriseCost: 400, shortBy: 0 } }))
  const hits = surprises.flat().filter(Boolean)

  assert.ok(Math.abs(hits.length / surprises.flat().length - 1 / 5) < 0.005)
  assert.ok(Math.abs(hits.reduce((sum, cost) => sum + cost, 0) / hits.length - 400) < 5)
  assert.ok(Math.min(...hits.slice(0, 5000)) >= 200 && Math.max(...hits.slice(0, 5000)) <= 600)
})

test("savings take the hit first", () => {
  const setbacks = { surpriseEvery: 1, surpriseCost: 300, shortBy: 0 }
  const without = new OddsEngine(ledgerWith({ setbacks }))
  const covered = new OddsEngine(ledgerWith({ setbacks, accounts: { checking: null, savings: 1000000 } }))
  const some = new OddsEngine(ledgerWith({ setbacks, accounts: { checking: null, savings: 1000 } }))

  assert.equal(without.chance, 0)
  assert.equal(covered.chance, 1)
  // The first $1,000 of setbacks never reaches a card.
  const total = futures => futures[0].slice(0, 12).reduce((sum, cost) => sum + cost, 0)
  assert.equal(Math.round(total(without.surprises) - total(some.surprises)), 1000)
})

test("a surprise lands on the focus card after the month's payment, and pushes the date out", () => {
  const terms = { cards: [{ id: "a", balance: 1000, apr: 0, minimumPayment: 25 }], monthlyPayment: 100 }

  assert.equal(new PayoffPlan(terms).monthsToFreedom, 10)
  assert.equal(new PayoffPlan({ ...terms, surprises: [0, 200] }).monthsToFreedom, 12)
  assert.equal(new PayoffPlan({ ...terms, surprises: Array(9).fill(0).concat(200) }).monthsToFreedom, 10) // already done by then
})

test("every change is worth trying, and the best one comes first", () => {
  const engine = new OddsEngine(ledgerWith({ cards: [
    { id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 120, monthlyCharges: 60 },
    { id: "store", name: "Store", balance: 2000, apr: 18, minimumPayment: 60 }
  ] }))

  assert.deepEqual(engine.changes.map(({ key }) => key).sort(), ["charges", "monthly", "once", "rate", "strategy"])
  assert.equal(engine.best, engine.changes[0])
  assert.ok(engine.best.chance > engine.chance)
  assert.ok(engine.changes.every(({ chance }, i) => i === 0 || chance <= engine.changes[i - 1].chance))
})

test("extra money counts on top of the minimums, even when they're all you can pay", () => {
  const { changes, chance } = new OddsEngine(ledgerWith({ debtPayment: 0, cards: [{ id: "visa", name: "Visa", balance: 3000, apr: 20, minimumPayment: 200 }] }))

  assert.ok(changes.find(({ key }) => key === "monthly").chance > chance)
})

test("the extra it asks for is the least that makes the date a coin flip", () => {
  const engine = new OddsEngine(ledgerWith({ debtPayment: 300 }))
  const extra = engine.extraForEvenOdds
  const chanceWith = more => {
    const plan = engine.plan.with({ monthlyPayment: index => engine.plan.regularMoneyIn(index) + more })
    return engine.surprises.filter(surprises => new PayoffPlan({ ...plan.options, surprises }).monthsToFreedom <= engine.plan.monthsToFreedom).length / 1000
  }

  assert.ok(engine.chance < 0.5)
  assert.ok(chanceWith(extra) >= 0.5)
  assert.ok(chanceWith(extra - 25) < 0.5)
})

// Futures that can't be won stop early. Playing them to the end has to say the same.
test("giving up early on a lost cause never changes an answer", () => {
  const promo = { id: "p", name: "Promo", balance: 1500, apr: 21, minimumPayment: 40, promoApr: 0, promoEndsOn: monthsAgo(-9) }
  for (const settings of [{ debtPayment: 260 }, { debtPayment: 220, setbacks: { surpriseEvery: 2 } }, { debtPayment: 300, cards: [promo, { id: "v", name: "Visa", balance: 6000, apr: 24, minimumPayment: 150 }] }]) {
    const engine = new OddsEngine(ledgerWith(settings))
    const toTheEnd = engine.surprises.map(surprises => new PayoffPlan({ ...engine.plan.options, surprises })).map(plan => plan.paysOff ? plan.monthsToFreedom : Infinity)

    assert.deepEqual(engine.now.months, toTheEnd.sort((a, b) => a - b))
    assert.ok(toTheEnd.includes(Infinity))
  }
})

test("surprise bills are guessed from your own repairs once there's enough of a log", () => {
  const ledger = ledgerWith({ assets: [{ id: "car", name: "Civic", category: "vehicle" }] })
  const log = (months, amount, type = "repair") => ledger.data.upkeep.push({ id: `${months}`, assetId: "car", date: monthsAgo(months), type, name: "Fix", amount })

  log(1, 300)
  log(2, 500)
  assert.equal(guessSetbacks(ledger).surpriseCost, 500) // two months isn't enough to go on

  log(20, 40, "routine")
  assert.deepEqual([guessSetbacks(ledger).surpriseEvery, guessSetbacks(ledger).surpriseCost], [6, 400])

  ledger.setAsideFor("car", 70) // now the budget covers it
  assert.deepEqual([guessSetbacks(ledger).surpriseEvery, guessSetbacks(ledger).surpriseCost], [6, 500])
})

test("your own setbacks win over the guess, and blank goes back to it", () => {
  const ledger = ledgerWith({ setbacks: { surpriseEvery: 2, surpriseCost: null } })
  const { setbacks } = new OddsEngine(ledger)

  assert.equal(setbacks.surpriseEvery, 2)
  assert.equal(setbacks.surpriseCost, 500)
})

test("backups from before the odds engine still restore", () => {
  const ledger = ledgerWith()
  const { setbacks, ...older } = JSON.parse(ledger.export())
  ledger.import(JSON.stringify(older))

  assert.deepEqual(ledger.data.setbacks, {})
  assert.ok(new OddsEngine(ledger).chance > 0)
})

test("the screen never promises never or always, and says it's an estimate", () => {
  assert.match(String(renderOdds(ledgerWith({ setbacks: never }))), /over 99%/)

  const grim = String(renderOdds(ledgerWith({ setbacks: { surpriseEvery: 1, surpriseCost: 300 } })))
  assert.match(grim, /under 1%/)
  assert.match(grim, /This is an estimate/)
})
