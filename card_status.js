// Where a card stands with its due date, worked out from its last payment.
//
// A payment counts toward the first due date on or after the day it was made.
// Any due date since then that's already passed was missed. A missed payment
// costs a late fee, and the clock matters: 30 days late, most issuers report it
// to the credit bureaus. 60 days late, many switch the card to a penalty APR.

import { minimumCentsFor } from "./payoff_plan.js"
import { dayInMonth, firstOfMonth, addMonths, addDays, startOfDay, parseDate, daysBetween } from "./pay_schedule.js"

export const DEFAULT_LATE_FEE = 30
const MOST_MISSED = 6

export function paymentStatus(card, now = new Date()) {
  const balance = Number(card.balance) || 0
  if (!card.dueDay || balance <= 0) return null

  const today = startOfDay(now)
  const minimum = minimumCentsFor(card) / 100
  const next = dueOnOrAfter(card.dueDay, today)
  const last = parseDate(card.lastPaymentOn)
  const lastAmount = Number(card.lastPaymentAmount) || 0

  if (!last) return { state: "unknown", next, minimum, daysLeft: daysBetween(today, next) }

  const covered = dueOnOrAfter(card.dueDay, last)
  const short = lastAmount < minimum - 0.005

  // This cycle's payment is already in.
  if (covered >= today) {
    if (!short) {
      const following = dueAfter(card.dueDay, covered)
      return { state: "paid", paidFor: covered, next: following, minimum, daysLeft: daysBetween(today, following) }
    }
    return { state: "due", next: covered, minimum, amount: round(minimum - lastAmount), partial: lastAmount, daysLeft: daysBetween(today, covered) }
  }

  const missed = []
  for (let due = short ? covered : dueAfter(card.dueDay, covered); due < today && missed.length < MOST_MISSED; due = dueAfter(card.dueDay, due)) {
    missed.push(due)
  }

  if (missed.length === 0) return { state: "due", next, minimum, amount: minimum, daysLeft: daysBetween(today, next) }

  const lateFee = Number(card.lateFee) || DEFAULT_LATE_FEE
  const pastDue = round(missed.length * minimum - (short ? lastAmount : 0))
  const fees = round(missed.length * lateFee)
  const daysLate = daysBetween(missed[0], today)

  return {
    state: "late",
    missed,
    daysLate,
    pastDue,
    fees,
    payNow: round(Math.min(balance + fees, pastDue + fees)),
    next,
    minimum,
    daysLeft: daysBetween(today, next),
    reportedOn: addDays(missed[0], 30),
    penaltyOn: addDays(missed[0], 60)
  }
}

export function dueOnOrAfter(dueDay, date) {
  const due = dayInMonth(firstOfMonth(date), dueDay)
  return due >= startOfDay(date) ? due : dayInMonth(addMonths(date, 1), dueDay)
}

function dueAfter(dueDay, due) { return dayInMonth(addMonths(due, 1), dueDay) }
function round(dollars) { return Math.round(dollars * 100) / 100 }
