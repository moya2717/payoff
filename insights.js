// A few plain-English observations about your money, most urgent first.
// Each one is something you can act on, or a win worth noticing.
// tone: "warn" (needs attention), "good" (a win), or "info".

import { dollars, monthYear } from "./report_parts.js"
import { duration } from "./helpers.js"

export function budgetInsights(ledger, { now = new Date(), limit = 6 } = {}) {
  const insights = []
  const add = (tone, text) => insights.push({ tone, text })
  const plan = ledger.debtTotal > 0 ? ledger.plan(ledger.strategy, { from: now }) : null

  for (const { card, status } of ledger.lateCards(now)) {
    add("warn", `${card.name}'s ${status.missed[0].toLocaleDateString("en-US", { month: "short", day: "numeric" })} payment was missed. Paying ${dollars(status.payNow)} now limits the damage.`)
  }

  if (ledger.income > 0 && ledger.leftover < 0) {
    add("warn", `Savings, bills, and spending come to ${dollars(-ledger.leftover)} more than take-home pay each month.`)
  }

  if (plan?.paysOff) {
    const minimums = ledger.minimumsOnlyPlan(now)
    const saved = minimums.paysOff ? minimums.totalInterest - plan.totalInterest : null
    add("good", `At this pace you're debt-free by ${monthYear(plan.debtFreeOn)}, paying ${dollars(plan.totalInterest, true)} in interest${saved > 1 ? `, ${dollars(saved, true)} less than paying only minimums` : ""}.`)

    const faster = ledger.plan(ledger.strategy, { extraMonthly: 100, from: now })
    const months = plan.monthsToFreedom - faster.monthsToFreedom
    const interest = plan.totalInterest - faster.totalInterest
    if (faster.paysOff && (months > 0 || interest >= 10)) {
      add("info", `An extra $100 a month would ${months > 0 ? `finish ${duration(months)} sooner and ` : ""}save ${dollars(interest, true)} in interest.`)
    }
  } else if (plan) {
    add("warn", "At the current pace the cards never get paid off: interest is outrunning payments.")
  }

  if (plan && plan.chargesTotal > 0) {
    add("warn", `New charges add ${dollars(plan.chargesTotal)} to your cards every month.`)
  }

  const limited = ledger.all("cards").filter(card => Number(card.creditLimit) > 0)
  if (limited.length) {
    const limitTotal = limited.reduce((sum, card) => sum + Number(card.creditLimit), 0)
    const used = limited.reduce((sum, card) => sum + (Number(card.balance) || 0), 0)
    const percent = Math.round(used / limitTotal * 100)
    if (percent > 30) add("info", `You're using ${percent}% of your credit. Paying down about ${dollars(used - limitTotal * 0.3, true)} more gets you under 30%, which usually lifts a credit score.`)
    else add("good", `You're using ${percent}% of your credit, under the 30% that helps a credit score.`)
  }

  const bills = ledger.all("bills")
  if (ledger.income > 0 && bills.length) {
    const biggest = [...bills].sort((a, b) => b.amount - a.amount)[0]
    add("info", `Bills take ${Math.round(ledger.billsTotal / ledger.income * 100)}% of take-home pay. The biggest is ${biggest.name} at ${dollars(biggest.amount)}.`)
  }

  if (ledger.knowsSavedSoFar) {
    const saved = ledger.savedSoFar
    if (saved < 1000) add("warn", `Savings are at ${dollars(saved)}. Building to $1,000 keeps a surprise bill off your cards.`)
    else add("good", `${dollars(saved, true)} in savings is a real cushion against surprises.`)
  }

  const { paid, percent } = ledger.progress
  if (paid >= 1) {
    const streak = ledger.streak.current
    add("good", `You've paid down ${dollars(paid, true)} (${Math.floor(percent)}%) since you started${streak > 1 ? `, with ${streak} months of on-time payments in a row` : ""}.`)
  }

  const upkeep = ledger.expenseSummary({}, now)
  if (upkeep.monthlyAverage >= 1) {
    add("info", `Maintenance and activities average ${dollars(upkeep.monthlyAverage)} a month over the last year.`)
  }

  for (const { card, endsOn, remaining } of plan?.promoWarnings ?? []) {
    add("warn", `${card.name}'s promo rate ends ${monthYear(endsOn)} with about ${dollars(remaining, true)} still owed.`)
  }

  const order = { warn: 0, good: 1, info: 2 }
  return insights.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, limit)
}
