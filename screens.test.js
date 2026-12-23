import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { renderPlan } from "./plan.js"
import { renderSavingsWhatIf } from "./budget.js"
import { buildCalendar } from "./calendar.js"

// What the screens say has to agree with the math behind them.

const ledgerWith = ({ cards, ...settings }) => {
  const saved = new Map()
  const ledger = new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
  cards.forEach(card => ledger.save("cards", card))
  ledger.update(settings)
  return ledger
}

test("a card with nothing ahead of it isn't told to wait its turn", () => {
  const plan = String(renderPlan(ledgerWith({ cards: [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90 }] })))

  assert.match(plan, /first in line, but there&#39;s no extra money/)
  assert.doesNotMatch(plan, /higher-priority cards/)
  assert.doesNotMatch(plan, /This plan saves you/) // it is the minimums
})

test("saving less is never credited with interest savings on cards that never get paid off", () => {
  const ledger = ledgerWith({ cards: [{ name: "Visa", balance: 9000, apr: 29.99, minimumPayment: 150 }], debtPayment: 150, savings: [{ id: "s", name: "Fund", amount: 100 }] })

  assert.match(String(renderSavingsWhatIf(ledger, 80)), /wouldn&#39;t get paid off/)
  assert.match(String(renderSavingsWhatIf(ledger, 0)), /get you out by/)
  assert.doesNotMatch(String(renderSavingsWhatIf(ledger, 0)), /saves \$/)
})

test("a reminder doesn't call a payment the minimum when it's more", () => {
  const ledger = ledgerWith({ debtPayment: 900, cards: [
    { name: "Hot", balance: 200, apr: 30, minimumPayment: 25, dueDay: 28 },
    { name: "Cool", balance: 3000, apr: 12, minimumPayment: 60, dueDay: 28 }
  ] })
  const calendar = buildCalendar(ledger, { from: new Date(new Date().getFullYear(), new Date().getMonth(), 1) }).replace(/\r\n /g, "")
  const cool = calendar.split("BEGIN:VEVENT").find(event => event.includes("Pay Cool"))

  assert.match(cool, /extra money left after your focus card/)
})
