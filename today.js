// The home screen: what do I do today? Anything urgent comes first, then your
// debt-free date, the money forecast (running out counts as urgent), what's safe to
// spend, and what this paycheck still has to pay.

import { html, money, monthYear, shortDate, weekdayDate, duration } from "./helpers.js"
import { emptyState, thisMonth } from "./plan.js"
import { renderCheck, paydaysNeeded, howToCheckOff } from "./paychecks.js"
import { MoneyForecast } from "./money_forecast.js"
import { forecastPanel } from "./forecast.js"
import { lateAdvice } from "./cards.js"
import { winsLine, recapBanner } from "./trophies.js"

export function renderToday(ledger) {
  const plan = ledger.debtTotal > 0 ? ledger.plan() : null
  const forecast = new MoneyForecast(ledger)
  const runsOut = forecast.isKnown && forecast.shortfall

  return html`
    ${plan ? todaysAlerts(plan, ledger) : ""}
    ${runsOut ? forecastPanel(forecast) : ""}
    ${recapBanner(ledger)}
    ${plan ? hero(plan, ledger) : emptyState(ledger)}
    ${runsOut ? "" : forecastPanel(forecast)}
    ${ledger.payroll.isDated ? html`
      ${safeToSpend(ledger)}
      ${thisPaycheck(ledger)}
    ` : plan ? html`
      ${thisMonth(plan, ledger)}
      ${paydaysNeeded(ledger)}
    ` : ""}
  `
}

function todaysAlerts(plan, ledger) {
  const messages = []
  const dated = ledger.payroll.isDated

  for (const { card, status } of ledger.lateCards()) {
    messages.push(html`<div class="alert bad"><strong>${card.name}'s ${shortDate(status.missed[0])} payment was missed.</strong> ${lateAdvice(card, status)}${dated ? " It's first on the checklist below." : ""}</div>`)
  }

  const soon = ledger.all("cards").map(card => ({ card, status: ledger.statusFor(card) })).filter(({ status }) => status?.state === "due" && status.daysLeft <= 3)
  if (soon.length) {
    const when = days => days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`
    messages.push(html`<div class="alert"><strong>Coming due:</strong> ${soon.map(({ card, status }, i) => html`${i ? ", " : ""}${card.name} ${money(status.amount)} ${when(status.daysLeft)}`)}.${dated ? html` Check it off on <a href="#paychecks" data-action="tab" data-tab="paychecks">its paycheck</a> once it's paid.` : ""}</div>`)
  }

  const days = ledger.daysSinceCheckIn()
  if (days === null || days > 35) {
    messages.push(html`<div class="alert"><strong>Time for a check-in.</strong> Type in your card balances from your statements (and checking, if you like) so the plan matches reality. <a href="#cards" data-action="check-in">Check in →</a></div>`)
  }

  if (ledger.leftover < 0 && (ledger.income > 0 || ledger.data.debtPayment !== null)) {
    messages.push(html`<div class="alert bad"><strong>You're ${money(-ledger.leftover)} short each month.</strong> Your savings, bills, and spending add up to more than your income.</div>`)
  }

  if (plan.shortfall > 0 && ledger.income > 0) {
    messages.push(html`<div class="alert bad"><strong>Minimums cost ${money(plan.shortfall)} more than you've set aside.</strong> Missing a minimum means late fees and a penalty APR, so this plan assumes you pay every minimum (${money(plan.budgetThisMonth)} total).</div>`)
  }

  return messages
}

function hero(plan, ledger) {
  if (!plan.paysOff) {
    return html`
      <section class="hero bad">
        <p class="eyebrow">At this pace</p>
        <h2>These cards never get paid off</h2>
        <p>Interest is growing faster than your payments. Put more toward your cards each month.</p>
      </section>
    `
  }

  return html`
    <section class="hero">
      <p class="eyebrow">Debt-free by</p>
      <h2>${monthYear(plan.debtFreeOn)}</h2>
      <dl class="stats">
        <div><dt>Debt</dt><dd>${money(ledger.debtTotal, { whole: true })}</dd></div>
        <div><dt>Time</dt><dd>${duration(plan.monthsToFreedom)}</dd></div>
        <div><dt>Interest</dt><dd>${money(plan.totalInterest, { whole: true })}</dd></div>
      </dl>
      ${progress(ledger)}
      ${winsLine(ledger)}
    </section>
  `
}

// Every dollar of debt you've knocked out since you started.
function progress(ledger) {
  const { paid, percent: done, start } = ledger.progress
  if (paid < 1) return ""

  return html`
    <div class="progress">
      <div class="meter" role="progressbar" aria-valuenow="${Math.round(done)}" aria-valuemin="0" aria-valuemax="100"><span style="width: ${Math.min(100, done)}%"></span></div>
      <small><strong>${money(paid, { whole: true })} paid off</strong> · ${Math.floor(done)}% of ${money(start, { whole: true })}</small>
    </div>
  `
}

// Your checking balance, minus what the current paycheck still has to pay.
function safeToSpend(ledger) {
  const safe = ledger.safeToSpend()

  if (!safe) {
    return html`
      <section class="card-panel intro">
        <strong>Track your checking account</strong>
        <p class="note">Type in your balance once. After that, every paycheck and payment you check off keeps it current, and Payoff shows what's safe to spend.</p>
        <button class="primary wide" data-action="check-in">Add balances</button>
      </section>
    `
  }

  const { amount, owed, fromCloset, check, received } = safe
  const tracksSavings = ledger.tracks("savings")

  return html`
    <section class="summary accounts">
      <p class="eyebrow">Safe to spend</p>
      <h2 class="${amount < 0 ? "bad" : ""}">${money(amount)}</h2>
      <p class="note">${check
        ? html`Checking minus ${money(owed)} this check still has to pay before ${weekdayDate(check.until)}${fromCloset ? `, and ${money(fromCloset)} of closet sales on its way to a card` : ""}.${received ? "" : html` <strong>Got paid?</strong> Tap ○ next to your ${shortDate(check.payday)} paycheck.`}`
        : "Your checking balance."}
        ${amount < 0 ? " You're short. Pay less to the focus card this time, or move money from savings." : ""}</p>
      <dl class="stats muted-stats">
        <div><dt>Checking</dt><dd>${money(ledger.data.accounts.checking)}</dd></div>
        ${tracksSavings ? html`<div><dt>Savings</dt><dd>${money(ledger.data.accounts.savings)}</dd></div>` : ""}
      </dl>
      <button class="link" data-action="check-in">Update balances</button>
    </section>
  `
}

// The check you're living on. The others are one tap away.
function thisPaycheck(ledger) {
  return html`
    <h3>This paycheck <a href="#paychecks" data-action="tab" data-tab="paychecks">All paychecks</a></h3>
    ${renderCheck(ledger, ledger.currentCheck(), { isCurrent: true })}
    ${howToCheckOff}
  `
}
