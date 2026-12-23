import { test } from "node:test"
import assert from "node:assert/strict"
import { PaySchedule, Payroll } from "./pay_schedule.js"
import { PaycheckPlan } from "./paycheck_plan.js"

const bills = [
  { id: "rent", name: "Rent", amount: 1500, dueDay: 1 },
  { id: "phone", name: "Phone", amount: 80, dueDay: 20 },
  { id: "gym", name: "Gym", amount: 30 }
]
const cards = [
  { id: "visa", name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 22 },
  { id: "paid", name: "Paid off", balance: 0, minimumPayment: 25, dueDay: 5 }
]
const names = check => check.items.map(item => item.record.id)

test("each check pays what's due before the next payday", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "semimonthly", paycheck: 2000, firstDay: 15, secondDay: 31 })])
  const [mid, end] = new PaycheckPlan({ payroll, month: new Date(2026, 11, 1), bills, cards, spendingTotal: 730 }).checks

  assert.deepEqual(names(mid), ["phone", "visa", "gym"])
  assert.equal(mid.days, 16)
  assert.equal(mid.spending, 384)
  assert.equal(mid.leftover, 2000 - 30 - 80 - 90 - 384)

  // The Dec 31 check covers January's rent.
  assert.deepEqual(names(end), ["rent"])
  assert.deepEqual(end.items[0].due, new Date(2027, 0, 1))
  assert.deepEqual(end.until, new Date(2027, 0, 15))
})

test("a late-month check covers next month's rent when the next payday comes after it", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })])
  const [first, middle, third] = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards, spendingTotal: 730 }).checks

  assert.deepEqual(names(first), ["rent", "gym"])
  assert.deepEqual(names(middle), ["phone", "visa"])
  assert.deepEqual(names(third), ["rent"])
  assert.deepEqual(third.items[0].due, new Date(2027, 1, 1))
  assert.equal(middle.leftover, 2000 - 80 - 90 - 336)
})

test("no checks until paydays are known", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "biweekly", paycheck: 2000 })])

  assert.ok(new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards }).isEmpty)
})

test("a check holds back money when a check coming up will be short", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })])
  const plan = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards, spendingTotal: 730 })
  const [first, middle, third] = plan.checks

  // Jan 29 pays February's rent: 2000 - 1500 - 336 spending = 164, so it's fine,
  // but raise the rent and it comes up short.
  const tight = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills: [{ ...bills[0], amount: 1800 }, ...bills.slice(1)], cards, spendingTotal: 730 })
  const [, tightMiddle, tightThird] = tight.checks

  assert.equal(third.hold, 0)
  assert.equal(middle.send, middle.leftover)
  assert.equal(tightThird.leftover, 2000 - 1800 - 336)
  assert.equal(tightMiddle.hold, 136)
  assert.equal(tightMiddle.send, tightMiddle.leftover - 136)
  assert.equal(first.send + middle.send + third.send + 90, plan.cardMoney - first.hold - middle.hold - third.hold)
})

test("what's left for cards counts every check in the month", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "semimonthly", paycheck: 2000, firstDay: 15, secondDay: 31 })])
  const plan = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards, spendingTotal: 0 })

  assert.equal(plan.cardMoney, 4000 - 1500 - 80 - 30)
})

test("two incomes merge into one timeline; same-day paydays combine", () => {
  const payroll = new Payroll([
    new PaySchedule({ name: "Me", frequency: "semimonthly", paycheck: 2000, firstDay: 1, secondDay: 15 }),
    new PaySchedule({ name: "Sam", frequency: "monthly", paycheck: 1500, firstDay: 15 })
  ])
  const checks = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards, spendingTotal: 0 }).checks

  assert.equal(checks.length, 2)
  assert.deepEqual(checks[1].sources.map(s => s.name), ["Me", "Sam"])
  assert.equal(checks[1].amount, 3500)
  assert.deepEqual(names(checks[0]), ["rent", "gym"])
  assert.deepEqual(names(checks[1]), ["phone", "visa"])
})

test("each check covers bills until anyone's next payday", () => {
  const payroll = new Payroll([
    new PaySchedule({ name: "Me", frequency: "monthly", paycheck: 3000, firstDay: 1 }),
    new PaySchedule({ name: "Sam", frequency: "monthly", paycheck: 1000, firstDay: 18 })
  ])
  const [mine, sams] = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards, spendingTotal: 0 }).checks

  assert.deepEqual(mine.until, new Date(2027, 0, 18))
  assert.deepEqual(names(sams), ["phone", "visa"])
})

test("each check sets aside its share of savings before cards", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })])
  const [first] = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills, cards, spendingTotal: 730, savingsTotal: 365 }).checks

  assert.equal(first.saving, 168)
  assert.equal(first.forCards, 2000 - 168 - 1500 - 30 - 336)
})

test("what you actually paid replaces the planned amount, and the leftover follows", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "semimonthly", paycheck: 2000, firstDay: 15, secondDay: 31 })])
  const month = new Date(2026, 11, 1)
  const [planned] = new PaycheckPlan({ payroll, month, bills, cards, spendingTotal: 730 }).checks
  const [paid] = new PaycheckPlan({ payroll, month, bills, cards, spendingTotal: 730, paid: new Map([["bill:phone:2026-12-20", 95]]) }).checks

  assert.equal(planned.items[0].key, "bill:phone:2026-12-20")
  assert.equal(paid.items[0].amount, 95)
  assert.equal(paid.items[0].planned, 80)
  assert.equal(paid.leftover, planned.leftover - 15)
})

test("knows how much this month holds for next month's bills", () => {
  const payroll = new Payroll([new PaySchedule({ frequency: "biweekly", paycheck: 2000, payday: "2027-01-08" })])
  const lumpy = [{ id: "rent", name: "Rent", amount: 1900, dueDay: 5 }, { id: "car", name: "Car", amount: 700, dueDay: 7 }]
  const january = new PaycheckPlan({ payroll, month: new Date(2027, 0, 1), bills: lumpy })
  const february = new PaycheckPlan({ payroll, month: new Date(2027, 1, 1), bills: lumpy })

  // The Feb 5 check covers next month's rent and car: 2000 - 2600.
  assert.equal(january.heldForNextMonth, 600)
  assert.equal(february.checks[0].leftover, -600)
})
