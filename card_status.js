// Where a card stands with its due date, worked out from its last payment.
//
// A payment counts toward the first due date on or after the day it was made,
// unless that bill hasn't been sent yet: pay the day after your due date, and
// it's still last month's bill you're paying, with next month's still to come.
// Any due date since then that's already passed was missed. A missed payment
// costs a late fee, and the clock matters: 30 days late, most issuers report it
// to the credit bureaus. 60 days late, many switch the card to a penalty APR.

import { minimumFor } from "./payoff_plan.js"
import { dayInMonth, firstOfMonth, addMonths, addDays, startOfDay, parseDate, daysBetween, isoDate } from "./pay_schedule.js"
import { round } from "./helpers.js"

export const DEFAULT_LATE_FEE = 30
const MOST_MISSED = 6
// By law a bill arrives at least 21 days before it's due. Most come about 25 before.
const BILLED_DAYS_BEFORE = 25

export function paymentStatus(card, now = new Date()) {
  const balance = Number(card.balance) || 0
  if (!card.dueDay || balance <= 0) return null

  const today = startOfDay(now)
  const minimum = minimumFor(card)
  const next = dueOnOrAfter(card.dueDay, today)
  const last = parseDate(card.lastPaymentOn)
  const lastAmount = Number(card.lastPaymentAmount) || 0

  if (!last) return { state: "unknown", next, minimum, daysLeft: daysBetween(today, next) }

  const covered = dueCovered(card)
  // A new statement can raise the minimum. Last month's payment only had to
  // meet the one it was made for.
  const short = lastAmount < Math.min(minimum, card.lastPaymentMinimum ?? minimum) - 0.005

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

// The due date a card's last payment counts toward. A minimum you checked off
// says which one it was for; otherwise we go by the day you paid.
function dueCovered(card) { return parseDate(card.lastPaymentFor) ?? dueCoveredBy(card.dueDay, parseDate(card.lastPaymentOn)) }

function dueCoveredBy(dueDay, paidOn) {
  const due = dueOnOrAfter(dueDay, paidOn)
  return daysBetween(paidOn, due) > BILLED_DAYS_BEFORE ? dayInMonth(addMonths(due, -1), dueDay) : due
}

function dueAfter(dueDay, due) { return dayInMonth(addMonths(due, 1), dueDay) }

// A card's last payment says whether its due date is covered. Payments in
// the same cycle add up, so a minimum plus an extra counts as one payment.
// It remembers the minimum it was made for, since the next statement can raise it.
export function recordLastPayment(card, { amount, on, minimum, paidFor = null }) {
  const before = lastPaymentOf(card)
  const covers = card.dueDay ? parseDate(paidFor) ?? dueCoveredBy(card.dueDay, parseDate(on)) : null
  const covered = card.dueDay && before.on ? dueCovered(card) : null

  if (covers && +covers === +covered) {
    setLastPayment(card, { ...before, on: before.on > on ? before.on : on, amount: round((Number(before.amount) || 0) + amount), paidFor: isoDate(covers) })
  } else if (!(covered > covers)) { // paying an older bill doesn't undo a newer one
    setLastPayment(card, { on, amount, minimum, paidFor: covers && isoDate(covers) })
  }
  return { before, after: lastPaymentOf(card), covers: covers && isoDate(covers) }
}

export function unrecordLastPayment(card, payment) {
  const { before, after, covers } = payment.changes.lastPayment
  if (card.lastPaymentOn === after.on && Number(card.lastPaymentAmount) === after.amount) {
    setLastPayment(card, before)
  } else if (card.dueDay && card.lastPaymentOn && +dueCovered(card) === +(parseDate(covers) ?? dueCoveredBy(card.dueDay, parseDate(payment.on)))) {
    card.lastPaymentAmount = round(Math.max(0, (Number(card.lastPaymentAmount) || 0) - payment.amount))
  }
}

// When you type in a different last payment: the minimum it had to meet. If its
// due date has already passed, that's the minimum from before this edit, not
// the new statement's.
export function aboutLastPayment(existing, card) {
  if (!card.lastPaymentOn) return { lastPaymentMinimum: null, lastPaymentFor: null }
  if (existing?.lastPaymentOn === card.lastPaymentOn && Number(existing.lastPaymentAmount) === Number(card.lastPaymentAmount)) return {}

  const minimum = minimumFor(card)
  const passed = card.dueDay && dueCoveredBy(card.dueDay, parseDate(card.lastPaymentOn)) < startOfDay(new Date())
  return { lastPaymentMinimum: existing && passed ? Math.min(minimum, minimumFor(existing)) : minimum, lastPaymentFor: null }
}

function lastPaymentOf({ lastPaymentOn: on = null, lastPaymentAmount: amount = null, lastPaymentMinimum: minimum = null, lastPaymentFor: paidFor = null }) {
  return { on, amount, minimum, paidFor }
}
function setLastPayment(card, { on, amount, minimum = null, paidFor = null }) {
  Object.assign(card, { lastPaymentOn: on, lastPaymentAmount: amount, lastPaymentMinimum: minimum, lastPaymentFor: paidFor })
}
