import { test } from "node:test"
import assert from "node:assert/strict"
import { upkeepSummary, byNewest } from "../js/models/upkeep.js"
import { Ledger } from "../js/models/ledger.js"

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
