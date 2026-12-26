import { test } from "node:test"
import assert from "node:assert/strict"
import { upkeepSummary, byNewest } from "./upkeep.js"
import { Ledger } from "./ledger.js"
import { renderMaintenance } from "./maintenance.js"
import { buildExpenseReport } from "./expense_report.js"

class MemoryStorage {
  #items = new Map()
  getItem(key) { return this.#items.get(key) ?? null }
  setItem(key, value) { this.#items.set(key, String(value)) }
}

const NOW = new Date(2027, 2, 15) // Mar 15, 2027
const entries = [
  { date: "2027-03-01", name: "Oil change", amount: 80 },
  { date: "2027-01-20", name: "Tires", amount: 640 },
  { date: "2026-06-10", name: "Brakes", amount: 480 },
  { date: "2026-03-15", name: "Battery", amount: 200 }, // exactly a year ago: outside the last 12 months
  { date: "2027-04-01", name: "Scheduled service", amount: 300 } // future
]

test("totals this year, the last 12 months, and all time", () => {
  const summary = upkeepSummary(entries, NOW)

  assert.equal(summary.count, 5)
  assert.equal(summary.thisYear, 720)
  assert.equal(summary.lastTwelveMonths, 1200)
  assert.equal(summary.allTime, 1700)
  assert.equal(summary.monthlyAverage, 100)
})

test("an empty log is all zeros", () => {
  assert.deepEqual(upkeepSummary([], NOW), { count: 0, allTime: 0, thisYear: 0, lastTwelveMonths: 0, monthlyAverage: 0 })
})

test("sorts newest first", () => {
  assert.deepEqual([...entries].sort(byNewest).map(e => e.name), ["Scheduled service", "Oil change", "Tires", "Brakes", "Battery"])
})

test("deleting a thing deletes its maintenance log", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("assets", { name: "Car" })
  ledger.save("assets", { name: "House" })
  const [car, house] = ledger.all("assets")
  ledger.save("upkeep", { assetId: car.id, date: "2027-03-01", name: "Oil change", amount: 80 })
  ledger.save("upkeep", { assetId: house.id, date: "2027-02-01", name: "Plumber", amount: 250 })

  assert.equal(ledger.upkeepFor(car.id).length, 1)
  ledger.destroy("assets", car.id)

  assert.deepEqual(ledger.all("upkeep").map(e => e.name), ["Plumber"])
})

test("setting aside upkeep adds a spending category, then updates it", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("assets", { name: "Car" })
  const [car] = ledger.all("assets")

  ledger.setAsideFor(car.id, 85)
  ledger.setAsideFor(car.id, 110)

  assert.deepEqual(ledger.all("spending").map(s => [s.name, s.amount]), [["Car upkeep", 110]])
  assert.equal(ledger.spendingTotal, 110)
})

import { monthlySeries, totalsBy, guessCategory } from "./upkeep.js"

test("monthly series splits spending by category, oldest month first", () => {
  const entries = [
    { date: "2026-12-03", amount: 50, category: "health" },
    { date: "2026-12-10", amount: 300, category: "vehicle" },
    { date: "2026-11-15", amount: 25, category: "health" },
    { date: "2025-11-30", amount: 999, category: "vehicle" },
    { date: "", amount: 10, category: "other" }
  ]
  const series = monthlySeries(entries, entry => entry.category, new Date(2026, 11, 7), 12)

  assert.equal(series.length, 12)
  assert.deepEqual(series[0].month, new Date(2026, 0, 1))
  assert.deepEqual(series[11], { month: new Date(2026, 11, 1), total: 350, count: 2, byCategory: { health: 50, vehicle: 300 } })
  assert.equal(series[10].count, 1)
})

test("totals by key, biggest first", () => {
  const totals = totalsBy([{ amount: 5, k: "a" }, { amount: 20, k: "b" }, { amount: 10, k: "a" }], entry => entry.k)
  assert.deepEqual(totals, [{ key: "b", total: 20, count: 1 }, { key: "a", total: 15, count: 2 }])
})

test("older things get a sensible category from their name", () => {
  assert.equal(guessCategory("Honda Civic"), "vehicle")
  assert.equal(guessCategory("House"), "home")
  assert.equal(guessCategory("Planet Fitness"), "health")
  assert.equal(guessCategory("Guitar"), "other")
})

import { occurrences, recurringSummary } from "./upkeep.js"

test("a monthly membership counts every payment from when it started until today", () => {
  const gym = { id: "g", date: "2024-01-31", amount: 45, repeats: "monthly" }
  const paid = occurrences(gym, new Date(2026, 11, 7))

  assert.equal(paid.length, 35)
  assert.equal(paid[1].date, "2024-02-29")
  assert.equal(paid.at(-1).date, "2026-11-30")
  assert.ok(paid.every(payment => payment.recurring && payment.occurrenceOf === "g"))
  assert.deepEqual(recurringSummary(gym, new Date(2026, 11, 7)), { count: 35, total: 1575, perMonth: 45, since: new Date(2024, 0, 31), ended: null })
})

test("a membership that ended stops counting", () => {
  const paid = occurrences({ date: "2026-01-10", amount: 20, repeats: "monthly", endedOn: "2026-04-15" }, new Date(2026, 11, 7))
  assert.deepEqual(paid.map(p => p.date), ["2026-01-10", "2026-02-10", "2026-03-10", "2026-04-10"])
})

test("weekly and yearly repeat too; one-time entries are just themselves", () => {
  const now = new Date(2026, 11, 7)
  assert.equal(occurrences({ date: "2026-11-02", amount: 30, repeats: "weekly" }, now).length, 6)
  assert.equal(occurrences({ date: "2023-03-01", amount: 99, repeats: "yearly" }, now).length, 4)
  assert.equal(recurringSummary({ date: "2023-03-01", amount: 120, repeats: "yearly" }, now).perMonth, 10)
  const once = { date: "2026-01-01", amount: 5, repeats: "once" }
  assert.deepEqual(occurrences(once, now), [once])
  assert.deepEqual(occurrences({ date: "2027-01-01", amount: 5, repeats: "monthly" }, now), [])
})

test("membership payments add to spending but not to the visit count", () => {
  const now = new Date(2026, 11, 7)
  const entries = [...occurrences({ date: "2026-11-01", amount: 45, repeats: "monthly" }, now), { date: "2026-12-03", amount: 30 }]
  const series = monthlySeries(entries, () => "health", now, 12)
  assert.deepEqual([series[10].total, series[10].count, series[11].total, series[11].count], [45, 0, 75, 1])
})

test("a race is a kind of expense of its own, on the list and in the PDF", () => {
  const ledger = new Ledger(new MemoryStorage())
  const running = ledger.save("assets", { name: "Running", category: "hobby" })
  ledger.save("upkeep", { assetId: running.id, date: "2027-03-06", name: "Half marathon", type: "race", amount: 85 })

  assert.match(String(renderMaintenance(ledger, { assetId: running.id })), /Half marathon.*Race or competition/s)
  assert.match(Buffer.from(buildExpenseReport(ledger, { now: NOW })).toString("latin1"), /Race or competition/)
})
