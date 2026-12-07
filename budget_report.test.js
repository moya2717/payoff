import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "./ledger.js"
import { buildBudgetReport } from "./budget_report.js"

class MemoryStorage {
  #items = new Map()
  getItem(key) { return this.#items.get(key) ?? null }
  setItem(key, value) { this.#items.set(key, String(value)) }
  removeItem(key) { this.#items.delete(key) }
}

const text = output => String(output)

test("the budget report is a PDF with the story on page one", () => {
  const ledger = new Ledger(new MemoryStorage())
  ledger.save("incomes", { name: "Paycheck", frequency: "monthly", paycheck: 4000, firstDay: 1 })
  ledger.save("bills", { name: "Rent", amount: 1500, dueDay: 1 })
  ledger.save("cards", { name: "Visa", balance: 3000, apr: 24, minimumPayment: 90, dueDay: 15, creditLimit: 5000 })
  const pdf = text(buildBudgetReport(ledger, { now: new Date(2026, 11, 7) }))

  assert.match(pdf, /^%PDF-/)
  for (const words of ["December 2026", "Where each dollar goes", "What stands out", "Your cards, in payoff order", "Monthly budget", "Visa", "Rent"]) {
    assert.ok(pdf.includes(words), words)
  }
  assert.match(pdf, /\/Count 2/)
})

test("an empty ledger still makes a tidy report", () => {
  const pdf = text(buildBudgetReport(new Ledger(new MemoryStorage()), { now: new Date(2026, 11, 7) }))
  assert.match(pdf, /^%PDF-/)
  assert.ok(pdf.includes("None yet"))
})
