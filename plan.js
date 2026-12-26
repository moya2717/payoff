// The plan behind Today's answer: the order your cards go in, what each one
// gets this month, and what would get you out sooner.

import { STRATEGIES, minimumCentsFor } from "./payoff_plan.js"
import { html, money, percent, monthYear, duration, ordinal } from "./helpers.js"
import { bossPanel } from "./trophies.js"
import { oddsPanel } from "./odds.js"

export function renderPlan(ledger) {
  if (ledger.debtTotal <= 0) return emptyState(ledger)

  const plan = ledger.plan()
  const alternative = ledger.plan(ledger.strategy === "avalanche" ? "snowball" : "avalanche")
  const minimumsOnly = ledger.minimumsOnlyPlan()

  return html`
    ${planAlerts(plan, ledger)}
    ${oddsPanel(plan)}
    ${strategyPicker(plan, alternative)}
    ${bossPanel(plan)}
    ${payoffOrder(plan)}
    ${versusMinimums(plan, minimumsOnly)}
    ${ledger.payroll.isDated ? thisMonth(plan, ledger) : ""}
    ${whatIf(ledger, plan)}
    ${monthlyAmount(ledger, plan)}
    ${extraMoney(ledger)}
  `
}

export function emptyState(ledger) {
  const hasCards = ledger.all("cards").length > 0

  return html`
    <section class="empty">
      <div class="emoji">${hasCards ? "🎉" : "💳"}</div>
      <h2>${hasCards ? "You're debt-free!" : "Let's build your payoff plan"}</h2>
      <p>${hasCards
        ? "Every card has a zero balance. Keep it that way."
        : "Add your take-home pay, bills, and spending budget, then your credit cards. Payoff works out exactly how much to send to each card."}</p>
      ${hasCards ? html`<button class="primary wide" data-action="tab" data-tab="cards">See your trophies 🏆</button>` : html`
        <button class="primary wide" data-action="tab" data-tab="budget">1. Set up your budget</button>
        <button class="secondary wide" data-action="new" data-kind="cards">2. Add a credit card</button>
      `}
    </section>
  `
}

// What's holding the plan back. Anything that needs doing now is on Today.
function planAlerts(plan, ledger) {
  const messages = []

  if (ledger.income <= 0 && ledger.data.debtPayment === null) {
    messages.push(html`<div class="alert"><strong>Add your income.</strong> Until then, this plan assumes you pay only the minimums. <a href="#budget" data-action="tab" data-tab="budget">Set up your budget →</a></div>`)
  }

  if (plan.chargesTotal > 0) {
    const without = ledger.plan(plan.strategy, { charges: false })
    const months = plan.paysOff ? plan.monthsToFreedom - without.monthsToFreedom : null
    const interest = plan.totalInterest - without.totalInterest
    messages.push(html`<div class="alert bad"><strong>New charges add ${money(plan.chargesTotal)} of fresh debt every month.</strong> ${
      months === null
        ? without.paysOff ? html`They're why you can't get ahead. Without them you'd be debt-free by ${monthYear(without.debtFreeOn)}.` : ""
        : months > 0
          ? html`Without them you'd be out <strong>${duration(months)} sooner</strong>${interest >= 1 ? html` and pay ${money(interest, { whole: true })} less interest` : ""}.`
          : ""} Cut that spending, or add it to your Budget tab and pay with debit.</div>`)
  }

  for (const { card, endsOn, remaining } of plan.promoWarnings) {
    messages.push(html`<div class="alert"><strong>${card.name}'s promo rate ends ${monthYear(endsOn)}.</strong> About ${money(remaining, { whole: true })} will still be owed when the APR jumps to ${percent(card.apr)}. If it's a <em>deferred-interest</em> store card, you could be charged all the back interest too, so pay it off before the promo ends.</div>`)
  }

  return messages
}

function strategyPicker(plan, alternative) {
  const current = STRATEGIES[plan.strategy]
  const difference = alternative.totalInterest - plan.totalInterest

  let comparison = ""
  if (plan.paysOff && alternative.paysOff && Math.abs(difference) >= 1) {
    comparison = difference > 0
      ? html`Saves <strong>${money(difference, { whole: true })}</strong> in interest compared to ${STRATEGIES[alternative.strategy].name}.`
      : html`Costs <strong>${money(-difference, { whole: true })}</strong> more interest than ${STRATEGIES[alternative.strategy].name}${quickerWin(plan, alternative)}.`
  } else if (plan.paysOff && alternative.paysOff) {
    comparison = "With these cards, both strategies cost about the same."
  }

  return html`
    <section>
      <div class="segmented" role="tablist">
        ${Object.entries(STRATEGIES).map(([key, strategy]) => html`
          <button role="tab" aria-selected="${key === plan.strategy}" data-action="strategy" data-strategy="${key}">${strategy.name}</button>
        `)}
      </div>
      <p class="note">${current.summary} ${comparison}</p>
    </section>
  `
}

// What each card gets this month, and why. It's on Today instead until we know
// your paydays, since there's no paycheck checklist to follow yet.
export function thisMonth(plan, ledger) {
  const payments = [...plan.thisMonth].sort((a, b) => (a.card.dueDay || 99) - (b.card.dueDay || 99))
  const focus = plan.focusIn(0)
  const paid = ledger.paidToCardsIn()

  return html`
    <section>
      <h3>${plan.paidNow > 0 ? "Still to pay this month" : "Pay this month"}</h3>
      <ul class="list">
        ${payments.map(({ card, amount, rate }) => {
          const minimum = paid.minimumsLeft[card.id] ?? minimumCentsFor(card) / 100
          const paysOff = amount > 0 && amount >= card.balance
          const isFocus = card.id === focus?.id
          const sent = paid.byCard.get(card.id)

          return html`
            <li class="row ${isFocus ? "focus" : ""}" data-action="edit" data-kind="cards" data-id="${card.id}">
              <div>
                <strong>${card.name}</strong>
                ${isFocus ? html`<span class="badge">Focus</span>` : ""}
                <small>${[card.dueDay ? `Due the ${ordinal(card.dueDay)}` : null, `${percent(rate)} APR`].filter(Boolean).join(" · ")}</small>
                <small class="reason">${reason(plan, card, { amount, minimum, paysOff, isFocus })}</small>
                ${sent ? html`<small class="paid">✓ ${money(sent)} paid this month</small>` : ""}
              </div>
              <span class="amount">${money(amount)}</span>
            </li>
          `
        })}
        ${plan.paidNow > 0 ? html`<li class="row"><span>Already paid</span><span class="amount">${money(plan.paidNow)}</span></li>` : ""}
        <li class="row total"><span>${plan.paidNow > 0 ? "Still to pay" : "Total"}</span><span class="amount">${money(plan.months[0]?.paidCents / 100)}</span></li>
      </ul>
    </section>
  `
}

function reason(plan, card, { amount, minimum, paysOff, isFocus }) {
  const isFirst = card.id === plan.topPriority?.id
  const waiting = "It gets the extra money once higher-priority cards are paid off."

  if (amount === 0) return isFirst ? "Done for this month." : `Done for this month. ${waiting}`
  if (paysOff) return "Pays it off in full 🎉"
  if (isFocus) {
    return plan.strategy === "avalanche"
      ? `Highest rate, so every extra dollar goes here (${money(amount - minimum)} over the minimum).`
      : `Smallest balance, so every extra dollar goes here (${money(amount - minimum)} over the minimum).`
  }
  if (plan.pastDueCents.has(card.id)) return "Catches up the payment you missed, late fee included, and covers this month's minimum."
  if (amount > minimum) return "Leftover money after the focus card is paid off."
  return `Minimum only. ${isFirst ? "It's first in line, but there's no extra money for it this month." : waiting}`
}

function quickerWin(plan, alternative) {
  const [mine, theirs] = [firstWin(plan), firstWin(alternative)]
  return mine < theirs ? `, but your first card is gone in ${duration(mine)} instead of ${duration(theirs)}` : ""
}

function firstWin(plan) {
  return Math.min(...plan.cards.map(card => plan.payoffMonthFor(card.id) ?? Infinity)) + 1
}

function monthlyAmount(ledger, plan) {
  const chosen = ledger.data.debtPayment

  return html`
    <section>
      <h3>Toward cards each month</h3>
      <div class="card-panel">
        <dl class="breakdown">
          <div><dt>Regular paychecks</dt><dd>${money(ledger.income)}</dd></div>
          <div><dt>Bills</dt><dd>−${money(ledger.billsTotal)}</dd></div>
          <div><dt>Savings</dt><dd>−${money(ledger.savingsTotal)}</dd></div>
          <div><dt>Spending</dt><dd>−${money(ledger.spendingTotal)}</dd></div>
          <div class="sum"><dt>Left over</dt><dd>${money(ledger.leftover)}</dd></div>
        </dl>
        <label class="field inline">
          <span>Put toward cards</span>
          <input data-setting="debtPayment" inputmode="decimal" value="${chosen ?? ""}" placeholder="${Math.max(0, ledger.leftover).toFixed(2)}" autocomplete="off">
        </label>
        <small class="note">${ledger.payroll.isDated
          ? html`Leave blank to follow your paychecks: this month they leave <strong>${money(plan.budgetThisMonth)}</strong> for cards. It changes month to month as bills land. `
          : "Leave blank to use everything left over. "}Your minimums total ${money(plan.minimumsTotal / 100)}.</small>
      </div>
    </section>
  `
}

function whatIf(ledger, plan) {
  return html`
    <section>
      <h3>What if I paid more?</h3>
      <div class="card-panel">
        <label class="field inline">
          <span>Extra each month (type it or slide)</span>
          <div class="whatif-row">
            <input type="range" min="0" max="1000" step="25" value="0" data-whatif aria-label="Extra payment per month">
            <input data-whatif-input inputmode="decimal" placeholder="$0" aria-label="Extra payment per month" autocomplete="off">
          </div>
        </label>
        <p class="whatif" data-whatif-result>${renderWhatIf(ledger, plan, 0)}</p>
      </div>
    </section>
  `
}

// Re-rendered live as the slider moves, without redrawing the page.
export function renderWhatIf(ledger, base, extra) {
  if (extra <= 0) return "Slide to see what finding a little more money each month would do. Even $50 adds up."

  const faster = ledger.plan(base.strategy, { extraMonthly: extra })
  const weekly = money(extra * 12 / 52, { whole: true })

  if (!faster.paysOff) return html`Still not enough to outpace the interest. Try more.`
  if (!base.paysOff) return html`<strong>That turns it around.</strong> You'd be debt-free by <strong>${monthYear(faster.debtFreeOn)}</strong>. That's about ${weekly} a week.`

  const months = base.monthsToFreedom - faster.monthsToFreedom
  const saved = base.totalInterest - faster.totalInterest
  return html`Debt-free by <strong>${monthYear(faster.debtFreeOn)}</strong>${months > 0 ? html`, <strong>${duration(months)} sooner</strong>,` : ""} and <strong>${money(saved, { whole: true })} less interest</strong>. That's about ${weekly} a week. ${ledger.followsPaychecks
    ? "Trim your spending budget by that much and the plan picks it up automatically."
    : html`Find it in your budget, then raise "Put toward cards" below.`}`
}

function extraMoney(ledger) {
  const extra = ledger.extraMoney()
  if (extra.length === 0) return ""

  return html`
    <section>
      <h3>Extra money coming <a href="#budget" data-action="tab" data-tab="budget">Edit</a></h3>
      <ul class="list">
        ${extra.map(item => html`
          <li class="row">
            <div><strong>${item.name}</strong><small>${monthYear(item.on)}</small></div>
            <span class="amount">+${money(item.amount)}</span>
          </li>
        `)}
      </ul>
      <p class="note">Already in your plan: each one goes to the focus card the month it arrives.</p>
    </section>
  `
}

function payoffOrder(plan) {
  const cards = [...plan.cards].sort((a, b) => (plan.payoffMonthFor(a.id) ?? Infinity) - (plan.payoffMonthFor(b.id) ?? Infinity))

  return html`
    <section>
      <h3>Payoff order</h3>
      <ol class="list timeline">
        ${cards.map(card => {
          const month = plan.payoffMonthFor(card.id)
          return html`
            <li class="row">
              <div><strong>${card.name}</strong><small>${money(card.balance)} at ${percent(card.apr)}</small></div>
              <div class="right"><strong>${monthYear(plan.payoffDateFor(card.id))}</strong><small>${month === undefined ? "" : `in ${duration(month + 1)}`}</small></div>
            </li>
          `
        })}
      </ol>
    </section>
  `
}

function versusMinimums(plan, minimumsOnly) {
  if (!plan.paysOff) return ""

  const saved = minimumsOnly.totalInterest - plan.totalInterest
  const body = minimumsOnly.paysOff
    ? html`Paying only the minimums would take <strong>${duration(minimumsOnly.monthsToFreedom)}</strong> and cost <strong>${money(minimumsOnly.totalInterest, { whole: true })}</strong> in interest.${saved >= 1 ? html` This plan saves you <strong>${money(saved, { whole: true })}</strong>.` : ""}`
    : html`Paying only the minimums, you'd <strong>never</strong> pay these cards off. Interest outpaces the payments.`

  return html`<section><p class="callout">${body}</p></section>`
}
