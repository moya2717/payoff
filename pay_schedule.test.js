import { test } from "node:test"
import assert from "node:assert/strict"
import { PaySchedule, Payroll } from "./pay_schedule.js"

const days = dates => dates.map(d => `${d.getMonth() + 1}/${d.getDate()}`)

test("every two weeks, counting forward and backward from any payday", () => {
  const schedule = new PaySchedule({ frequency: "biweekly", paycheck: 2000, payday: "2027-01-15" })

  assert.deepEqual(days(schedule.paydaysIn(new Date(2027, 0, 1))), ["1/1", "1/15", "1/29"])
  assert.deepEqual(days(schedule.paydaysIn(new Date(2027, 1, 1))), ["2/12", "2/26"])
})

test("stays on the right weekday across daylight saving changes", () => {
  const schedule = new PaySchedule({ frequency: "biweekly", payday: "2027-03-05" })

  assert.deepEqual(days(schedule.paydaysIn(new Date(2027, 2, 1))), ["3/5", "3/19"])
  assert.deepEqual(days(schedule.paydaysIn(new Date(2027, 10, 1))), ["11/12", "11/26"])
})

test("twice a month on set days, with 31 meaning the last day", () => {
  const schedule = new PaySchedule({ frequency: "semimonthly", firstDay: 15, secondDay: 31 })

  assert.deepEqual(days(schedule.paydaysIn(new Date(2027, 1, 1))), ["2/15", "2/28"])
  assert.deepEqual(days(schedule.paydaysIn(new Date(2027, 2, 1))), ["3/15", "3/31"])
})

test("monthly and weekly schedules", () => {
  assert.deepEqual(days(new PaySchedule({ frequency: "monthly", firstDay: 1 }).paydaysIn(new Date(2027, 0, 1))), ["1/1"])
  assert.equal(new PaySchedule({ frequency: "weekly", payday: "2027-01-01" }).paydaysIn(new Date(2027, 0, 1)).length, 5)
})

test("budgets on regular checks; extra checks show up separately", () => {
  const biweekly = new PaySchedule({ frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" })

  assert.equal(biweekly.monthlyIncome, 4000)
  assert.deepEqual(biweekly.extraPaychecks(new Date(2027, 0, 1), 12).map(e => [e.on.getMonth(), e.amount]), [[0, 2000], [6, 2000], [11, 2000]]) // 2027 has 27 biweekly Fridays

  const weekly = new PaySchedule({ frequency: "weekly", paycheck: 500, payday: "2027-01-01" })
  assert.equal(weekly.monthlyIncome, 2000)
  assert.equal(weekly.extraPaychecks(new Date(2027, 0, 1), 12).length, 5) // 53 Fridays in 2027
})

test("has no paydays until it knows when you're paid", () => {
  const schedule = new PaySchedule({ frequency: "biweekly", paycheck: 2000 })

  assert.equal(schedule.isDated, false)
  assert.deepEqual(schedule.paydaysIn(new Date(2027, 0, 1)), [])
  assert.equal(schedule.monthlyIncome, 4000)
})

test("finds the next payday after a date", () => {
  const schedule = new PaySchedule({ frequency: "semimonthly", firstDay: 1, secondDay: 15 })

  assert.deepEqual(days([schedule.nextPaydayAfter(new Date(2027, 0, 15))]), ["2/1"])
})

test("a payroll adds up everyone and finds the next payday from anyone", () => {
  const payroll = new Payroll([
    new PaySchedule({ name: "Me", frequency: "biweekly", paycheck: 2000, payday: "2027-01-01" }),
    new PaySchedule({ name: "Sam", frequency: "monthly", paycheck: 3000, firstDay: 10 }),
    new PaySchedule({ name: "Empty", frequency: "monthly", paycheck: 0, firstDay: 1 })
  ])

  assert.equal(payroll.schedules.length, 2)
  assert.equal(payroll.monthlyIncome, 7000)
  assert.deepEqual(payroll.nextPaydayAfter(new Date(2027, 0, 2)), new Date(2027, 0, 10))
  assert.deepEqual(payroll.extraPaychecks(new Date(2027, 0, 1), 1).map(e => e.name), ["Me"])
})

test("the next payday is never the same day, even when the clocks change", () => {
  const pay = new PaySchedule({ frequency: "monthly", paycheck: 3000, firstDay: 7 })
  assert.deepEqual(pay.nextPaydayAfter(new Date(2027, 10, 7)), new Date(2027, 11, 7))
})
