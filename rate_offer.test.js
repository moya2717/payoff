import { test } from "node:test"
import assert from "node:assert/strict"
import { PayoffPlan } from "./payoff_plan.js"
import { RateOffer } from "./rate_offer.js"
import { Ledger } from "./ledger.js"
import { renderRateOffer } from "./lower_rate.js"

const JAN = new Date(2027, 0, 1)
const card = (attributes) => ({ id: attributes.name, minimumPayment: 25, ...attributes })
const planFor = (cards, monthlyPayment, options = {}) => new PayoffPlan({ cards, monthlyPayment, startOn: JAN, ...options })
const transfer = { kind: "transfer", fee: 3, rate: 0, months: 36, laterApr: 27.99, minimumPayment: 25 }

// The textbook card: $5,000 at 18%, $200 a month, costs $1,195.06 over 31 months.
const textbook = () => planFor([card({ name: "A", balance: 5000, apr: 18, minimumPayment: 200 })], 200)
const offerOnTextbook = terms => RateOffer.best(textbook(), { ...transfer, ...terms })

test("a 0% transfer saves the interest, minus the fee", () => {
  const offer = offerOnTextbook()

  assert.equal(offer.fee, 150)
  assert.equal(offer.after.totalInterest, 0)
  assert.equal(offer.saved, 1045.06)
  assert.equal(offer.after.monthsToFreedom, 26) // $5,150 at $200 a month
  assert.equal(offer.verdict, "yes")
})

test("what's left when the promo ends gets charged the later rate", () => {
  const offer = offerOnTextbook({ months: 12 })

  assert.equal(offer.leftWhenItEnds, 5150 - 12 * 200)
  assert.deepEqual(offer.endsOn, new Date(2028, 0, 1))

  let [balance, interest] = [2750, 0]
  while (balance > 0) {
    balance = Math.max(0, balance - 200)
    const charge = Math.round(balance * 27.99 / 12) / 100
    balance += charge
    interest += charge
  }
  assert.equal(offer.after.totalInterest, Math.round(interest * 100) / 100)
})

test("a fee that outweighs the interest is a no", () => {
  const plan = planFor([card({ name: "A", balance: 1000, apr: 18 })], 350)
  const offer = RateOffer.best(plan, { ...transfer, fee: 5 })

  assert.ok(offer.after.totalInterest < plan.totalInterest)
  assert.ok(offer.saved < 0)
  assert.equal(offer.verdict, "no")
})

test("savings a slow transfer could eat up are too close to call", () => {
  const plan = planFor([card({ name: "A", balance: 3000, apr: 20 })], 600)
  const offer = RateOffer.best(plan, transfer)

  assert.equal(offer.margin, 50) // a month of 20% on $3,000
  assert.ok(offer.saved > 0 && offer.saved < 50)
  assert.equal(offer.verdict, "close")
})

test("moves only what the new card has room for", () => {
  const plan = planFor([card({ name: "A", balance: 5000, apr: 24, minimumPayment: 150 })], 300)
  const offer = RateOffer.best(plan, { ...transfer, amount: 2000 })

  assert.equal(offer.fee, 60)
  assert.deepEqual(offer.after.cards.map(({ balance, minimumPayment }) => [balance, minimumPayment]), [[3000, 90], [2060, 25]])
  assert.ok(offer.saved > 0 && offer.saved < RateOffer.best(plan, transfer).saved)
})

test("moving more than a card owes moves what it owes", () => {
  assert.equal(offerOnTextbook({ amount: 9000 }).moved, 5000)
})

test("finds the card the offer helps most", () => {
  const cards = [
    card({ name: "Small & pricey", balance: 400, apr: 29.99 }),
    card({ name: "Big", balance: 6000, apr: 22, minimumPayment: 120 }),
    card({ name: "Cheap", balance: 6000, apr: 9, minimumPayment: 120 })
  ]
  const plan = planFor(cards, 500)
  const best = RateOffer.best(plan, transfer)

  assert.equal(best.card.name, "Big")
  for (const other of cards) assert.ok(best.cost <= new RateOffer(plan, other, transfer).cost)
})

test("sends the same money each month, whatever has already been paid or is on its way", () => {
  const cards = [card({ name: "A", balance: 6000, apr: 24, minimumPayment: 150 }), card({ name: "B", balance: 4000, apr: 15, minimumPayment: 90 })]
  const plan = planFor(cards, index => [700, 200, 900][index % 3], { paidNow: 150, minimumsLeft: { A: 0 }, extras: [{ on: new Date(2027, 1, 1), amount: 800 }] })
  const { after } = RateOffer.best(plan, transfer)
  const both = Math.min(plan.monthsToFreedom, after.monthsToFreedom) - 1

  assert.deepEqual(after.months.slice(0, both).map(m => m.paidCents), plan.months.slice(0, both).map(m => m.paidCents))
  assert.equal(plan.months[0].paidCents, 55000)
})

test("a missed payment doesn't change how much money there is", () => {
  const cards = [card({ name: "A", balance: 6000, apr: 24, minimumPayment: 150 }), card({ name: "B", balance: 4000, apr: 15, minimumPayment: 90 })]
  const plan = planFor(cards, 250, { pastDue: { A: 180 } })

  assert.equal(new RateOffer(plan, cards[0], transfer).after.months[0].paidCents, plan.months[0].paidCents)
})

test("new charges stay on a card whose balance moved away", () => {
  const plan = planFor([card({ name: "A", balance: 5000, apr: 24, minimumPayment: 100, monthlyCharges: 100 })], 300)
  const { after } = RateOffer.best(plan, transfer)

  assert.equal(after.chargesTotal, 100)
  // $300, then $300 a month minus $100 of new charges, against $5,150.
  assert.equal(after.months[1].remainingCents, 515000 - 30000 - 20000)
})

test("a lower rate on a card you keep has no fee", () => {
  const offer = RateOffer.best(textbook(), { kind: "lower", rate: 12 })

  assert.equal(offer.fee, 0)
  assert.equal(offer.after.totalInterest, planFor([card({ name: "A", balance: 5000, apr: 12, minimumPayment: 200 })], 200).totalInterest)
  assert.equal(offer.verdict, "yes")
})

test("a lower rate can last only a while", () => {
  const forGood = RateOffer.best(textbook(), { kind: "lower", rate: 9 })
  const forAYear = RateOffer.best(textbook(), { kind: "lower", rate: 9, months: 12 })

  assert.ok(forAYear.saved > 0 && forAYear.saved < forGood.saved)
  assert.ok(forAYear.leftWhenItEnds > 0)
})

test("a higher rate is never a good idea", () => {
  assert.equal(RateOffer.best(textbook(), { kind: "lower", rate: 25 }).verdict, "no")
})

test("says so when the money can't cover the new card's minimum", () => {
  const cards = [card({ name: "A", balance: 5000, apr: 24, minimumPayment: 100 })]
  const offer = RateOffer.best(planFor(cards, 100), { ...transfer, minimumPayment: 180 })

  assert.equal(offer.verdict, "unaffordable")
  assert.equal(offer.minimums, 180)
  assert.equal(offer.leastMoney, 100)
})

test("an offer can turn around cards that would never get paid off", () => {
  const plan = planFor([card({ name: "A", balance: 9000, apr: 29.99, minimumPayment: 200 })], 200)
  assert.equal(plan.paysOff, false)
  assert.equal(RateOffer.best(plan, { kind: "lower", rate: 12 }).verdict, "yes")
  assert.equal(RateOffer.best(plan, { kind: "lower", rate: 28 }).verdict, "never")
})

test("trying an offer changes nothing you've saved", () => {
  const saved = new Map()
  const ledger = new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
  ledger.save("cards", { name: "Visa <b>", balance: 5000, apr: 24.99, minimumPayment: 120 })
  ledger.save("cards", { name: "Store", balance: 700, apr: 29.99, minimumPayment: 30 })
  ledger.update({ debtPayment: 400 })
  const [before, stored] = [ledger.export(), [...saved.values()][0]]

  const answer = String(renderRateOffer(ledger, { ...transfer, cardId: "" }))
  renderRateOffer(ledger, { kind: "lower", lowerRate: 12, lowerMonths: null, cardId: ledger.all("cards")[1].id })

  assert.match(answer, /Yes, it could save you about \$/)
  assert.match(answer, /Visa &lt;b&gt;/)
  assert.equal(ledger.export(), before)
  assert.equal([...saved.values()][0], stored)
})
