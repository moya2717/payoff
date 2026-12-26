import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { MoneyWeather } from "./money_weather.js"
import { weatherPanel, stormAlert } from "./weather.js"

// Paid $1,900 on Jan 1 and Jan 15. Rent is due the 5th, the car on the 12th.
const NOW = new Date(2027, 0, 4, 12)

const household = ({ checking = null, savings = null, ...changes } = {}, now = NOW) => {
  mock.timers.reset()
  mock.timers.enable({ apis: ["Date"], now })
  const saved = new Map()
  const ledger = new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
  ledger.update({
    incomes: [{ id: "me", name: "Me", frequency: "biweekly", paycheck: 1900, payday: "2027-01-01" }],
    bills: [{ id: "rent", name: "Rent", amount: 1150, dueDay: 5 }, { id: "car", name: "Car", amount: 240, dueDay: 12 }],
    spending: [{ id: "all", name: "Everyday", amount: 730 }], // $24 a day
    ...changes
  })
  if (checking !== null) ledger.checkIn({ accounts: { checking, savings } })
  return ledger
}

const balanceOn = (weather, day) => weather.days.find(({ on }) => on.getDate() === day).balance

test.afterEach(() => mock.timers.reset())

test("bills leave on their due dates, and everyday spending goes out evenly from tomorrow", () => {
  const weather = new MoneyWeather(household({ checking: 2000 }))

  assert.equal(weather.days.length, 14)
  assert.equal(balanceOn(weather, 4), 2000)
  assert.equal(balanceOn(weather, 5), 2000 - 1150 - 24)
  assert.equal(balanceOn(weather, 11), 2000 - 1150 - 24 * 7)
  assert.equal(balanceOn(weather, 12), 2000 - 1150 - 240 - 24 * 8)
  assert.equal(balanceOn(weather, 15), 2000 - 1150 - 240 - 24 * 11 + 1900)
})

test("a storm names the day, the bills behind it, and how short you'd be", () => {
  const { storm } = new MoneyWeather(household({ checking: 1400 }))

  assert.equal(storm.on.getDate(), 12) // $58 short
  assert.equal(storm.short, 1150 + 240 + 24 * 10 - 1400) // by the 14th
  assert.deepEqual(storm.causes.map(({ name }) => name), ["Rent", "Car"])
  assert.equal(storm.payday.getDate(), 15)
})

test("clearing a storm starts with extra card payments, then savings", () => {
  const ledger = household({ checking: 1400, savings: 50, cards: [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 20, dueDay: 28 }] })
  const { storm } = new MoneyWeather(ledger)

  assert.equal(storm.fixes[0].type, "extra")
  assert.deepEqual(storm.fixes[0].cards, ["Visa"])
  assert.equal(Math.round(storm.fixes.reduce((sum, { amount }) => sum + amount, 0) + storm.stillShort), Math.round(storm.short))

  const broke = new MoneyWeather(household({ checking: 1400, savings: 50 })).storm
  assert.deepEqual(broke.fixes.map(({ type, amount }) => [type, amount]), [["saved", 50]])
  assert.equal(broke.stillShort, broke.short - 50)
})

test("what's checked off is already in the balance, so it isn't counted again", () => {
  const ledger = household({ checking: 2000 })
  const rent = ledger.checklist(ledger.currentCheck()).find(({ name }) => name === "Rent")
  ledger.markDone(rent)

  const weather = new MoneyWeather(ledger)
  assert.equal(balanceOn(weather, 4), 850)
  assert.equal(balanceOn(weather, 5), 850 - 24)
  assert.equal(weather.moves.filter(({ name }) => name === "Rent").length, 0)
})

test("it agrees with safe to spend on the eve of payday", () => {
  const ledger = household({ checking: 2600, savings: 100, cards: [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 90, dueDay: 8 }] })
  const { amount, check } = ledger.safeToSpend()

  assert.equal(balanceOn(new MoneyWeather(ledger), 14), amount + check.reserve - 24 * 10)
})

test("closet money on its way to a card isn't counted as yours", () => {
  const cards = [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 90, dueDay: 28 }]
  const closet = [{ id: "coat", name: "Coat", price: 80, soldFor: 80, soldOn: "2027-01-02", kept: "" }]
  const ledger = household({ checking: 2600, cards, closet })
  const { amount, fromCloset, check } = ledger.safeToSpend()
  const weather = new MoneyWeather(ledger)

  assert.equal(fromCloset, 80)
  assert.equal(weather.days[0].moves[0].name, "Closet sales to Visa")
  assert.equal(balanceOn(weather, 14), Math.round((amount + check.reserve - 24 * 10) * 100) / 100)
})

test("a paycheck that landed but isn't ticked off still counts, once", () => {
  const ledger = household({ checking: 300 }, new Date(2026, 11, 30, 12)) // checked in before payday
  mock.timers.setTime(NOW.getTime())
  const weather = new MoneyWeather(ledger)

  assert.equal(balanceOn(weather, 4), 300 + 1900)
  assert.equal(weather.unticked.payday.getDate(), 1)
  assert.match(String(weatherPanel(ledger)), /isn't ticked off yet/)

  ledger.markDone(ledger.receiptFor(ledger.currentCheck()))
  assert.equal(balanceOn(new MoneyWeather(ledger), 4), 300 + 1900)
})

test("a missed payment that shows on two checks is only paid once", () => {
  const ledger = household({
    checking: 3000,
    incomes: [{ id: "me", name: "Me", frequency: "biweekly", paycheck: 1900, payday: "2026-12-25" }],
    cards: [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 90, dueDay: 28, lastPaymentOn: "2026-11-20", lastPaymentAmount: 90 }]
  })

  assert.equal(new MoneyWeather(ledger).moves.filter(({ type }) => type === "pastdue").length, 1)
})

test("without a balance it shows what's due and promises nothing", () => {
  const ledger = household()
  const weather = new MoneyWeather(ledger)
  const panel = String(weatherPanel(ledger))

  assert.equal(weather.storm, null)
  assert.equal(weather.dueBeforePayday.total, 1390)
  assert.match(panel, /\$1,390 goes out before Jan 15/)
  assert.doesNotMatch(panel, /☀️|⛈️/)
  assert.equal(String(stormAlert(ledger)), "")
})

test("without a payday there's no forecast to make", () => {
  const ledger = household({ checking: 500, incomes: [{ id: "me", name: "Me", frequency: "biweekly", paycheck: 1900, payday: "" }] })

  assert.equal(String(weatherPanel(ledger)), "")
  assert.equal(String(stormAlert(ledger)), "")
})

test("an old balance says so", () => {
  const ledger = household({ checking: 2000 }, new Date(2026, 11, 20, 12))
  mock.timers.setTime(NOW.getTime())

  assert.match(String(weatherPanel(ledger)), /15 days ago/)
})
