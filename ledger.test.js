import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"

class MemoryStorage {
  #items = new Map()
  getItem(key) { return this.#items.get(key) ?? null }
  setItem(key, value) { this.#items.set(key, String(value)) }
}

const ledgerWithMoney = () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "monthly", paycheck: 4200, firstDay: 1 })
  ledger.save("bills", { name: "Rent", amount: 1500, dueDay: 1 })
  ledger.save("bills", { name: "Phone", amount: 85.5, dueDay: 12 })
  ledger.save("spending", { name: "Groceries", amount: 600 })
  ledger.save("cards", { name: "Visa", balance: 3200, apr: 24.99, minimumPayment: 95 })
  return ledger
}

test("leftover is income minus bills minus spending", () => {
  const ledger = ledgerWithMoney()

  assert.equal(ledger.billsTotal, 1585.5)
  assert.equal(ledger.leftover, 2014.5)
})

test("debt payment defaults to the leftover, but can be set by hand", () => {
  const ledger = ledgerWithMoney()
  assert.equal(ledger.debtPayment, 2014.5)

  ledger.update({ debtPayment: 1000 })
  assert.equal(ledger.debtPayment, 1000)
  assert.equal(ledger.plan().monthlyPayment, 1000)
})

test("never plans a negative payment when spending exceeds income", () => {
  const ledger = ledgerWithMoney()
  ledger.save("incomes", { id: ledger.all("incomes")[0].id, paycheck: 1000 })

  assert.ok(ledger.leftover < 0)
  assert.equal(ledger.debtPayment, 0)
})

test("saves, edits, and deletes records", () => {
  const ledger = ledgerWithMoney()
  const [visa] = ledger.all("cards")

  ledger.save("cards", { id: visa.id, balance: 3000 })
  assert.equal(ledger.find("cards", visa.id).balance, 3000)
  assert.equal(ledger.find("cards", visa.id).name, "Visa")

  ledger.destroy("cards", visa.id)
  assert.deepEqual(ledger.all("cards"), [])
})

test("persists to storage and reloads", () => {
  const storage = new MemoryStorage()
  new Ledger(storage).save("bills", { name: "Rent", amount: 1500 })

  assert.equal(new Ledger(storage).billsTotal, 1500)
})

test("announces changes", () => {
  const ledger = new Ledger(new MemoryStorage())
  let changes = 0
  ledger.addEventListener("change", () => changes++)

  ledger.update({ strategy: "snowball" })
  assert.equal(changes, 1)
})

test("round-trips a backup", () => {
  const original = ledgerWithMoney()
  const restored = new Ledger(new MemoryStorage())
  restored.import(original.export())

  assert.deepEqual(restored.data, original.data)
})

test("refuses files that aren't backups", () => {
  const ledger = ledgerWithMoney()

  assert.throws(() => ledger.import(JSON.stringify({ hello: "world" })), /isn't a Payoff backup/)
  assert.equal(ledger.all("cards").length, 1)
})

test("budgets on the paychecks you get every month", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "biweekly", paycheck: 2100, payday: "2027-01-01" })

  assert.equal(ledger.income, 4200)
})

test("extra money includes windfalls and extra paychecks in the next year", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })
  ledger.save("windfalls", { name: "Tax refund", amount: 2400, month: "2027-03" })
  ledger.save("windfalls", { name: "Old bonus", amount: 500, month: "2026-01" })

  const extra = ledger.extraMoney(new Date(2027, 0, 1))

  assert.deepEqual(extra.map(e => [e.name, e.amount, e.on.getMonth()]), [
    ["Me: extra paycheck", 2000, 0],
    ["Tax refund", 2400, 2],
    ["Me: extra paycheck", 2000, 6],
    ["Me: extra paycheck", 2000, 11]
  ])
})

test("finding extra money each month gets you out sooner", () => {
  const ledger = ledgerWithMoney()
  ledger.update({ debtPayment: 300 })
  const now = new Date(2027, 0, 1)

  const base = ledger.plan(undefined, { from: now })
  const more = ledger.plan(undefined, { from: now, extraMonthly: 200 })

  assert.ok(more.monthsToFreedom < base.monthsToFreedom)
  assert.ok(more.totalInterest < base.totalInterest)
})

test("plans without new charges when asked", () => {
  const ledger = ledgerWithMoney()
  const [visa] = ledger.all("cards")
  ledger.save("cards", { id: visa.id, monthlyCharges: 200 })
  ledger.update({ debtPayment: 500 })

  assert.equal(ledger.chargesTotal, 200)
  assert.ok(ledger.plan().monthsToFreedom > ledger.plan(undefined, { charges: false }).monthsToFreedom)
})

test("restores older backups that have no incomes", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.import(JSON.stringify({ app: "payoff", version: 1, cards: [], bills: [] }))

  assert.deepEqual(ledger.all("incomes"), [])
  assert.deepEqual(ledger.all("windfalls"), [])
})

test("carries a single paycheck from the earlier version into the income list", () => {
  const storage = new MemoryStorage()
  storage.setItem("payoff.ledger", JSON.stringify({ pay: { frequency: "biweekly", paycheck: 2240, payday: "2026-12-04" }, bills: [] }))
  const ledger = new Ledger(storage)

  const [income] = ledger.all("incomes")
  assert.equal(income.name, "My paycheck")
  assert.equal(income.paycheck, 2240)
  assert.equal(income.payday, "2026-12-04")
  assert.ok(income.id)
  assert.equal(ledger.income, 4480)
  assert.equal("pay" in ledger.data, false)
})

test("a two-income household adds both paychecks", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })
  ledger.save("incomes", { name: "Sam", frequency: "semimonthly", paycheck: 1800, firstDay: 15, secondDay: 31 })

  assert.equal(ledger.income, 4000 + 3600)
  assert.equal(ledger.payroll.isDated, true)
  // Only the biweekly earner gets extra-paycheck months.
  assert.ok(ledger.extraMoney(new Date(2027, 0, 1)).every(extra => extra.name.startsWith("Me:")))
})

test("waits to follow paychecks until every income has a payday", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })
  ledger.save("incomes", { name: "Sam", frequency: "biweekly", paycheck: 1800 })

  assert.equal(ledger.followsPaychecks, false)
  assert.equal(ledger.income, 7600)
})

test("the plan follows your actual paychecks once paydays are known", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })
  ledger.save("bills", { name: "Rent", amount: 1500, dueDay: 1 })
  ledger.save("cards", { name: "Visa", balance: 20000, apr: 20, minimumPayment: 100, dueDay: 20 })
  const jan = new Date(2027, 0, 1)

  assert.equal(ledger.followsPaychecks, true)
  // January: three checks, but two rents (Jan 1 and Feb 1). February: two checks, one rent (Mar 1).
  assert.equal(ledger.plan(undefined, { from: jan }).months[0].paidCents, (6000 - 3000) * 100)
  assert.equal(ledger.plan(undefined, { from: jan }).months[1].paidCents, (4000 - 1500) * 100)

  ledger.update({ debtPayment: 1000 })
  assert.equal(ledger.followsPaychecks, false)
  // A fixed amount, plus January's extra paycheck as a windfall.
  assert.equal(ledger.plan(undefined, { from: jan }).months[0].paidCents, (1000 + 2000) * 100)
  assert.equal(ledger.plan(undefined, { from: jan }).months[1].paidCents, 1000 * 100)
})

test("savings comes out before anything is left for cards", () => {
  const ledger = ledgerWithMoney()
  ledger.save("savings", { name: "Emergency fund", amount: 500, saved: 800 })
  ledger.save("savings", { name: "Vacation", amount: 100 })

  assert.equal(ledger.savingsTotal, 600)
  assert.equal(ledger.savedSoFar, 800)
  assert.equal(ledger.leftover, 2014.5 - 600)
})

test("saving less just this month adds a one-time payment to this month only", () => {
  const ledger = ledgerWithMoney()
  ledger.update({ debtPayment: 300 })
  const now = new Date(2027, 0, 1)

  const base = ledger.plan(undefined, { from: now })
  const once = ledger.plan(undefined, { from: now, extraNow: 400 })

  assert.equal(once.months[0].paidCents, base.months[0].paidCents + 40000)
  assert.equal(once.months[1].paidCents, 30000)
  assert.ok(once.totalInterest < base.totalInterest)
})
