import { test } from "node:test"
import assert from "node:assert/strict"
import { Ledger } from "../js/models/ledger.js"
import { buildCalendar } from "../js/models/calendar.js"

class MemoryStorage {
  #items = new Map()
  getItem(key) { return this.#items.get(key) ?? null }
  setItem(key, value) { this.#items.set(key, String(value)) }
}

const ledger = new Ledger(new MemoryStorage())
ledger.save("incomes", { name: "Me", frequency: "semimonthly", paycheck: 2500, firstDay: 15, secondDay: 31 })
ledger.save("bills", { name: "Rent, apartment 4B", amount: 1500, dueDay: 1 })
ledger.save("spending", { name: "Groceries", amount: 500 })
ledger.save("cards", { name: "Visa", balance: 2000, apr: 24, minimumPayment: 60, dueDay: 22 })

const ics = buildCalendar(ledger, { from: new Date(2027, 0, 10), months: 3 })
const events = ics.split("BEGIN:VEVENT").slice(1)

test("is a valid calendar with CRLF lines under 75 bytes", () => {
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/)
  assert.match(ics, /END:VCALENDAR\r\n$/)
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line)
})

test("includes bills with reminders, escaping punctuation", () => {
  const rent = events.filter(e => e.includes("SUMMARY:Rent\\, apartment 4B due: $1\\,500.00"))

  assert.equal(rent.length, 2) // Feb 1 and Mar 1; Jan 1 already passed
  assert.match(rent[0], /DTSTART;VALUE=DATE:20270201/)
  assert.match(rent[0], /TRIGGER:-P1DT15H/)
})

test("includes card payments with the plan's amount", () => {
  const visa = events.filter(e => e.includes("SUMMARY:Pay Visa:"))

  assert.match(visa[0], /DTSTART;VALUE=DATE:20270122/)
  assert.match(visa[0], /Focus card/)
})

test("includes paydays with what each check covers", () => {
  const paydays = events.filter(e => e.includes("SUMMARY:Payday: $2\\,500.00"))
  const unfolded = paydays[0].replace(/\r\n /g, "")

  assert.match(paydays[0], /DTSTART;VALUE=DATE:20270115/)
  assert.match(unfolded, /Visa minimum: \$60.00/)
  assert.match(unfolded, /Send to Visa: \$/)
})

test("leaves out anything already in the past", () => {
  assert.ok(!ics.includes("DTSTART;VALUE=DATE:202701010"))
  assert.ok(!ics.includes("DTSTART;VALUE=DATE:20270101"))
})
