import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { RaceFund } from "./race_fund.js"
import { renderBudget } from "./budget.js"
import { renderToday } from "./today.js"
import { buildCalendar } from "./calendar.js"

// Paid every other Friday. The check from Jan 1, 2027 is the one you're living on.
const NOW = "2027-01-04T12:00:00"
const PAYDAYS = ["2027-01-01", "2027-01-15", "2027-01-29", "2027-02-12", "2027-02-26", "2027-03-12"]

const ledgerWith = (settings = {}) => {
  const saved = new Map()
  const ledger = new Ledger({ getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) })
  ledger.save("cards", { name: "Visa", balance: 6000, apr: 24, minimumPayment: 150, dueDay: 20 })
  ledger.update({
    incomes: [{ id: "i", name: "Job", frequency: "biweekly", paycheck: 1500, payday: "2027-01-01" }],
    bills: [{ id: "r", name: "Rent", amount: 1000, dueDay: 1 }],
    accounts: { checking: 2000, savings: 1000 },
    ...settings
  })
  return ledger
}
const onDay = (now, work) => {
  mock.timers.enable({ apis: ["Date"], now: new Date(now) })
  try { return work() } finally { mock.timers.reset() }
}
const at = work => () => onDay(NOW, work)
const race = (ledger, attributes = {}) => ledger.save("races", { name: "Spring 10K", cost: 290, on: "2027-03-13", saved: null, ...attributes })
const amounts = fund => fund.shares.map(({ amount }) => amount)
const lineFor = (ledger, id, month = new Date()) => ledger.checksIn(month).flatMap(check => ledger.checklist(check)).find(step => step.refId === id && !step.payment)
const tick = (ledger, id, month) => ledger.markDone(lineFor(ledger, id, month))
const spend = (ledger, id, amount, paidFrom, date = "2027-01-04") => ledger.save("upkeep", { raceId: id, assetId: "", name: "Entry", type: "routine", amount, paidFrom, date, repeats: "once" })

test("the cost splits over the paychecks that land before the day, in whole dollars", at(() => {
  const ledger = ledgerWith()
  const fund = ledger.raceFund(race(ledger).id)

  assert.deepEqual(fund.shares.map(({ payday }) => payday), PAYDAYS)
  assert.deepEqual(amounts(fund), [49, 49, 48, 48, 48, 48])
}))

test("cents land on the last paycheck, and a payday on the day itself comes too late", at(() => {
  const ledger = ledgerWith()

  assert.deepEqual(amounts(ledger.raceFund(race(ledger, { cost: 100.5, on: "2027-01-29" }).id)), [51, 49.5])
}))

test("what you already set aside comes off first", at(() => {
  const ledger = ledgerWith()
  const fund = ledger.raceFund(race(ledger, { saved: 170 }).id)

  assert.equal(fund.toSave, 120)
  assert.deepEqual(amounts(fund), [20, 20, 20, 20, 20, 20])
}))

test("each paycheck gets its own line, and that much less goes to cards", at(() => {
  const ledger = ledgerWith()
  const month = new Date()
  const before = ledger.checksIn(month)
  const { id } = race(ledger)
  const after = ledger.checksIn(month)

  assert.deepEqual(after.map((check, i) => Math.round(before[i].forCards - check.forCards)), [49, 49, 48])
  assert.deepEqual([lineFor(ledger, id).name, lineFor(ledger, id).amount, lineFor(ledger, id).type], ["Set aside for Spring 10K", 49, "savings"])
  assert.match(String(renderToday(ledger)), /Set aside for Spring 10K/)
  assert.match(buildCalendar(ledger).replace(/\r\n /g, ""), /Set aside for Spring 10K: \$49\.00/)
}))

test("ticking it moves the money once: out of checking, into savings, and off what's left", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger)
  const safe = ledger.safeToSpend().amount
  const freedom = ledger.plan().exactMonths
  tick(ledger, id)

  assert.deepEqual(ledger.data.accounts, { checking: 1951, savings: 1049 })
  assert.equal(ledger.safeToSpend().amount, safe) // it was already spoken for
  assert.equal(ledger.plan().exactMonths, freedom)
  assert.equal(ledger.savedSoFar, 1000) // race money isn't an emergency fund
  assert.equal(ledger.raceFund(id).saved, 49)
  assert.deepEqual(amounts(ledger.raceFund(id)), [49, 48, 48, 48, 48])

  ledger.undo(`race:${id}:2027-01-01`)
  assert.deepEqual(ledger.data.accounts, { checking: 2000, savings: 1000 })
  assert.deepEqual(amounts(ledger.raceFund(id)), [49, 49, 48, 48, 48, 48])
}))

test("a paycheck you skip spreads over the ones that are left", () => {
  const ledger = onDay(NOW, ledgerWith)
  const { id } = onDay(NOW, () => race(ledger))
  onDay("2027-01-30T12:00:00", () => {
    ledger.update({})
    assert.deepEqual(amounts(ledger.raceFund(id)), [73, 73, 72, 72]) // Jan 29 on
  })
})

test("a cost that grows, or shrinks, spreads the difference too", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger)
  tick(ledger, id)
  ledger.save("races", { id, cost: 549 })
  assert.deepEqual(amounts(ledger.raceFund(id)), [100, 100, 100, 100, 100])

  ledger.save("races", { id, cost: 49 })
  assert.deepEqual(amounts(ledger.raceFund(id)), [])
}))

test("two races each get their own line, soonest first", at(() => {
  const ledger = ledgerWith()
  race(ledger)
  race(ledger, { name: "Winter tournament", cost: 120, on: "2027-01-20" })

  const [first] = ledger.checksIn()
  assert.deepEqual(first.setAsides.map(({ name, amount }) => [name, amount]), [["Set aside for Winter tournament", 60], ["Set aside for Spring 10K", 49]])
}))

test("with no paycheck left before it, it says so and takes nothing", at(() => {
  const ledger = ledgerWith()
  ledger.markDone({ ...ledger.checklist(ledger.currentCheck()).find(step => step.type === "extra") })
  const { id } = race(ledger, { cost: 40, on: "2027-01-09" })

  assert.deepEqual(amounts(ledger.raceFund(id)), []) // this check's extra is already on a card
  assert.match(String(renderBudget(ledger)), /no paycheck left before it, so \$40 has to come from somewhere else/)
}))

test("a new race waits for the next paycheck once this one's extra is on a card", at(() => {
  const ledger = ledgerWith()
  ledger.markDone({ ...ledger.checklist(ledger.currentCheck()).find(step => step.type === "extra") })
  const safe = ledger.safeToSpend().amount
  const { id } = race(ledger)

  assert.equal(ledger.raceFund(id).shares[0].payday, "2027-01-15")
  assert.equal(ledger.safeToSpend().amount, safe)
}))

test("a new race waits for the next paycheck when this one has nothing left over, and isn't blamed for that", at(() => {
  const ledger = ledgerWith({ bills: [{ id: "r", name: "Rent", amount: 1600, dueDay: 1 }] })
  const { id } = race(ledger)

  assert.equal(ledger.raceFund(id).shares[0].payday, "2027-01-15")
  assert.equal(ledger.raceShortfall, null)
}))

test("setting aside stops once it's paid for, and what's left over is yours again", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger, { saved: 100, cost: 150 })
  assert.equal(ledger.savedSoFar, 900)
  ledger.save("races", { id, cost: 90 })
  spend(ledger, id, 90, "savings")

  const fund = ledger.raceFund(id)
  assert.ok(fund.isDone)
  assert.equal(ledger.data.accounts.savings, 910)
  assert.equal(ledger.savedSoFar, 910)
  assert.deepEqual(fund.shares, [])
  assert.match(String(renderBudget(ledger)), /paid for, with \$10 left in savings/)
}))

test("paying part of it from the fund doesn't change what's still to save", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger, { saved: 100 })
  spend(ledger, id, 90, "savings")

  assert.equal(ledger.raceFund(id).toSave, 190)
  assert.equal(ledger.raceFund(id).held, 10)
  assert.equal(ledger.savedSoFar, 900)
}))

test("paying part of it with other money is that much less to save", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger, { saved: 100 })
  spend(ledger, id, 90, "checking")

  assert.equal(ledger.raceFund(id).toSave, 100)
  assert.equal(ledger.raceFund(id).held, 100)
}))

test("paid with a card, it says to move the money over, until your next check-in", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger, { saved: 100 })
  const card = ledger.all("cards")[0]
  spend(ledger, id, 90, `card:${card.id}`)

  assert.equal(card.balance, 6090)
  assert.equal(ledger.raceFund(id).toSave, 190)
  assert.match(String(renderBudget(ledger)), /\$90 went on a card/)

  ledger.checkIn({ balances: { [card.id]: 6000 }, accounts: { checking: 2000, savings: 910 } })
  assert.doesNotMatch(String(renderBudget(ledger)), /went on a card/)
}))

test("once the day passes nothing more is set aside, and it asks what it cost", () => {
  const ledger = onDay(NOW, ledgerWith)
  const { id } = onDay(NOW, () => race(ledger, { saved: 100, on: "2027-01-10" }))
  onDay("2027-01-11T12:00:00", () => {
    ledger.update({})
    assert.deepEqual(amounts(ledger.raceFund(id)), [])
    assert.equal(ledger.raceFund(id).held, 100)
    assert.match(String(renderBudget(ledger)), /what did it cost/)

    spend(ledger, id, 80, "savings", "2027-01-11")
    assert.ok(ledger.raceFund(id).isDone)
    assert.equal(ledger.savedSoFar, 920)
  })
})

test("the cost goes in the expense log under one thing for races, and deleting it opens the race again", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger)
  const entry = spend(ledger, id, 290, "savings")
  spend(ledger, race(ledger, { name: "Other" }).id, 10, "savings")

  assert.deepEqual(ledger.all("assets").map(({ name, category }) => [name, category]), [["Races & competitions", "hobby"]])
  assert.ok(ledger.raceFund(id).isDone)
  ledger.destroy("upkeep", entry.id)
  assert.equal(ledger.raceFund(id).toSave, 290)
}))

test("deleting a race keeps what you set aside in savings, and never sends it to a card too", at(() => {
  const ledger = ledgerWith()
  const { id } = race(ledger)
  tick(ledger, id)
  const send = ledger.checksIn()[0].send
  ledger.destroy("races", id)

  assert.equal(ledger.data.accounts.savings, 1049)
  assert.equal(ledger.savedSoFar, 1049)
  assert.equal(ledger.checksIn()[0].send, send)
  assert.equal(ledger.checksIn()[1].setAsides.length, 0)
}))

test("it says what a race does to your debt-free date", at(() => {
  const ledger = ledgerWith()
  race(ledger)
  const { days, interest } = ledger.raceImpact

  assert.ok(days > 0 && interest > 0)
  assert.match(String(renderBudget(ledger)), /moves your debt-free date about <strong>\d+ days<\/strong> later/)
}))

test("an amount you picked for cards stays put", at(() => {
  const ledger = ledgerWith({ debtPayment: 500 })
  race(ledger)

  assert.equal(ledger.plan().regularMoneyIn(1), 500)
  assert.equal(ledger.raceImpact.days, 0)
}))

test("without paydays it goes by the month, and stops when the race comes", at(() => {
  const ledger = ledgerWith({ incomes: [{ id: "i", name: "Job", frequency: "monthly", paycheck: 3000 }], spending: [{ id: "s", name: "Food", amount: 1500 }] })
  const { id } = race(ledger, { cost: 300 })
  const plan = ledger.plan()

  assert.deepEqual(amounts(ledger.raceFund(id)), [100, 100, 100])
  assert.deepEqual([0, 1, 2, 3].map(index => plan.regularMoneyIn(index)), [400, 400, 400, 500])
}))

test("it warns when a paycheck can't cover it", at(() => {
  const ledger = ledgerWith()
  race(ledger, { cost: 700, on: "2027-01-10" })

  assert.deepEqual(ledger.raceShortfall, { payday: new Date(2027, 0, 1), short: 200 })
  assert.match(String(renderBudget(ledger)), /Your Jan 1 paycheck comes up \$200 short/)
  ledger.save("races", { id: ledger.all("races")[0].id, cost: 500 })
  assert.equal(ledger.raceShortfall, null)
}))

test("data saved before races existed still loads", at(() => {
  const { races, ...old } = JSON.parse(ledgerWith().export())
  const ledger = ledgerWith()
  ledger.import(JSON.stringify(old))

  assert.deepEqual(ledger.all("races"), [])
  assert.match(String(renderBudget(ledger)), /Add race or competition/)
}))

test("a fund with nothing else around it", () => {
  const fund = new RaceFund({ id: "x", name: "Open mat", cost: 25, on: "2027-05-01" }, { now: new Date(2027, 3, 1), paydays: [new Date(2027, 3, 9)] })
  assert.deepEqual(amounts(fund), [25])
})
