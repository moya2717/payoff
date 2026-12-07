import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { budgetInsights } from "./insights.js"

class MemoryStorage {
  #items = new Map()
  getItem(key) { return this.#items.get(key) ?? null }
  setItem(key, value) { this.#items.set(key, String(value)) }
}

const household = () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Me", frequency: "monthly", paycheck: 5000, firstDay: 1 })
  ledger.save("bills", { name: "Rent", amount: 1800, dueDay: 1 })
  ledger.save("bills", { name: "Phone", amount: 90, dueDay: 12 })
  ledger.save("spending", { name: "Groceries", amount: 700 })
  ledger.save("cards", { name: "Visa", balance: 6000, apr: 26, minimumPayment: 150, creditLimit: 8000 })
  return ledger
}

test("insights put problems first and keep it short", () => {
  const ledger = household()
  ledger.save("cards", { id: ledger.all("cards")[0].id, monthlyCharges: 200 })
  ledger.checkIn({ accounts: { checking: 500, savings: 300 } })

  const insights = budgetInsights(ledger)
  assert.ok(insights.length <= 6)
  assert.deepEqual(insights.map(i => i.tone), [...insights.map(i => i.tone)].sort((a, b) => ["warn", "good", "info"].indexOf(a) - ["warn", "good", "info"].indexOf(b)))
  assert.match(insights[0].text, /New charges add \$200\.00|Savings are at \$300\.00/)
  assert.ok(insights.some(i => /debt-free by/.test(i.text)))
  assert.ok(insights.some(i => /75% of your credit/.test(i.text)))
  assert.ok(insights.some(i => /Bills take 38% of take-home pay\. The biggest is Rent/.test(i.text)))
})

test("insights notice an overspent budget", () => {
  const ledger = household()
  ledger.save("spending", { name: "Everything else", amount: 4000 })
  assert.match(budgetInsights(ledger)[0].text, /more than take-home pay/)
})
