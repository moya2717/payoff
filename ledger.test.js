import { test, mock } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { isoDate, addMonths } from "./pay_schedule.js"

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

// Following the plan: check-offs, balances, and progress.

const following = () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "semimonthly", paycheck: 2500, firstDay: 15, secondDay: 31 })
  ledger.save("bills", { name: "Rent", amount: 1500, dueDay: 1 })
  ledger.save("savings", { name: "Emergency", amount: 100 })
  ledger.save("cards", { name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 20 })
  ledger.save("cards", { name: "Store", balance: 400, apr: 10, minimumPayment: 25, dueDay: 25 })
  ledger.checkIn({ accounts: { checking: 1000, savings: 500 } })
  return ledger
}
const card = (ledger, name) => ledger.all("cards").find(c => c.name === name)

test("checking off a card payment lowers checking and the card, and undo puts both back", () => {
  const ledger = following()
  const visa = card(ledger, "Visa")

  ledger.markDone({ key: "card:visa:2026-12-20", type: "card", refId: visa.id, name: "Visa minimum", amount: 90, check: "2026-12-15" })
  assert.equal(visa.balance, 2910)
  assert.equal(ledger.data.accounts.checking, 910)

  ledger.undo("card:visa:2026-12-20")
  assert.equal(visa.balance, 3000)
  assert.equal(ledger.data.accounts.checking, 1000)
  assert.deepEqual(ledger.data.payments.filter(p => p.type !== "paycheck"), [])
})

test("paychecks add to checking, bills leave it, savings moves across", () => {
  const ledger = following()

  ledger.markDone({ key: "paycheck:2099-12-15", type: "paycheck", name: "Me", amount: 2500 })
  ledger.markDone({ key: "bill:rent:2027-01-01", type: "bill", name: "Rent", amount: 1500 })
  ledger.markDone({ key: "savings:2026-12-15", type: "savings", name: "Savings", amount: 50 })

  assert.equal(ledger.data.accounts.checking, 1950)
  assert.equal(ledger.data.accounts.savings, 550)
  assert.equal(ledger.savedSoFar, 550)
})

test("re-entering a payment with a different amount replaces the first one", () => {
  const ledger = following()
  ledger.markDone({ key: "bill:rent:2027-01-01", type: "bill", name: "Rent", amount: 1500 })
  ledger.markDone({ key: "bill:rent:2027-01-01", type: "bill", name: "Rent", amount: 1550 })

  assert.equal(ledger.data.accounts.checking, -550)
  assert.equal(ledger.data.payments.filter(p => p.type === "bill").length, 1)
})

test("paying more than a card owes stops it at zero, celebrates, and undo restores the balance", () => {
  const ledger = following()
  const store = card(ledger, "Store")
  let celebrated = null
  ledger.addEventListener("paidoff", event => { celebrated = event.detail.name })

  ledger.markDone({ key: "extra:2026-12-15", type: "extra", refId: store.id, name: "Extra", amount: 500, check: "2026-12-15" })
  assert.equal(store.balance, 0)
  assert.equal(celebrated, "Store")
  assert.equal(ledger.data.accounts.checking, 500)

  ledger.undo("extra:2026-12-15")
  assert.equal(store.balance, 400)
  assert.equal(ledger.data.accounts.checking, 1000)
})

test("without tracked accounts, check-offs still lower card balances", () => {
  const ledger = following()
  ledger.checkIn({ accounts: { checking: null, savings: null } })
  const visa = card(ledger, "Visa")

  ledger.markDone({ key: "card:x", type: "card", refId: visa.id, name: "Visa minimum", amount: 90 })
  assert.equal(visa.balance, 2910)
  assert.equal(ledger.data.accounts.checking, null)

  // Starting to track checking later doesn't make undo take money out.
  ledger.checkIn({ accounts: { checking: 800 } })
  ledger.undo("card:x")
  assert.equal(ledger.data.accounts.checking, 800)
  assert.equal(visa.balance, 3000)
})

test("the plan doesn't ask you to pay twice what you've paid this month", () => {
  const ledger = following()
  const now = new Date()
  const before = ledger.plan()
  const visa = card(ledger, "Visa")
  const store = card(ledger, "Store")

  ledger.markDone({ key: "card:store", type: "card", refId: store.id, name: "Store minimum", amount: 25, check: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01` })
  const after = ledger.plan()

  assert.equal(after.paidNow, 25)
  assert.equal(after.monthlyPayment, Math.max(before.monthlyPayment - 25, 90))
  assert.equal(after.months[0].paidCents, before.months[0].paidCents - 2500)
  assert.equal(after.focusIn(0).id, visa.id)
})

test("payments from last month's checks don't change this month's plan", () => {
  const ledger = following()
  const before = ledger.plan().monthlyPayment
  ledger.markDone({ key: "card:old", type: "card", refId: card(ledger, "Visa").id, name: "Visa", amount: 0, check: "2020-01-15" })

  assert.equal(ledger.plan().paidNow, 0)
  assert.equal(ledger.plan().monthlyPayment, before)
})

test("progress counts what's been paid down since you started", () => {
  const ledger = following()
  ledger.markDone({ key: "extra:a", type: "extra", refId: card(ledger, "Visa").id, name: "Extra", amount: 680 })

  assert.deepEqual(ledger.progress, { start: 3400, current: 2720, paid: 680, percent: 20 })

  // Deleting a card that still owes money isn't progress.
  ledger.destroy("cards", card(ledger, "Store").id)
  assert.equal(ledger.progress.paid, 680)
})

test("a monthly check-in sets balances and remembers when", () => {
  const ledger = following()
  ledger.checkIn({ balances: { [card(ledger, "Visa").id]: 2800 }, accounts: { checking: 1200 } })

  assert.equal(card(ledger, "Visa").balance, 2800)
  assert.equal(ledger.data.accounts.checking, 1200)
  assert.equal(ledger.data.accounts.savings, 500)
  assert.equal(ledger.daysSinceCheckIn(), 0)
})

test("each check's checklist has stable keys, and safe to spend subtracts what's still unpaid", () => {
  const ledger = following()
  const now = new Date(2026, 11, 16)
  const check = ledger.currentCheck(now)
  assert.deepEqual(check.payday, new Date(2026, 11, 15))

  const steps = ledger.checklist(check, card(ledger, "Visa"))
  const visa = card(ledger, "Visa")
  assert.deepEqual(steps.map(step => step.key), [
    `card:${visa.id}:2026-12-20`,
    `card:${card(ledger, "Store").id}:2026-12-25`,
    "savings:2026-12-15",
    "extra:2026-12-15"
  ])

  const owed = steps.reduce((sum, step) => sum + step.amount, 0) + check.hold
  assert.equal(ledger.safeToSpend(now).amount, Math.round((1000 - owed) * 100) / 100)

  ledger.markDone({ ...steps[0] })
  assert.equal(ledger.safeToSpend(now).owed, Math.round((owed - 90) * 100) / 100)
  assert.equal(ledger.safeToSpend(now).amount, Math.round((1000 - owed) * 100) / 100)
})

test("old backups get accounts and payments", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.import(JSON.stringify({ app: "payoff", version: 1, cards: [{ id: "a", name: "A", balance: 100 }] }))

  assert.deepEqual(ledger.data.accounts, { checking: null, savings: null })
  assert.deepEqual(ledger.data.payments, [])
  assert.equal(ledger.progress.start, 100)
})

test("typing in a checking balance counts the current paycheck as received", () => {
  const ledger = following()
  const check = ledger.currentCheck()
  const receipt = ledger.receiptFor(check)

  assert.ok(receipt.payment)
  assert.equal(ledger.data.accounts.checking, 1000)

  // Unticking it doesn't take money out, since it never added any.
  ledger.undo(receipt.key)
  assert.equal(ledger.data.accounts.checking, 1000)
})

test("a missed card payment becomes a catch-up line on today's paycheck, paid first", () => {
  const ledger = following()
  const visa = card(ledger, "Visa")
  const now = new Date()
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 2, 19)
  ledger.save("cards", { id: visa.id, lastPaymentOn: `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}-19`, lastPaymentAmount: 90 })

  const [{ status }] = ledger.lateCards()
  assert.ok(status.payNow >= 120)

  const check = ledger.currentCheck()
  const catchUp = ledger.checklist(check).find(step => step.type === "pastdue")
  assert.equal(catchUp.name, "Visa past due")
  assert.equal(catchUp.amount, status.payNow)

  // The plan pays the past-due amount on top of the minimum.
  const payment = ledger.plan().thisMonth.find(p => p.card.id === visa.id)
  assert.ok(payment.amount >= 90 + status.payNow)

  // Paying it catches the card up, but the next minimum is still due.
  ledger.markDone(catchUp)
  assert.equal(ledger.lateCards().length, 0)
  assert.equal(ledger.statusFor(visa).state, "due")
  assert.ok(ledger.checklist(ledger.currentCheck()).find(step => step.key === catchUp.key).payment)

  // Undo puts the missed payment back.
  ledger.undo(catchUp.key)
  assert.equal(ledger.lateCards().length, 1)
})

test("checking off card payments records the last payment, adding up within a cycle", () => {
  const ledger = following()
  const visa = card(ledger, "Visa")

  ledger.markDone({ key: "card:a", type: "card", refId: visa.id, name: "Visa minimum", amount: 40, on: "2026-12-01" })
  ledger.markDone({ key: "extra:b", type: "extra", refId: visa.id, name: "Extra", amount: 200, on: "2026-12-04" })
  assert.equal(visa.lastPaymentOn, "2026-12-04")
  assert.equal(visa.lastPaymentAmount, 240)
  assert.equal(ledger.statusFor(visa, new Date(2026, 11, 6)).state, "paid")

  ledger.undo("extra:b")
  assert.equal(visa.lastPaymentOn, "2026-12-01")
  assert.equal(visa.lastPaymentAmount, 40)
  assert.equal(ledger.statusFor(visa, new Date(2026, 11, 6)).state, "due")
})

// Wins

test("every card payment knows how much sooner it makes you debt-free", () => {
  const ledger = following()
  let shown = null
  ledger.addEventListener("impact", event => { shown = event.detail.impact })

  ledger.markDone({ key: "extra:x", type: "extra", refId: card(ledger, "Visa").id, name: "Extra", amount: 500 })
  assert.ok(shown.days > 0)
  assert.ok(shown.interest > 0)
  assert.equal(ledger.payment("extra:x").impact, shown)

  // A bigger payment moves it further.
  const first = shown
  ledger.markDone({ key: "extra:x", type: "extra", refId: card(ledger, "Visa").id, name: "Extra", amount: 1500 })
  assert.ok(shown.days > first.days)
})

test("a paid-off card is a defeated boss, and comes back if it gets a balance", () => {
  const ledger = following()
  const store = card(ledger, "Store")
  assert.equal(store.startBalance, 400)
  assert.equal(ledger.bosses.length, 2)

  ledger.markDone({ key: "extra:s", type: "extra", refId: store.id, name: "Extra", amount: 400 })
  assert.ok(store.paidOffOn)
  assert.deepEqual(ledger.defeated.map(c => c.name), ["Store"])
  assert.deepEqual(ledger.bosses.map(c => c.name), ["Visa"])

  ledger.undo("extra:s")
  assert.equal(store.paidOffOn, undefined)
  assert.equal(ledger.defeated.length, 0)
})

test("badges are awarded as you go, once, and announced", () => {
  const ledger = following()
  const announced = []
  ledger.addEventListener("badges", event => announced.push(...event.detail.map(b => b.id)))

  assert.ok(ledger.data.badges["checked-in"])
  ledger.markDone({ key: "extra:s", type: "extra", refId: card(ledger, "Store").id, name: "Extra", amount: 400 })
  assert.deepEqual(announced.sort(), ["first-boss", "first-swing", "percent-10"])

  ledger.undo("extra:s")
  ledger.markDone({ key: "extra:s", type: "extra", refId: card(ledger, "Store").id, name: "Extra", amount: 400 })
  assert.equal(announced.length, 3)
})

test("restoring a backup doesn't announce badges", () => {
  const ledger = following()
  const backup = ledger.export()
  const fresh = new Ledger(new MemoryStorage())
  let announced = false
  fresh.addEventListener("badges", () => { announced = true })
  fresh.import(backup)
  assert.equal(announced, false)
  assert.ok(fresh.data.badges["checked-in"])
})

test("the monthly recap adds up what you paid and what it did", () => {
  const ledger = following()
  const month = isoDate(new Date()).slice(0, 7)
  ledger.markDone({ key: "extra:a", type: "extra", refId: card(ledger, "Visa").id, name: "Extra", amount: 300 })
  ledger.markDone({ key: "extra:b", type: "extra", refId: card(ledger, "Store").id, name: "Extra", amount: 400 })

  const recap = ledger.wins.recap(month)
  assert.equal(recap.paid, 700)
  assert.equal(recap.payments, 2)
  assert.equal(recap.debtDown, 700)
  assert.ok(recap.days > 0)
  assert.deepEqual(recap.defeated.map(c => c.name), ["Store"])
  assert.ok(recap.badges.some(b => b.id === "first-boss"))
  assert.equal(recap.streak, 1)
})

// Expenses paid from an account

const withExpenses = () => {
  const ledger = following()
  ledger.save("assets", { name: "Civic", category: "vehicle" })
  ledger.save("assets", { name: "Gym", category: "health" })
  return ledger
}
const today = () => isoDate(new Date())

test("an expense paid by card raises that card's balance; checking goes down; editing and deleting undo it", () => {
  const ledger = withExpenses()
  const visa = card(ledger, "Visa")
  const civic = ledger.all("assets").find(a => a.name === "Civic")

  ledger.save("upkeep", { assetId: civic.id, date: today(), name: "Tires", amount: 600, paidFrom: `card:${visa.id}` })
  assert.equal(visa.balance, 3600)

  const tires = ledger.all("upkeep")[0]
  ledger.save("upkeep", { id: tires.id, paidFrom: "checking" })
  assert.equal(visa.balance, 3000)
  assert.equal(ledger.data.accounts.checking, 400)

  ledger.destroy("upkeep", tires.id)
  assert.equal(ledger.data.accounts.checking, 1000)
})

test("expenses from before your last check-in are already in your balances", () => {
  const ledger = withExpenses()
  const civic = ledger.all("assets").find(a => a.name === "Civic")
  ledger.save("upkeep", { assetId: civic.id, date: "2024-03-01", name: "Brakes", amount: 400, paidFrom: "checking" })
  assert.equal(ledger.data.accounts.checking, 1000)
})

test("a check-in absorbs an expense, so deleting it later doesn't change balances", () => {
  const ledger = withExpenses()
  const civic = ledger.all("assets").find(a => a.name === "Civic")
  ledger.save("upkeep", { assetId: civic.id, date: today(), name: "Oil", amount: 80, paidFrom: "checking" })
  assert.equal(ledger.data.accounts.checking, 920)

  ledger.checkIn({ accounts: { checking: 900 } })
  ledger.destroy("upkeep", ledger.all("upkeep")[0].id)
  assert.equal(ledger.data.accounts.checking, 900)
})

test("expenses group by category and by account", () => {
  const ledger = withExpenses()
  const [civic, gym] = ledger.all("assets")
  ledger.save("upkeep", { assetId: civic.id, date: "2026-11-01", name: "Oil", amount: 80, paidFrom: "cash" })
  ledger.save("upkeep", { assetId: gym.id, date: "2026-11-02", name: "Membership", amount: 40, paidFrom: "cash" })
  ledger.save("upkeep", { assetId: gym.id, date: "2026-12-02", name: "Membership", amount: 40, paidFrom: "checking" })

  assert.deepEqual(ledger.expensesByCategory().map(t => [t.key, t.total]).sort(), [["health", 80], ["vehicle", 80]])
  assert.deepEqual(ledger.expenses({ category: "health" }).map(e => e.date), ["2026-12-02", "2026-11-02"])
  assert.deepEqual(ledger.expensesByAccount().map(t => [t.key, t.total]), [["cash", 120], ["checking", 40]])
  assert.equal(ledger.accountName(`card:${card(ledger, "Visa").id}`), "Visa")
})

test("older things get a category", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.import(JSON.stringify({ app: "payoff", assets: [{ id: "a", name: "Toyota Tacoma" }, { id: "b", name: "Guitar" }] }))
  assert.deepEqual(ledger.all("assets").map(a => a.category), ["vehicle", "other"])
})

test("memberships count all the way to today in totals, without touching balances", () => {
  const ledger = withExpenses()
  const gym = ledger.all("assets").find(a => a.name === "Gym")
  const iso = isoDate(addMonths(new Date(), -5))
  ledger.save("upkeep", { assetId: gym.id, date: iso, name: "Membership", amount: 50, type: "membership", repeats: "monthly", paidFrom: "checking" })

  assert.equal(ledger.upkeepSummary(gym.id).allTime, 300)
  assert.equal(ledger.expenseSummary({ category: "health" }).count, 6)
  assert.equal(ledger.expenses({ category: "health" }).length, 1)
  assert.equal(ledger.data.accounts.checking, 1000)
})

// Keeping the screens in step with the math. The clock is set so the examples hold still.

const on = (date, example) => () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(`${date}T12:00:00`) })
  try { example() } finally { mock.timers.reset() }
}
const household = ({ incomes, bills = [], spending = 0, cards }) => {
  const ledger = new Ledger(new MemoryStorage())
  incomes.forEach(income => ledger.save("incomes", { name: "Me", ...income }))
  bills.forEach(([name, amount, dueDay]) => ledger.save("bills", { name, amount, dueDay }))
  if (spending) ledger.save("spending", { name: "Everything", amount: spending })
  cards.forEach(attributes => ledger.save("cards", attributes))
  return ledger
}
const monthly = paycheck => ({ frequency: "monthly", paycheck, firstDay: 1 })
const extrasOn = check => check.extras.map(({ card, amount }) => [card.name, amount])

test("the plan never spends money the paychecks are holding for next month", on("2027-01-04", () => {
  const ledger = household({
    incomes: [{ frequency: "biweekly", paycheck: 2000, payday: "2027-01-08" }],
    bills: [["Rent", 1900, 5], ["Car", 700, 7]],
    spending: 600,
    cards: [{ name: "Visa", balance: 30000, apr: 24, minimumPayment: 250, dueDay: 20 }]
  })
  const plan = ledger.plan()

  for (let i = 0; i < 6; i++) {
    const checks = ledger.checksIn(new Date(2027, i, 1))
    const sent = checks.reduce((sum, check) => sum + check.send, 0)
    assert.equal(plan.months[i].paidCents, Math.round((sent + 250) * 100))
  }
}))

test("a card that's almost gone gets what it owes, and the next card gets the rest", on("2027-01-04", () => {
  const ledger = household({
    incomes: [monthly(785)],
    cards: [{ name: "Hot", balance: 200, apr: 30, minimumPayment: 25, dueDay: 20 }, { name: "Cool", balance: 3000, apr: 12, minimumPayment: 60, dueDay: 22 }]
  })
  const [check] = ledger.checksIn()
  assert.deepEqual(extrasOn(check), [["Hot", 175], ["Cool", 525]])

  // Paying one keeps the other on the list.
  const [toHot] = ledger.checklist(check).filter(step => step.type === "extra")
  ledger.markDone(toHot)
  const after = ledger.checklist(ledger.checksIn()[0]).filter(step => step.type === "extra")
  assert.deepEqual(after.map(step => [step.name, step.amount, step.owed]), [["Extra to Hot", 175, 0], ["Extra to Cool", 525, 525]])
}))

test("the last card is never sent more than it owes", on("2027-01-04", () => {
  const ledger = household({ incomes: [monthly(2000)], cards: [{ name: "Last", balance: 300, apr: 20, minimumPayment: 25, dueDay: 20 }] })
  ledger.checkIn({ accounts: { checking: 2000 } })
  const [check] = ledger.checksIn()

  assert.deepEqual(extrasOn(check), [["Last", 275]])
  assert.equal(check.spare, 1700)
  assert.equal(ledger.safeToSpend().amount, 1700)
}))

test("paychecks send the amount you chose for cards, not everything left over", on("2027-01-04", () => {
  const ledger = household({ incomes: [monthly(3000)], cards: [{ name: "Visa", balance: 9000, apr: 24, minimumPayment: 200, dueDay: 20 }] })
  ledger.update({ debtPayment: 800 })
  const [check] = ledger.checksIn()

  assert.deepEqual(extrasOn(check), [["Visa", 600]])
  assert.equal(check.spare, 2200)
}))

test("safe to spend leaves alone what an earlier check held back", on("2027-01-15", () => {
  const ledger = household({
    incomes: [{ frequency: "weekly", paycheck: 500, payday: "2027-01-01" }],
    bills: [["Insurance", 400, 16], ["Rent", 800, 23]],
    cards: [{ name: "Visa", balance: 3000, apr: 20, minimumPayment: 25, dueDay: 2 }]
  })
  // Jan 8 held 200 and this check holds 100, because Jan 22 is 300 short.
  ledger.checkIn({ accounts: { checking: 700 } })
  assert.equal(ledger.safeToSpend().owed, 700)
  assert.equal(ledger.safeToSpend().amount, 0)
}))

test("raising the minimum from a new statement isn't a missed payment", on("2026-12-29", () => {
  const ledger = household({ incomes: [monthly(3000)], cards: [{ name: "Visa", balance: 5000, apr: 24, minimumPayment: 90, dueDay: 22, lastPaymentOn: "2026-12-20", lastPaymentAmount: 90 }] })
  const visa = card(ledger, "Visa")

  ledger.save("cards", { id: visa.id, minimumPayment: 95 })
  assert.equal(ledger.lateCards().length, 0)

  // Typing in the new minimum and the last payment together works too.
  const typed = household({ incomes: [monthly(3000)], cards: [{ name: "Visa", balance: 5000, apr: 24, minimumPayment: 90, dueDay: 22 }] })
  typed.save("cards", { id: card(typed, "Visa").id, minimumPayment: 95, lastPaymentOn: "2026-12-20", lastPaymentAmount: 90 })
  assert.equal(typed.lateCards().length, 0)
}))

test("part of a missed payment leaves you behind; all of it catches up, and the late fee isn't progress", on("2026-12-23", () => {
  const ledger = household({ incomes: [monthly(3000)], cards: [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 20, lastPaymentOn: "2026-11-18", lastPaymentAmount: 90 }] })
  const visa = card(ledger, "Visa")
  const catchUp = () => ledger.checklist(ledger.currentCheck()).find(step => step.type === "pastdue")

  ledger.markDone({ ...catchUp(), amount: 10 })
  assert.equal(ledger.lateCards().length, 1)
  assert.equal(catchUp().owed, 110)

  ledger.markDone({ ...catchUp(), amount: 120 })
  assert.equal(ledger.lateCards().length, 0)
  assert.equal(visa.balance, 2910)

  ledger.undo(catchUp().key)
  assert.equal(visa.balance, 3000)
  assert.equal(ledger.lateCards()[0].status.payNow, 120)
}))

// Paid $2,000 on Dec 11, Dec 25, and Jan 8. The Visa's November payment was made; December's wasn't.
const missedPayment = (dueDay, changes = {}) => {
  const ledger = household({
    incomes: [{ frequency: "biweekly", paycheck: 2000, payday: "2026-12-11" }],
    cards: [{ name: "Visa", balance: 5000, apr: 24, minimumPayment: 90, dueDay, lastPaymentOn: `2026-11-${dueDay}`, lastPaymentAmount: 90, ...changes }]
  })
  ledger.checkIn({ accounts: { checking: 1500 } })
  return ledger
}
const owedOnVisa = ledger => ledger.checklist(ledger.currentCheck()).filter(({ type }) => ["card", "pastdue"].includes(type)).map(({ name, owed }) => [name, owed])
const money = ledger => ({
  safe: ledger.safeToSpend().amount,
  checks: [-1, 0, 1].flatMap(offset => ledger.checksIn(addMonths(new Date(), offset))).filter(check => check.until > new Date()).map(({ leftover, spare, extras }) => [leftover, spare, ...extras.map(({ amount }) => amount)])
})

for (const [day, lines] of [["2026-12-27", [["Visa minimum", 90]]], ["2026-12-28", [["Visa minimum", 90]]], ["2026-12-29", [["Visa past due", 120]]], ["2027-01-07", [["Visa past due", 120]]], ["2027-01-08", [["Visa past due", 120]]], ["2027-01-22", [["Visa past due", 120], ["Visa minimum", 90]]]]) {
  test(`a payment due Dec 28 is on the checklist once on ${day}`, on(day, () => {
    const ledger = missedPayment(28)
    assert.deepEqual(owedOnVisa(ledger), lines)
    assert.equal(ledger.safeToSpend().owed, ledger.checklist(ledger.currentCheck()).reduce((sum, { owed }) => sum + owed, 0))
  }))
}

// Dec 22's payment is on the check before the one you're living on, Dec 28's is on last month's.
for (const [day, dueDay] of [["2026-12-23", 22], ["2026-12-29", 22], ["2026-12-29", 28], ["2027-01-05", 28], ["2027-01-10", 28]]) {
  test(`catching up on ${day} for Dec ${dueDay} changes nothing you were already counting on`, on(day, () => {
    const ledger = missedPayment(dueDay)
    const [before, plan] = [money(ledger), ledger.plan()]
    const line = ledger.checklist(ledger.currentCheck()).find(({ type }) => type === "pastdue")
    ledger.markDone(line)

    assert.deepEqual(money(ledger), before)
    assert.equal(ledger.plan().exactMonths, plan.exactMonths)
    assert.deepEqual(owedOnVisa(ledger).filter(([, owed]) => owed > 0), [])

    ledger.undo(line.key)
    assert.deepEqual(money(ledger), before)
  }))
}

test("early in the month, a missed payment comes out of last month's check only", on("2027-01-05", () => {
  const ledger = missedPayment(28)
  const checks = [-1, 0].flatMap(offset => ledger.checksIn(addMonths(new Date(), offset)))

  assert.deepEqual(checks.filter(check => ledger.checklist(check).some(({ type }) => type === "pastdue")).map(({ payday }) => isoDate(payday)), ["2026-12-25"])
}))

test("the plan pays a missed minimum once, and the next one too when it's due the same month", () => {
  const dueNow = ledger => ledger.plan().minimumsDueNow / 100
  on("2026-12-29", () => assert.equal(dueNow(missedPayment(22)), 120))()
  on("2027-01-10", () => assert.equal(dueNow(missedPayment(28)), 120 + 90))()
})

test("without paydays, the plan still pays a missed minimum once", on("2026-12-29", () => {
  const ledger = household({ incomes: [{ frequency: "biweekly", paycheck: 2000, payday: "" }], cards: [{ name: "Visa", balance: 5000, apr: 24, minimumPayment: 90, dueDay: 22, lastPaymentOn: "2026-11-20", lastPaymentAmount: 90 }] })
  assert.equal(ledger.plan().minimumsDueNow, 12000)
}))

test("two missed months are one line, with nothing counted twice", on("2026-12-29", () => {
  const ledger = missedPayment(28, { lastPaymentOn: "2026-10-28" })
  assert.deepEqual(owedOnVisa(ledger), [["Visa past due", 240]])
}))

test("part of a minimum that was then missed shows what you paid, and owes the rest once", on("2026-12-27", () => {
  const ledger = missedPayment(28)
  const minimum = ledger.checklist(ledger.currentCheck()).find(({ name }) => name === "Visa minimum")
  ledger.markDone({ ...minimum, amount: 20 })
  mock.timers.setTime(new Date(2026, 11, 29, 12).getTime())

  assert.deepEqual(owedOnVisa(ledger), [["Visa past due", 100], ["Visa minimum", 0]])
}))

test("part of a minimum still owes the rest, everywhere", on("2027-01-04", () => {
  const ledger = household({ incomes: [monthly(1000)], cards: [{ name: "Hot", balance: 3000, apr: 29, minimumPayment: 90, dueDay: 20 }, { name: "Cool", balance: 3000, apr: 12, minimumPayment: 90, dueDay: 22 }] })
  const step = ledger.checklist(ledger.currentCheck()).find(step => step.name === "Cool minimum")
  ledger.markDone({ ...step, amount: 20 })

  assert.equal(ledger.statusFor(card(ledger, "Cool")).amount, 70)
  assert.equal(ledger.plan().thisMonth.find(p => p.card.name === "Cool").amount, 70)
  assert.equal(ledger.checklist(ledger.currentCheck()).find(s => s.key === step.key).owed, 70)
}))

test("adding or deleting a card isn't progress, and doesn't erase any", on("2027-01-04", () => {
  const ledger = household({ incomes: [], cards: [{ name: "A", balance: 5000, apr: 20, minimumPayment: 100 }] })
  ledger.markDone({ key: "extra:a", type: "extra", refId: card(ledger, "A").id, name: "Extra", amount: 2000 })

  ledger.save("cards", { name: "B", balance: 1500, apr: 20, minimumPayment: 40 })
  assert.equal(ledger.progress.paid, 2000)
  assert.equal(ledger.wins.recap().debtDown, 2000)

  ledger.destroy("cards", card(ledger, "B").id)
  assert.equal(ledger.progress.paid, 2000)
  assert.equal(ledger.wins.recap().debtDown, 2000)
}))

test("the recap says so when debt grew or a payment is still missed", on("2027-01-20", () => {
  const ledger = household({ incomes: [], cards: [{ name: "A", balance: 5000, apr: 20, minimumPayment: 100, dueDay: 10, lastPaymentOn: "2026-12-08", lastPaymentAmount: 100 }] })
  ledger.checkIn({ balances: { [card(ledger, "A").id]: 5400 } })

  assert.equal(ledger.wins.recap().debtDown, -400)
  assert.equal(ledger.wins.recap().stillLate, 1)
}))

test("paying this month's minimum never makes the plan look worse than minimums only", on("2027-01-04", () => {
  const ledger = household({ incomes: [], cards: [{ name: "A", balance: 3000, apr: 24, minimumPayment: 100, dueDay: 20 }] })
  ledger.markDone({ key: "card:a", type: "card", refId: card(ledger, "A").id, name: "A minimum", amount: 100, check: "2027-01-01" })

  assert.equal(ledger.minimumsOnlyPlan().totalInterest, ledger.plan().totalInterest)
}))

test("a minimum checked off early counts for the due date on its line, and extra money doesn't undo it", on("2027-01-01", () => {
  const ledger = household({ incomes: [monthly(1000)], cards: [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 28 }] })
  const visa = card(ledger, "Visa")
  for (const step of ledger.checklist(ledger.currentCheck()).filter(step => step.refId)) ledger.markDone(step)

  assert.equal(ledger.statusFor(visa).state, "paid")
  assert.deepEqual(ledger.statusFor(visa).next, new Date(2027, 1, 28))
}))

test("payments checked off in an earlier version can still be undone", on("2027-01-04", () => {
  const ledger = household({ incomes: [], cards: [{ name: "Visa", balance: 2910, apr: 24, minimumPayment: 90, dueDay: 20, lastPaymentOn: "2027-01-03", lastPaymentAmount: 90 }] })
  const visa = card(ledger, "Visa")
  ledger.data.payments.push({ key: "card:old", type: "card", refId: visa.id, name: "Visa minimum", amount: 90, on: "2027-01-03", check: "2027-01-01",
    changes: { checking: 0, savings: 0, card: -90, lastPayment: { before: { on: "2026-12-18", amount: 90 }, after: { on: "2027-01-03", amount: 90 } } } })

  ledger.undo("card:old")
  assert.equal(visa.balance, 3000)
  assert.equal(visa.lastPaymentOn, "2026-12-18")
  assert.equal(ledger.statusFor(visa).state, "due")
}))

test("what it remembers goes when your data changes, and when the day does", on("2027-01-04", () => {
  const ledger = household({ incomes: [monthly(1000)], cards: [{ name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 5, lastPaymentOn: "2026-12-04", lastPaymentAmount: 90 }] })
  const kinds = () => ledger.checklist(ledger.currentCheck()).map(({ type }) => type)
  const plan = ledger.plan()
  assert.ok(!kinds().includes("pastdue"))
  assert.equal(ledger.plan(), plan)

  mock.timers.setTime(+new Date("2027-01-07T12:00:00"))
  assert.ok(kinds().includes("pastdue"))
  assert.equal(ledger.plan().paidNow, 0)

  ledger.save("cards", { id: card(ledger, "Visa").id, balance: 2000 })
  assert.equal(ledger.plan().cards[0].balance, 2030) // the late fee, too
}))
