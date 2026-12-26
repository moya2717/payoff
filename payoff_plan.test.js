import { test } from "node:test"
import assert from "node:assert/strict"
import { PayoffPlan, minimumCentsFor } from "./payoff_plan.js"

const JAN = new Date(2027, 0, 1)
const card = (attributes) => ({ id: attributes.name, apr: 0, minimumPayment: 25, ...attributes })
const paymentTo = (plan, id) => plan.thisMonth.find(p => p.card.id === id).amount

test("pays off an interest-free card in balance / payment months", () => {
  const plan = new PayoffPlan({ cards: [card({ name: "A", balance: 1000, minimumPayment: 100 })], monthlyPayment: 100, startOn: JAN })

  assert.equal(plan.monthsToFreedom, 10)
  assert.equal(plan.totalInterest, 0)
  assert.equal(plan.months.reduce((sum, { paidCents }) => sum + paidCents, 0), 100000)
  assert.deepEqual(plan.debtFreeOn, new Date(2027, 9, 1))
})

test("matches the textbook amortization for a single card", () => {
  // $5,000 at 18% APR, $200/month, paid at the start of each cycle.
  const plan = new PayoffPlan({ cards: [card({ name: "A", balance: 5000, apr: 18, minimumPayment: 200 })], monthlyPayment: 200, startOn: JAN })

  assert.equal(plan.monthsToFreedom, 31)
  assert.equal(plan.totalInterest, 1195.06)
})

const cards = [
  card({ name: "Big & pricey", balance: 6000, apr: 27.99, minimumPayment: 150 }),
  card({ name: "Small & cheap", balance: 800, apr: 12.5, minimumPayment: 30 }),
  card({ name: "Middle", balance: 3000, apr: 19.99, minimumPayment: 75 })
]

test("avalanche sends every extra dollar to the highest APR", () => {
  const plan = new PayoffPlan({ cards, monthlyPayment: 755, strategy: "avalanche", startOn: JAN })

  assert.equal(paymentTo(plan, "Big & pricey"), 150 + 500)
  assert.equal(paymentTo(plan, "Small & cheap"), 30)
  assert.equal(paymentTo(plan, "Middle"), 75)
})

test("snowball sends every extra dollar to the smallest balance", () => {
  const plan = new PayoffPlan({ cards, monthlyPayment: 755, strategy: "snowball", startOn: JAN })

  assert.equal(paymentTo(plan, "Small & cheap"), 30 + 500)
  assert.equal(paymentTo(plan, "Big & pricey"), 150)
})

test("avalanche never costs more interest than snowball", () => {
  const avalanche = new PayoffPlan({ cards, monthlyPayment: 755, strategy: "avalanche", startOn: JAN })
  const snowball = new PayoffPlan({ cards, monthlyPayment: 755, strategy: "snowball", startOn: JAN })

  assert.ok(avalanche.totalInterest < snowball.totalInterest)
  assert.ok(snowball.payoffMonthFor("Small & cheap") < avalanche.payoffMonthFor("Small & cheap"))
})

test("a paid-off card's money rolls into the next card", () => {
  const plan = new PayoffPlan({
    cards: [card({ name: "A", balance: 100, minimumPayment: 100 }), card({ name: "B", balance: 1000, minimumPayment: 50 })],
    monthlyPayment: 150, startOn: JAN
  })

  assert.equal(plan.payoffMonthFor("A"), 0)
  assert.equal(plan.months[1].payments.find(p => p.card.id === "B").amount, 150)
})

test("splits extra money across cards when the top card is paid off mid-month", () => {
  const plan = new PayoffPlan({
    cards: [card({ name: "A", balance: 200, apr: 30, minimumPayment: 25 }), card({ name: "B", balance: 1000, apr: 10, minimumPayment: 25 })],
    monthlyPayment: 500, startOn: JAN
  })

  assert.equal(paymentTo(plan, "A"), 200)
  assert.equal(paymentTo(plan, "B"), 300)
})

test("flags a shortfall when the budget can't cover minimums, and pays minimums anyway", () => {
  const plan = new PayoffPlan({ cards, monthlyPayment: 200, startOn: JAN })

  assert.equal(plan.shortfall, 55)
  assert.equal(plan.monthlyPayment, 255)
})

test("leaves a 0% promo card at its minimum until the promo ends", () => {
  const promo = card({ name: "Promo", balance: 4000, apr: 29.99, promoApr: 0, promoEndsOn: "2027-07-01", minimumPayment: 40 })
  const regular = card({ name: "Regular", balance: 2000, apr: 22, minimumPayment: 50 })
  const plan = new PayoffPlan({ cards: [promo, regular], monthlyPayment: 400, startOn: JAN })

  assert.equal(paymentTo(plan, "Promo"), 40)
  assert.equal(paymentTo(plan, "Regular"), 360)

  const [warning] = plan.promoWarnings
  assert.equal(warning.card.id, "Promo")
  assert.ok(warning.remaining > 3000)
})

test("no promo warning when the promo card is cleared in time", () => {
  const promo = card({ name: "Promo", balance: 1000, apr: 29.99, promoApr: 0, promoEndsOn: "2027-12-01", minimumPayment: 40 })
  const plan = new PayoffPlan({ cards: [promo], monthlyPayment: 500, startOn: JAN })

  assert.deepEqual(plan.promoWarnings, [])
})

test("minimums-only plans report when the debt never gets paid off", () => {
  const plan = new PayoffPlan({ cards: [card({ name: "A", balance: 10000, apr: 29.99, minimumPayment: 100 })], monthlyPayment: 0, rollover: false, startOn: JAN })

  assert.equal(plan.paysOff, false)
  assert.equal(plan.debtFreeOn, null)
})

test("estimates a minimum payment when none is entered", () => {
  assert.equal(minimumCentsFor({ balance: 1000, apr: 0 }), 2500)
  assert.equal(minimumCentsFor({ balance: 10000, apr: 24 }), 10000 + 20000)
  assert.equal(minimumCentsFor({ balance: 10, apr: 0 }), 1000)
})

test("ignores cards that are already paid off", () => {
  const plan = new PayoffPlan({ cards: [card({ name: "Zero", balance: 0 })], monthlyPayment: 100, startOn: JAN })

  assert.equal(plan.monthsToFreedom, 0)
  assert.deepEqual(plan.thisMonth, [])
})

test("a windfall lands in its month and goes to the focus card", () => {
  const plan = new PayoffPlan({
    cards: [card({ name: "A", balance: 3000, apr: 25, minimumPayment: 50 }), card({ name: "B", balance: 3000, apr: 10, minimumPayment: 50 })],
    monthlyPayment: 300, startOn: JAN,
    extras: [{ on: new Date(2027, 2, 1), amount: 1000 }, { on: new Date(2026, 5, 1), amount: 9999 }]
  })

  assert.equal(plan.months[0].paidCents, 30000)
  assert.equal(plan.months[2].paidCents, 130000)
  assert.equal(plan.months[2].payments.find(p => p.card.id === "A").amount, 1250)
  assert.equal(plan.focusIn(2).id, "A")
})

test("new charges slow the payoff, and stop counting once you're debt-free", () => {
  const cards = [card({ name: "A", balance: 2000, apr: 20, minimumPayment: 50 })]
  const clean = new PayoffPlan({ cards, monthlyPayment: 400, startOn: JAN })
  const charging = new PayoffPlan({ cards: [{ ...cards[0], monthlyCharges: 150 }], monthlyPayment: 400, startOn: JAN })

  assert.equal(charging.chargesTotal, 150)
  assert.ok(charging.paysOff)
  assert.ok(charging.monthsToFreedom > clean.monthsToFreedom)
  assert.ok(charging.totalInterest > clean.totalInterest)
  assert.equal(new PayoffPlan({ cards: [{ ...cards[0], monthlyCharges: 150 }], monthlyPayment: 400, startOn: JAN, charges: false }).monthsToFreedom, clean.monthsToFreedom)
})

test("charging more than you pay means you never get out", () => {
  const plan = new PayoffPlan({ cards: [card({ name: "A", balance: 2000, apr: 20, minimumPayment: 50, monthlyCharges: 500 })], monthlyPayment: 400, startOn: JAN })

  assert.equal(plan.paysOff, false)
})

test("the focus is the card first in line, even when the next one gets more", () => {
  const plan = new PayoffPlan({
    cards: [card({ name: "Hot", balance: 200, apr: 30, minimumPayment: 25 }), card({ name: "Cool", balance: 3000, apr: 12, minimumPayment: 60 })],
    monthlyPayment: 800, startOn: JAN
  })

  assert.equal(plan.focusIn(0).id, "Hot")
  assert.deepEqual(plan.months[0].extras.map(({ card, amount }) => [card.id, amount]), [["Hot", 175], ["Cool", 540]])
})

test("a windfall you've already sent isn't asked for again", () => {
  const cards = [card({ name: "A", balance: 9000, apr: 24, minimumPayment: 200 })]
  const extras = [{ on: JAN, amount: 2000 }]
  const plan = new PayoffPlan({ cards, monthlyPayment: 500, startOn: JAN, extras, paidNow: 2500, minimumsLeft: { A: 0 } })

  assert.equal(plan.months[0].paidCents, 0)
})

test("a minimum you've paid part of still owes the rest", () => {
  const plan = new PayoffPlan({ cards, monthlyPayment: 755, startOn: JAN, paidNow: 20, minimumsLeft: { "Middle": 55 } })

  assert.equal(paymentTo(plan, "Middle"), 55)
  assert.equal(plan.months[0].paidCents, 73500)
})
