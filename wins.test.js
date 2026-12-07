import { test } from "node:test"
import assert from "node:assert/strict"
import { onTimeStreak, newBadges, nextMonth } from "./wins.js"

const now = new Date(2026, 11, 7)

test("a streak counts months in a row with payments and nothing missed", () => {
  const activity = ["2026-08-20", "2026-09-21", "2026-10-19", "2026-11-20"]
  assert.deepEqual(onTimeStreak({ activity, now }), { current: 4, best: 4 })
})

test("this month doesn't break a streak before you've paid", () => {
  assert.equal(onTimeStreak({ activity: ["2026-11-20"], now }).current, 1)
  assert.equal(onTimeStreak({ activity: ["2026-11-20", "2026-12-02"], now }).current, 2)
})

test("a miss resets the streak; a skipped month ends it", () => {
  assert.deepEqual(onTimeStreak({ activity: ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"], misses: ["2026-09-22"], now }), { current: 2, best: 2 })
  assert.deepEqual(onTimeStreak({ activity: ["2026-07-01", "2026-08-01", "2026-09-01", "2026-11-01"], now }), { current: 1, best: 3 })
  assert.deepEqual(onTimeStreak({ activity: ["2026-11-01"], misses: ["2026-12-01"], now }), { current: 0, best: 1 })
})

test("nothing yet, no streak", () => {
  assert.deepEqual(onTimeStreak({ now }), { current: 0, best: 0 })
})

test("badges are earned once", () => {
  const context = { cardPayments: 1, checkIns: 0, paid: 600, percent: 12, saved: 0, defeated: 0, bestStreak: 0, debt: 4000, hadDebt: true }
  const ids = newBadges({}, context).map(badge => badge.id)
  assert.deepEqual(ids, ["first-swing", "paid-500", "percent-10"])
  assert.deepEqual(newBadges({ "first-swing": "2026-12-01", "paid-500": "2026-12-01", "percent-10": "2026-12-01" }, context), [])
})

test("month keys roll over the year", () => {
  assert.equal(nextMonth("2026-12"), "2027-01")
  assert.equal(nextMonth("2027-01", -1), "2026-12")
})
