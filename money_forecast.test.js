import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { MoneyForecast } from "./money_forecast.js"
import { forecastPanel } from "./forecast.js"
import { renderToday } from "./today.js"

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

const balanceOn = (forecast, day) => forecast.days.find(({ on }) => on.getDate() === day).balance

test.afterEach(() => mock.timers.reset())

test("bills leave on their due dates, and everyday spending goes out evenly from tomorrow", () => {
  const forecast = new MoneyForecast(household({ checking: 2000 }))

  assert.equal(forecast.days.length, 14)
  assert.equal(balanceOn(forecast, 4), 2000)
  assert.equal(balanceOn(forecast, 5), 2000 - 1150 - 24)
  assert.equal(balanceOn(forecast, 11), 2000 - 1150 - 24 * 7)
  assert.equal(balanceOn(forecast, 12), 2000 - 1150 - 240 - 24 * 8)
  assert.equal(balanceOn(forecast, 15), 2000 - 1150 - 240 - 24 * 11 + 1900)
})

test("running out names the day, the bills behind it, and how short you'd be", () => {
  const { shortfall } = new MoneyForecast(household({ checking: 1400 }))

  assert.equal(shortfall.on.getDate(), 12) // $58 short
  assert.equal(shortfall.short, 1150 + 240 + 24 * 10 - 1400) // by the 14th
  assert.deepEqual(shortfall.causes.map(({ name }) => name), ["Rent", "Car"])
  assert.equal(shortfall.payday.getDate(), 15)
})

test("covering it starts with extra card payments, then savings", () => {
  const ledger = household({ checking: 1400, savings: 50, cards: [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 20, dueDay: 28 }] })
  const { shortfall } = new MoneyForecast(ledger)

  assert.equal(shortfall.fixes[0].type, "extra")
  assert.deepEqual(shortfall.fixes[0].cards, ["Visa"])
  assert.equal(Math.round(shortfall.fixes.reduce((sum, { amount }) => sum + amount, 0) + shortfall.stillShort), Math.round(shortfall.short))

  const broke = new MoneyForecast(household({ checking: 1400, savings: 50 })).shortfall
  assert.deepEqual(broke.fixes.map(({ type, amount }) => [type, amount]), [["saved", 50]])
  assert.equal(broke.stillShort, broke.short - 50)
})

test("what's checked off is already in the balance, so it isn't counted again", () => {
  const ledger = household({ checking: 2000 })
  const rent = ledger.checklist(ledger.currentCheck()).find(({ name }) => name === "Rent")
  ledger.markDone(rent)

  const forecast = new MoneyForecast(ledger)
  assert.equal(balanceOn(forecast, 4), 850)
  assert.equal(balanceOn(forecast, 5), 850 - 24)
  assert.equal(forecast.moves.filter(({ name }) => name === "Rent").length, 0)
})

test("it agrees with safe to spend on the eve of payday", () => {
  const ledger = household({ checking: 2600, savings: 100, cards: [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 90, dueDay: 8 }] })
  const { amount, check } = ledger.safeToSpend()

  assert.equal(balanceOn(new MoneyForecast(ledger), 14), amount + check.reserve - 24 * 10)
})

test("closet money on its way to a card isn't counted as yours", () => {
  const cards = [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 90, dueDay: 28 }]
  const closet = [{ id: "coat", name: "Coat", price: 80, soldFor: 80, soldOn: "2027-01-02", kept: "" }]
  const ledger = household({ checking: 2600, cards, closet })
  const { amount, fromCloset, check } = ledger.safeToSpend()
  const forecast = new MoneyForecast(ledger)

  assert.equal(fromCloset, 80)
  assert.equal(forecast.days[0].moves[0].name, "Closet sales to Visa")
  assert.equal(balanceOn(forecast, 14), Math.round((amount + check.reserve - 24 * 10) * 100) / 100)
})

test("a paycheck that landed but isn't ticked off still counts, once", () => {
  const ledger = household({ checking: 300 }, new Date(2026, 11, 30, 12)) // checked in before payday
  mock.timers.setTime(NOW.getTime())
  const forecast = new MoneyForecast(ledger)

  const spentSince = 24 * 5
  assert.equal(balanceOn(forecast, 4), 300 + 1900 - spentSince)
  assert.equal(forecast.unticked.due.getDate(), 1)
  assert.match(String(forecastPanel(new MoneyForecast(ledger))), /isn't ticked off yet/)

  ledger.markDone(ledger.receiptFor(ledger.currentCheck()))
  assert.equal(balanceOn(new MoneyForecast(ledger), 4), 300 + 1900 - spentSince)
})

test("a missed payment leaves checking once, with its late fee", () => {
  const ledger = household({
    checking: 3000,
    incomes: [{ id: "me", name: "Me", frequency: "biweekly", paycheck: 1900, payday: "2026-12-25" }],
    cards: [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 90, dueDay: 28, lastPaymentOn: "2026-11-20", lastPaymentAmount: 90 }]
  })

  assert.deepEqual(new MoneyForecast(ledger).moves.filter(({ card, due }) => card === "Visa" && due < NOW).map(({ amount }) => amount), [-120])
})

test("without a balance it shows what's due and promises nothing", () => {
  const ledger = household()
  const forecast = new MoneyForecast(ledger)
  const panel = String(forecastPanel(forecast))

  assert.equal(forecast.shortfall, null)
  assert.equal(forecast.dueBeforePayday.total, 1390)
  assert.match(panel, /\$1,390 goes out before Jan 15/)
  assert.doesNotMatch(panel, /Lowest|runs out|<svg/)
})

test("without a payday there's no forecast to make", () => {
  const ledger = household({ checking: 500, incomes: [{ id: "me", name: "Me", frequency: "biweekly", paycheck: 1900, payday: "" }] })

  assert.equal(String(forecastPanel(new MoneyForecast(ledger))), "")
})

test("a balance from days ago has everyday spending since then taken off, and says so", () => {
  const ledger = household({ checking: 2000 })
  mock.timers.setTime(new Date(2027, 0, 11, 12).getTime())
  const forecast = new MoneyForecast(ledger)

  assert.equal(balanceOn(forecast, 11), 2000 - 1150 - 24 * 7) // rent's due date passed too
  assert.match(String(forecastPanel(forecast)), /\$168 is already taken off for the 7 days since you typed checking/)
})

test("it reaches the eve of the next payday, even when that's a month off", () => {
  const ledger = household({ checking: 4000, incomes: [{ id: "me", name: "Me", frequency: "monthly", paycheck: 3800, firstDay: 1 }] })
  const forecast = new MoneyForecast(ledger)

  assert.deepEqual(forecast.lastDay, new Date(2027, 0, 31))
  assert.equal(forecast.lowest.on.getDate(), 31)
})

test("an extra payment that still hasn't gone out days after payday is left out, and it says so", () => {
  const cards = [{ id: "visa", name: "Visa", balance: 5000, apr: 25, minimumPayment: 20, dueDay: 28 }]
  const ledger = household({ checking: 1800, cards })
  const extras = forecast => forecast.moves.filter(({ type, on }) => type === "extra" && on.getDate() < 15)
  assert.equal(extras(new MoneyForecast(ledger)).length, 1)

  mock.timers.setTime(new Date(2027, 0, 8, 12).getTime())
  ledger.checkIn({ accounts: { checking: 560 } }) // rent went out, the extra didn't
  const later = new MoneyForecast(ledger)
  assert.equal(extras(later).length, 0)
  assert.match(String(forecastPanel(later)), /leaves out .* extra to Visa/)
})

test("the range widens as the days go by, and running close is called close", () => {
  const forecast = new MoneyForecast(household({ checking: 1680 })) // $50 left on the eve of payday
  const [first, second, , fourth] = forecast.days

  assert.equal(first.high - first.low, 0)
  assert.ok(fourth.high - fourth.low > second.high - second.low)
  assert.equal(forecast.shortfall, null)
  assert.match(String(forecastPanel(forecast)), /Lowest: \$50 on Thu, Jan 14.*That&#39;s close/s)
})

test("a tap on a day says what moves the money, and names can't break the chart", () => {
  const panel = String(forecastPanel(new MoneyForecast(household({ checking: 2000, bills: [{ id: "x", name: `Rent "<b>"`, amount: 1150, dueDay: 5 }] }))))

  assert.match(panel, /data-detail="Tue, Jan 5: Rent &quot;&lt;b&gt;&quot; −\$1,150.00, everyday spending −\$24.00. About \$826 left/)
})

test("being overdrawn before paydays are known doesn't stop Today from opening", () => {
  const ledger = household({ checking: -40, incomes: [] })

  assert.doesNotMatch(String(renderToday(ledger)), /Money forecast/)
})
