import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { renderToday } from "./today.js"
import { renderPlan } from "./plan.js"
import { isoDate } from "./pay_schedule.js"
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
  const ledger = ledgerWith({ cards: [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90 }] })
  const today = String(renderToday(ledger))

  assert.match(today, /first in line, but there&#39;s no extra money/)
  assert.doesNotMatch(today, /higher-priority cards/)
  assert.doesNotMatch(String(renderPlan(ledger)), /This plan saves you/) // it is the minimums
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

const todayWith = (bills = []) => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2027-02-10T12:00:00") })
  try {
    return String(renderToday(ledgerWith({
      cards: [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 5, lastPaymentAmount: 90, lastPaymentOn: "2027-01-04" }],
      incomes: [{ id: "i", name: "Job", frequency: "biweekly", paycheck: 1500, payday: "2027-02-05" }],
      accounts: { checking: 1000, savings: null },
      typedAt: { checking: new Date(2027, 1, 4).getTime() },
      bills
    })))
  } finally { mock.timers.reset() }
}

const assertInOrder = (page, texts) => {
  const places = texts.map(text => page.indexOf(text))
  assert.ok(places.every(place => place >= 0), `missing one of ${texts}`)
  assert.deepEqual(places, [...places].sort((a, b) => a - b))
}

test("today says what to do in one place: warnings, the date, the forecast, what's safe to spend, then this paycheck", () => {
  assertInOrder(todayWith(), ["payment was missed", "Debt-free by", "Money forecast", "Safe to spend", "This paycheck", "Pay this first"])
})

test("running out moves the forecast above the date, and shows it once", () => {
  const today = todayWith([{ id: "r", name: "Rent", amount: 3000, dueDay: 12 }])

  assertInOrder(today, ["payment was missed", "Checking runs out", "Debt-free by", "Safe to spend"])
  assert.equal(today.split("Money forecast").length, 2)
})

test("the monthly amounts show once: on Today until paydays are known, then on Plan", () => {
  const cards = [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90 }]
  const undated = ledgerWith({ cards, incomes: [{ id: "i", name: "Job", frequency: "biweekly", paycheck: 1500 }] })
  const dated = ledgerWith({ cards, incomes: [{ id: "i", name: "Job", frequency: "biweekly", paycheck: 1500, payday: isoDate(new Date()) }] })
  const shows = view => /Pay this month/.test(view)

  assert.deepEqual([shows(renderToday(undated)), shows(renderPlan(undated))], [true, false])
  assert.deepEqual([shows(renderToday(dated)), shows(renderPlan(dated))], [false, true])
  assert.match(String(renderToday(undated)), /When does everyone get paid/)
})

test("today makes sense before there are cards, and after they're gone", () => {
  assert.match(String(renderToday(ledgerWith({ cards: [] }))), /Let&#39;s build your payoff plan/)
  assert.match(String(renderToday(ledgerWith({ cards: [{ name: "Visa", balance: 0, apr: 24 }] }))), /You&#39;re debt-free!/)
})
