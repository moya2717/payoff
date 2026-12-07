// How to use each paycheck: what it has to cover before the next payday
// (anyone's), and where the leftover goes. It's also your checklist: tick
// each thing off as you pay it, and your balances update themselves.

import { addMonths, firstOfMonth, startOfDay, addDays, parseDate } from "./pay_schedule.js"
import { html, money } from "./helpers.js"

export function renderPaychecks(ledger, { monthOffset = 0 } = {}) {
  const payroll = ledger.payroll
  if (!payroll.isDated) return setUp(ledger)

  const month = addMonths(firstOfMonth(new Date()), monthOffset)
  const { checks } = ledger.paychecks(month)
  const plan = ledger.debtTotal > 0 ? ledger.plan() : null
  const focus = plan ? plan.focusIn(monthOffset) ?? plan.topPriority : null
  const current = ledger.currentCheck()
  const extras = payroll.extraPaychecks(month, 1)
  const showNames = payroll.schedules.length > 1

  return html`
    ${accounts(ledger)}

    <section class="month-nav">
      <button class="link" data-action="month" data-step="-1" aria-label="Previous month" ${monthOffset <= -1 ? html`disabled` : ""}>‹</button>
      <div>
        <h2>${month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h2>
        <small>${checks.length} paycheck${checks.length === 1 ? "" : "s"} · ${money(checks.reduce((sum, c) => sum + c.amount, 0))}</small>
      </div>
      <button class="link" data-action="month" data-step="1" aria-label="Next month" ${monthOffset >= 11 ? html`disabled` : ""}>›</button>
    </section>

    ${extras.map(extra => html`<div class="alert good"><strong>Extra paycheck month!</strong> ${showNames ? `${extra.name} comes` : "You get paid"} ${extra.perMonth + extra.count} times this month. The budget counts ${extra.perMonth}, so the extra ${money(extra.amount)} goes to your cards.</div>`)}

    ${checks.map(check => renderCheck(ledger, check, { focus, showNames, isCurrent: +check.payday === +current?.payday }))}

    <section>
      <p class="note">Tap ○ when you pay something (or when a paycheck lands) and Payoff updates your checking balance and the card. Tap the line instead to change the amount or date, or to undo it.</p>
      <p class="note">Each paycheck pays for everything due from that payday until the day before the next one. That's why a late-month check often covers next month's rent. Leftovers differ from check to check because bills don't land evenly, and your payoff plan follows these exact amounts.</p>
      <button class="secondary wide" data-action="calendar">Add paydays and due dates to Calendar</button>
    </section>
  `
}

function renderCheck(ledger, check, { focus, showNames, isCurrent }) {
  const receipt = ledger.receiptFor(check)
  const steps = ledger.checklist(check, focus)
  const stepFor = item => steps.find(step => step.item === item)
  const savings = steps.find(step => step.type === "savings")
  const extra = steps.find(step => step.type === "extra")
  const paid = steps.filter(step => step.payment).length
  const allDone = receipt.payment && paid === steps.length
  const past = check.until <= startOfDay(new Date()) && allDone
  const lastDay = addDays(check.until, -1)

  return html`
    <section class="check ${past ? "past" : ""} ${isCurrent ? "current" : ""}">
      <div class="check-head ${receipt.payment ? "done" : ""}">
        ${tick(receipt)}
        <div class="grow" data-action="pay" ${stepData(receipt)}>
          <strong>${weekdayDate(check.payday)}</strong>
          ${isCurrent ? html`<span class="badge">Now</span>` : ""}
          ${showNames ? html`<small class="who">${check.sources.map(source => source.name).join(" + ")}</small>` : ""}
          <small>${receipt.payment
            ? `Received${receipt.payment.amount !== check.amount ? ` ${money(receipt.payment.amount)}` : ""} · ${paid} of ${steps.length} paid`
            : `Covers ${shortDate(check.payday)} – ${shortDate(lastDay)}`}</small>
        </div>
        <span class="amount">${money(check.amount)}</span>
      </div>
      <ul class="list">
        ${check.items.map(item => {
          const step = stepFor(item)
          if (!step) return ""
          if (item.kind === "pastdue") return stepRow(step, step.name, `Missed ${shortDate(item.due)}. Pay this first, as soon as you can.`, "short")
          return stepRow(step, `${item.record.name}${item.kind === "card" ? " minimum" : ""}`, item.due ? `Due ${weekdayDate(item.due)}` : "No due date set")
        })}
        ${savings ? stepRow(savings, "Savings", `${check.days} days of your savings goals`) : ""}
        <li class="row">
          <span class="tick-space"></span>
          <div class="grow"><strong>Everyday spending</strong><small>${check.days} days of your spending budget</small></div>
          <span class="amount">−${money(check.spending)}</span>
        </li>
        ${check.leftover < 0 ? html`
          <li class="row short">
            <span class="tick-space"></span>
            <div class="grow"><strong>Short by ${money(-check.leftover)}</strong><small>Covered by money held back from your previous check.</small></div>
            <span class="amount">${money(0)}</span>
          </li>` : ""}
        ${check.hold > 0 ? html`
          <li class="row hold">
            <span class="tick-space"></span>
            <div class="grow"><strong>Keep in checking</strong><small>A check coming up is short. This covers it.</small></div>
            <span class="amount">${money(check.hold)}</span>
          </li>` : ""}
        ${extra
          ? stepRow(extra, extra.payment ? extra.payment.name : `Send to ${focus.name}`, "Your focus card. Pay it as soon as this check lands.", "leftover")
          : check.send > 0 || check.leftover >= 0 ? html`
          <li class="row leftover">
            <span class="tick-space"></span>
            <div class="grow"><strong>Left over</strong><small>Keep it as a buffer, or save it.</small></div>
            <span class="amount">${money(check.send)}</span>
          </li>` : ""}
      </ul>
    </section>
  `
}

// A line you can check off. Tapping the circle marks it paid at the planned
// amount; tapping the line lets you enter what you actually paid.
function stepRow(step, title, detail, className = "") {
  const { payment } = step
  const differs = payment && step.amount > 0 && payment.amount !== step.amount

  return html`
    <li class="row step ${className} ${payment ? "done" : ""}" data-action="pay" ${stepData(step)}>
      ${tick(step)}
      <div class="grow">
        <strong>${title}</strong>
        <small>${payment ? `Paid ${shortDate(parseDate(payment.on))}${differs ? ` · planned ${money(step.amount)}` : ""}` : detail}</small>
      </div>
      <span class="amount">${className === "leftover" ? "" : "−"}${money(payment?.amount ?? step.amount)}</span>
    </li>
  `
}

function tick(step) {
  const done = Boolean(step.payment)
  const verb = step.type === "paycheck" ? "received" : "paid"
  return html`<button class="tick" data-action="toggle-paid" ${stepData(step)} aria-pressed="${done}" aria-label="${done ? `Undo ${verb}` : `Mark ${verb}`}: ${step.name}"></button>`
}

function stepData(step) {
  return html`data-key="${step.key}" data-type="${step.type}" data-ref="${step.refId ?? ""}" data-name="${step.name}" data-amount="${step.amount}" data-check="${step.check}"`
}

// Your checking balance, minus what the current paycheck still has to pay.
function accounts(ledger) {
  const safe = ledger.safeToSpend()

  if (!safe) {
    return html`
      <section class="card-panel intro">
        <strong>Track your checking account</strong>
        <p class="note">Type in your balance once. After that, every paycheck and payment you check off below keeps it current, and Payoff shows what's safe to spend.</p>
        <button class="primary wide" data-action="check-in">Add balances</button>
      </section>
    `
  }

  const { amount, owed, check, received } = safe
  const tracksSavings = ledger.tracks("savings")

  return html`
    <section class="summary accounts">
      <p class="eyebrow">Safe to spend</p>
      <h2 class="${amount < 0 ? "bad" : ""}">${money(amount)}</h2>
      <p class="note">${check
        ? html`Checking minus ${money(owed)} this check still has to pay before ${weekdayDate(check.until)}.${received ? "" : html` <strong>Got paid?</strong> Tap ○ next to your ${shortDate(check.payday)} paycheck.`}`
        : "Your checking balance."}
        ${amount < 0 ? " You're short. Pay less to the focus card this time, or move money from savings." : ""}</p>
      <dl class="stats">
        <div><dt>Checking</dt><dd>${money(ledger.data.accounts.checking)}</dd></div>
        ${tracksSavings ? html`<div><dt>Savings</dt><dd>${money(ledger.data.accounts.savings)}</dd></div>` : ""}
        <div><dt>Cards</dt><dd>${money(ledger.debtTotal)}</dd></div>
      </dl>
      <button class="link" data-action="check-in">Update balances</button>
    </section>
  `
}

function setUp(ledger) {
  const undated = ledger.payroll.schedules.filter(schedule => !schedule.isDated).map(schedule => schedule.name)

  return html`
    <section class="empty">
      <div class="emoji">💵</div>
      <h2>When does everyone get paid?</h2>
      <p>${undated.length
        ? `Add a payday for ${undated.join(" and ")} on the Budget tab, so Payoff can line up every check.`
        : "Add each paycheck in your household with its payday, and Payoff will show exactly which bills each check covers and how much is left for your cards."}</p>
      <button class="primary wide" data-action="tab" data-tab="budget">Set up income</button>
    </section>
  `
}

function weekdayDate(date) { return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) }
function shortDate(date) { return date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) }
