import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { CheckIn } from "./check_in.js"
import { MoneyForecast } from "./money_forecast.js"

// Paid $2,000 on Jan 1 and Jan 15. Rent's due the 5th, the car the 12th, the Visa minimum
// the 8th. Everyday spending is $20 a day. Balances were last typed on Jan 1.
const goTo = day => mock.timers.setTime(new Date(2027, 0, day, 12).getTime())

const household = ({ checking = 2500, savings = null, bills, cards } = {}) => {
  mock.timers.reset()
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 1, 12) })
  const saved = new Map()
  const ledger = new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
  ledger.update({
    incomes: [{ id: "me", name: "Me", frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" }],
    bills: bills ?? [{ id: "rent", name: "Rent", amount: 1000, dueDay: 5 }, { id: "car", name: "Car", amount: 240, dueDay: 12 }],
    spending: [{ id: "all", name: "Everyday", amount: 7300 / 12 }]
  })
  for (const card of cards ?? [{ name: "Visa", balance: 3650, apr: 20, minimumPayment: 90, dueDay: 8, lastPaymentOn: "2026-12-07", lastPaymentAmount: 90 }]) ledger.save("cards", card)
  ledger.checkIn({ accounts: { checking, savings } })
  return ledger
}

const visaOf = ledger => ledger.all("cards")[0]
const paidNames = ledger => ledger.data.payments.filter(({ type }) => type !== "paycheck").map(({ name }) => name).sort()
const stretch = (ledger, account = "checking") => ledger.data.stretches.filter(stretch => stretch.account === account).at(-1)

test.afterEach(() => mock.timers.reset())

test("everyday spending is whatever's missing, with nothing logged", () => {
  const ledger = household()
  goTo(4)
  ledger.checkIn({ accounts: { checking: 2425 } })

  assert.deepEqual(stretch(ledger), { account: "checking", spent: 75, expected: 60, from: "2027-01-01", on: "2027-01-04" })
})

test("a bill you never checked off is found in the balance, checked off, and not called spending", () => {
  const ledger = household()
  goTo(6)
  ledger.checkIn({ accounts: { checking: 2500 - 1000 - 110 } })

  assert.deepEqual(paidNames(ledger), ["Rent"])
  assert.equal(ledger.data.payments.find(({ name }) => name === "Rent").on, "2027-01-05")
  assert.equal(stretch(ledger).spent, 110)
  assert.equal(ledger.data.accounts.checking, 1390) // what you typed, not that minus rent
})

test("a bill that hasn't gone out stays on the list", () => {
  const ledger = household()
  goTo(6)
  ledger.checkIn({ accounts: { checking: 2400 } })

  assert.deepEqual(paidNames(ledger), [])
  assert.equal(stretch(ledger).spent, 100)
})

test("your word beats the guess", () => {
  const ledger = household()
  goTo(6)
  ledger.checkIn({ accounts: { checking: 1390 }, done: [] })

  assert.deepEqual(paidNames(ledger), [])
  assert.equal(stretch(ledger).spent, 1110)
})

test("bills and payments you did check off aren't counted twice", () => {
  const ledger = household()
  goTo(6)
  ledger.markDone(ledger.checklist(ledger.currentCheck()).find(({ name }) => name === "Rent"))
  ledger.checkIn({ accounts: { checking: 1390 } })

  assert.equal(stretch(ledger).spent, 110)
})

test("a card that fell shows its payment, and one that rose shows new charges", () => {
  const ledger = household()
  const visa = visaOf(ledger)
  goTo(11) // ten days of interest on $3,650 at 20% is $20
  ledger.checkIn({ accounts: { checking: 2500 - 1000 - 90 - 200 }, balances: { [visa.id]: 3650 + 20 - 90 + 35 } })

  assert.deepEqual(paidNames(ledger), ["Rent", "Visa minimum"])
  assert.equal(stretch(ledger).spent, 200)
  assert.equal(stretch(ledger, visa.id).spent, 35)
  assert.equal(visa.balance, 3615)
  assert.equal(ledger.statusFor(visa).state, "due") // not late: next month's is the one coming up
})

test("a payment of your own choosing isn't called spending either", () => {
  const ledger = household()
  const visa = visaOf(ledger)
  goTo(4)
  ledger.checkIn({ accounts: { checking: 2500 - 150 - 60 }, balances: { [visa.id]: 3650 - 150 } })

  assert.equal(stretch(ledger).spent, 60)
  assert.equal(stretch(ledger, visa.id), undefined) // new charges could be hiding behind it
})

test("moving money to savings, or back, isn't spending", () => {
  const ledger = household({ savings: 500 })
  goTo(4)
  ledger.checkIn({ accounts: { checking: 2500 - 300 - 60, savings: 800 } })
  assert.equal(stretch(ledger).spent, 60)

  goTo(5)
  ledger.checkIn({ accounts: { checking: 2140 + 200 - 20, savings: 600 }, done: [] })
  assert.equal(stretch(ledger).spent, 20)
})

test("typing only a card finds its payment, and takes it out of checking", () => {
  const ledger = household()
  const visa = visaOf(ledger)
  goTo(9)
  ledger.checkIn({ balances: { [visa.id]: 3580 }, accounts: { checking: 2500 } })

  assert.deepEqual(paidNames(ledger), ["Visa minimum"])
  assert.equal(ledger.data.accounts.checking, 2410)
  assert.equal(ledger.data.stretches.some(({ account }) => account === "checking"), false)
})

test("a balance you left alone isn't news", () => {
  const ledger = household()
  goTo(8)
  ledger.checkIn({ accounts: { checking: 2500, savings: null }, balances: { [visaOf(ledger).id]: 3650 } })

  assert.deepEqual(ledger.data.stretches, [])
  assert.deepEqual(ledger.typedOn("checking"), new Date(2027, 0, 1))
})

test("a paycheck that landed is counted without a tick", () => {
  const ledger = household()
  goTo(16)
  ledger.checkIn({ accounts: { checking: 2500 - 1000 - 240 - 90 + 2000 - 280 } })

  assert.ok(ledger.payment("paycheck:2027-01-15"))
  assert.equal(stretch(ledger).spent, 280)
  assert.equal(ledger.data.accounts.checking, 2890)
})

test("on payday, a balance from before the paycheck lands doesn't look like a spree", () => {
  const ledger = household()
  goTo(15)
  ledger.checkIn({ accounts: { checking: 2500 - 1000 - 240 - 90 - 260 } })

  assert.equal(ledger.payment("paycheck:2027-01-15"), undefined)
  assert.equal(stretch(ledger).spent, 260)
})

test("typing a balance twice in a day keeps the second", () => {
  const ledger = household()
  goTo(4)
  ledger.checkIn({ accounts: { checking: 2404 } }) // two digits swapped
  ledger.checkIn({ accounts: { checking: 2440 } })

  assert.equal(ledger.data.stretches.length, 1)
  assert.equal(stretch(ledger).spent, 60)
})

test("an expense you log from checking isn't everyday spending", () => {
  const ledger = household()
  const running = ledger.save("assets", { name: "Running", category: "hobby" })
  goTo(4)
  ledger.save("upkeep", { assetId: running.id, date: "2027-01-03", name: "Half marathon", type: "race", amount: 85, paidFrom: "checking" })
  ledger.checkIn({ accounts: { checking: 2500 - 85 - 60 } })

  assert.equal(stretch(ledger).spent, 60)
})

test("closet money that landed isn't mistaken for spending less", () => {
  const ledger = household()
  ledger.save("closet", { name: "Coat", soldFor: 80, soldOn: "2027-01-02", kept: "" })
  goTo(4)
  ledger.checkIn({ accounts: { checking: 2500 + 80 - 60 } })

  assert.equal(stretch(ledger).spent, 60)
})

test("months between check-ins are too long to learn from", () => {
  const ledger = household()
  mock.timers.setTime(new Date(2027, 3, 1, 12).getTime())
  ledger.checkIn({ accounts: { checking: 900 } })

  assert.deepEqual(ledger.data.stretches, [])
})

test("typing only your bank balances still leaves the cards due for a check-in, and their expenses alone", () => {
  const ledger = household()
  const visa = visaOf(ledger)
  const civic = ledger.save("assets", { name: "Civic", category: "vehicle" })
  goTo(10)
  ledger.checkIn({ accounts: { checking: 1300 }, done: [] })
  assert.equal(ledger.daysSinceCheckIn(), 9)

  ledger.save("upkeep", { assetId: civic.id, date: "2027-01-07", name: "Oil", amount: 60, paidFrom: `card:${visa.id}` })
  assert.equal(visa.balance, 3710) // the card hasn't been typed since
  ledger.save("upkeep", { assetId: civic.id, date: "2027-01-07", name: "Wipers", amount: 30, paidFrom: "checking" })
  assert.equal(ledger.data.accounts.checking, 1300) // checking has
})

test("a balance edited on the card itself counts too", () => {
  const ledger = household()
  const visa = visaOf(ledger)
  goTo(11)
  ledger.save("cards", { id: visa.id, balance: 3650 + 20 + 140 })

  assert.equal(stretch(ledger, visa.id).spent, 140)
  assert.equal(ledger.chargesPace(visa).perDay, 14)
})

test("nothing is saved until you save it", () => {
  const ledger = household()
  goTo(6)
  const before = ledger.export()
  const { likely } = new CheckIn(ledger, { accounts: { checking: 1390 } })

  assert.deepEqual(likely, ["bill:rent:2027-01-05"])
  assert.equal(ledger.export(), before)
})

test("data from before balances had dates of their own still loads, and learns from there", () => {
  const ledger = household()
  const { typedAt, stretches, ...old } = JSON.parse(ledger.export())
  ledger.import(JSON.stringify({ ...old, checkInAt: new Date(2027, 0, 1, 12).getTime() }))
  assert.deepEqual(ledger.typedOn("checking"), new Date(2027, 0, 1))
  assert.deepEqual(ledger.typedOn(visaOf(ledger).id), new Date(2027, 0, 1))

  goTo(4)
  ledger.checkIn({ accounts: { checking: 2440 } })
  assert.equal(stretch(ledger).spent, 60)
})

test("money set aside for a race isn't spending, or a way to cover a short week", () => {
  const ledger = household({ checking: 2500, savings: 0 })
  ledger.save("races", { name: "Spring 10K", cost: 60, on: "2027-01-14" })
  const setAside = ledger.checklist(ledger.currentCheck()).find(({ name }) => name === "Set aside for Spring 10K")
  ledger.markDone(setAside)
  goTo(4)
  ledger.checkIn({ accounts: { checking: 2500 - 60 - 60, savings: 60 } })
  assert.equal(stretch(ledger).spent, 60)

  goTo(5)
  ledger.checkIn({ accounts: { checking: 900, savings: 60 }, done: [] })
  const { shortfall } = new MoneyForecast(ledger)
  assert.ok(shortfall)
  assert.equal(shortfall.fixes.some(({ type }) => type === "saved"), false)
})

test("a payment that looks missed comes up as the minimum it was, until you've caught up", () => {
  const ledger = household()
  goTo(10)
  const cardSteps = () => new CheckIn(ledger).steps.filter(({ type }) => ["card", "pastdue"].includes(type)).map(({ name, owed }) => [name, owed])
  assert.deepEqual(cardSteps(), [["Visa minimum", 90]])

  ledger.markDone(ledger.checklist(ledger.currentCheck()).find(({ type }) => type === "pastdue"))
  assert.deepEqual(cardSteps(), [])
})
