import { test } from "node:test"
import assert from "node:assert/strict"
import { paymentStatus, dueOnOrAfter } from "./card_status.js"

const visa = (lastPaymentOn, lastPaymentAmount = 50, extra = {}) =>
  ({ id: "v", name: "Visa", balance: 2000, apr: 24, minimumPayment: 50, dueDay: 22, lastPaymentOn, lastPaymentAmount, ...extra })
const today = new Date(2026, 11, 6)

test("due dates roll to next month once they've passed", () => {
  assert.deepEqual(dueOnOrAfter(22, today), new Date(2026, 11, 22))
  assert.deepEqual(dueOnOrAfter(3, today), new Date(2027, 0, 3))
  assert.deepEqual(dueOnOrAfter(6, today), new Date(2026, 11, 6))
  assert.deepEqual(dueOnOrAfter(31, new Date(2027, 1, 10)), new Date(2027, 1, 28))
})

test("paid last month on time: the next payment is coming up", () => {
  const status = paymentStatus(visa("2026-11-20"), today)
  assert.equal(status.state, "due")
  assert.deepEqual(status.next, new Date(2026, 11, 22))
  assert.equal(status.amount, 50)
  assert.equal(status.daysLeft, 16)
})

test("already paid this cycle: nothing due until next month", () => {
  const status = paymentStatus(visa("2026-12-02"), today)
  assert.equal(status.state, "paid")
  assert.deepEqual(status.paidFor, new Date(2026, 11, 22))
  assert.deepEqual(status.next, new Date(2027, 0, 22))
})

test("paid part of this cycle's minimum: the rest is still due", () => {
  const status = paymentStatus(visa("2026-12-02", 20), today)
  assert.equal(status.state, "due")
  assert.equal(status.amount, 30)
})

test("missed last month's due date: past due plus a late fee", () => {
  const status = paymentStatus(visa("2026-10-20"), today)
  assert.equal(status.state, "late")
  assert.deepEqual(status.missed, [new Date(2026, 10, 22)])
  assert.equal(status.daysLate, 14)
  assert.equal(status.pastDue, 50)
  assert.equal(status.fees, 30)
  assert.equal(status.payNow, 80)
  assert.deepEqual(status.reportedOn, new Date(2026, 11, 22))
})

test("paid less than the minimum before it was due counts as missed", () => {
  const status = paymentStatus(visa("2026-11-10", 20, { lateFee: 41 }), today)
  assert.equal(status.state, "late")
  assert.equal(status.pastDue, 30)
  assert.equal(status.payNow, 71)
})

test("two months missed", () => {
  const status = paymentStatus(visa("2026-09-15"), today)
  assert.equal(status.missed.length, 2)
  assert.equal(status.payNow, 160)
  assert.ok(status.daysLate > 30)
})

test("no last payment or no due day: we can't tell", () => {
  assert.equal(paymentStatus(visa(null), today).state, "unknown")
  assert.equal(paymentStatus(visa("2026-11-20", 50, { dueDay: null }), today), null)
  assert.equal(paymentStatus(visa("2026-11-20", 50, { balance: 0 }), today), null)
})

test("a payment the day after the due date is for the old bill, not the next one", () => {
  const status = paymentStatus(visa("2026-11-23"), today)
  assert.equal(status.state, "due")
  assert.deepEqual(status.next, new Date(2026, 11, 22))
})

test("a higher minimum on the new statement doesn't turn last month's payment into a missed one", () => {
  const raised = visa("2026-11-20", 50, { minimumPayment: 55, lastPaymentMinimum: 50 })
  assert.equal(paymentStatus(raised, today).state, "due")
  assert.equal(paymentStatus(raised, today).amount, 55)
})
