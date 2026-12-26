import { test } from "node:test"
import assert from "node:assert/strict"
import { SpendingPace } from "./spending_pace.js"
import { addDays, isoDate } from "./pay_schedule.js"

const NOW = new Date(2027, 2, 15)

// Stretches ending today, oldest first: [days, spent].
const paceOf = (list, budget = 20) => {
  let on = NOW
  const stretches = [...list].reverse().map(([days, spent]) => {
    const from = addDays(on, -days)
    const stretch = { account: "checking", from: isoDate(from), on: isoDate(on), spent }
    on = from
    return stretch
  }).reverse()
  return new SpendingPace(stretches, { budget, now: NOW })
}

test("starts at your budget, and moves to what you really spend as days add up", () => {
  assert.equal(paceOf([]).perDay, 20)
  assert.equal(paceOf([[14, 14 * 40]]).perDay, 30)
  assert.equal(paceOf([[14, 560], [14, 560], [14, 560]]).perDay, 35)
})

test("without a budget, your balances are all there is to go by", () => {
  assert.equal(paceOf([], 0).perDay, 0)
  assert.equal(paceOf([[7, 210]], 0).perDay, 30)
})

test("one wild week counts as twice the usual, not ten times", () => {
  const usual = [[7, 140], [7, 140], [7, 140]]
  assert.equal(paceOf([...usual, [7, 1500]]).perDay, (20 * 14 + 140 * 3 + 280) / 42)
})

test("a grocery day isn't a wild week: short stretches are joined first", () => {
  const daily = Array.from({ length: 14 }, (_, i) => [1, i % 7 === 0 ? 140 : 0])
  assert.equal(paceOf(daily).perDay, 20)
})

test("a balance typed wrong and fixed later evens out", () => {
  assert.equal(paceOf([[3, 60 + 1000], [4, 80 - 1000]]).perDay, 20)
})

test("spending from more than 60 days ago doesn't count", () => {
  assert.equal(paceOf([[14, 14 * 90], [30, 600], [30, 600]]).perDay, 20)
})

test("the give grows with the days, and with how uneven your weeks are", () => {
  const steady = paceOf([[7, 140], [7, 140], [7, 140], [7, 140]])
  const uneven = paceOf([[7, 10], [7, 270], [7, 10], [7, 270]])

  assert.equal(steady.give(0), 0)
  assert.ok(steady.give(14) > steady.give(7))
  assert.ok(uneven.give(7) > steady.give(7))
  assert.ok(steady.give(7) < paceOf([]).give(7)) // knowing you helps
})
