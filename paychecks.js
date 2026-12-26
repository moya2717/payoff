// How to use each paycheck: what it has to cover before the next payday
// (anyone's), and where the leftover goes. It's also your checklist: tick
// each thing off as you pay it, and your balances update themselves. Today shows
// the check you're living on; this screen has every month's.

import { addMonths, firstOfMonth, startOfDay, addDays, parseDate } from "./pay_schedule.js"
import { html, money, brief, shortDate, weekdayDate, plural, sum, longMonthYear } from "./helpers.js"
import { FORMS, sheet, renderFields } from "./forms.js"

export function renderPaychecks(ledger, { monthOffset = 0 } = {}) {
  const payroll = ledger.payroll
  if (!payroll.isDated) return html`${backToToday}${paydaysNeeded(ledger)}`

  const month = addMonths(firstOfMonth(new Date()), monthOffset)
  const checks = ledger.checksIn(month)
  const extras = payroll.extraPaychecks(month, 1)
  const current = ledger.currentCheck()

  return html`
    ${backToToday}

    <section class="month-nav">
      <button class="link" data-action="month" data-step="-1" aria-label="Previous month" ${monthOffset <= -1 ? html`disabled` : ""}>‹</button>
      <div>
        <h2>${longMonthYear(month)}</h2>
        <small>${plural(checks.length, "paycheck")} · ${money(sum(checks, "amount"))}</small>
      </div>
      <button class="link" data-action="month" data-step="1" aria-label="Next month" ${monthOffset >= 11 ? html`disabled` : ""}>›</button>
    </section>

    ${extras.map(extra => html`<div class="alert good"><strong>Extra paycheck month!</strong> ${payroll.schedules.length > 1 ? `${extra.name} comes` : "You get paid"} ${extra.perMonth + extra.count} times this month. The budget counts ${extra.perMonth}, so the extra ${money(extra.amount)} goes to your cards.</div>`)}

    ${checks.map(check => renderCheck(ledger, check, { isCurrent: +check.payday === +current?.payday }))}

    <section>
      ${howToCheckOff}
      <p class="note">Each paycheck pays for everything due from that payday until the day before the next one. That's why a late-month check often covers next month's rent. Leftovers differ from check to check because bills don't land evenly, and your payoff plan follows these exact amounts.</p>
      <button class="secondary wide" data-action="calendar">Add paydays and due dates to Calendar</button>
    </section>
  `
}

const backToToday = html`
  <section class="subnav">
    <button class="link" data-action="tab" data-tab="today">‹ Today</button>
  </section>
`

export const howToCheckOff = html`<p class="note">Tap ○ when you pay something (or when a paycheck lands) and Payoff updates your checking balance and the card. Tap the line instead to change the amount or date, or to undo it.</p>`

export function renderCheck(ledger, check, { isCurrent }) {
  const showNames = ledger.payroll.schedules.length > 1
  const receipt = ledger.receiptFor(check)
  const steps = ledger.checklist(check)
  const stepFor = item => steps.find(step => step.item === item)
  const savings = steps.filter(step => step.type === "savings")
  const extras = steps.filter(step => step.type === "extra")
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
        ${savings.map(step => stepRow(step, step.name, step.refId ? raceProgress(ledger, step) : `${check.days} days of your savings goals`))}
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
        ${extras.map((extra, i) => stepRow(extra, extra.payment ? extra.payment.name : extra.name.replace("Extra", "Send"), i === 0 ? "Your focus card. Pay it as soon as this check lands." : "Next in line, now that the card above has all it needs.", "leftover"))}
        ${check.spare > 0 || extras.length === 0 && check.leftover >= 0 ? html`
          <li class="row leftover">
            <span class="tick-space"></span>
            <div class="grow"><strong>Left over</strong><small>Keep it as a buffer, or save it.</small></div>
            <span class="amount">${money(check.spare)}</span>
          </li>` : ""}
      </ul>
    </section>
  `
}

function raceProgress(ledger, { refId }) {
  const fund = ledger.raceFund(refId)
  return fund ? `${brief(fund.saved)} of ${brief(fund.cost)} so far, for ${shortDate(fund.on)}` : ""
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

// Until we know every payday, there are no paychecks to lay out.
export function paydaysNeeded(ledger) {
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

const EFFECTS = {
  paycheck: "Adds it to checking.",
  bill: "Takes it out of checking.",
  card: "Takes it out of checking and lowers the card's balance.",
  pastdue: "Takes it out of checking and lowers the card's balance. Your card counts as caught up.",
  extra: "Takes it out of checking and lowers the card's balance.",
  savings: "Moves it from checking to savings."
}

// Checking something off with the real amount and date, or changing what you entered.
export function renderPaymentForm(step, { tracksChecking = false, today }) {
  const { key, type, name, refId, payment } = step
  const received = type === "paycheck"
  const fields = FORMS.payment.fields.map(field => field.name === "amount" && received ? { ...field, label: "Amount received" } : field)
  const record = { ...step, amount: payment?.amount ?? step.amount, on: payment?.on ?? today }
  const editKind = { bill: "bills", card: "cards", pastdue: "cards" }[type]
  const effect = tracksChecking ? EFFECTS[type]
    : ["card", "extra", "pastdue"].includes(type) ? "Lowers the card's balance. Add your checking balance and Payoff will track it too."
    : "Add your checking balance, and Payoff keeps it up to date as you check things off."

  return sheet("payment", { title: name, submit: received ? "Received" : "Paid" }, html`
    <div class="fields">${renderFields(fields, record)}</div>
    <p class="note">${effect}</p>
    ${payment ? html`<button type="button" class="danger wide" data-action="undo-payment" data-key="${key}">${received ? "Not received yet" : "Not paid yet"}</button>` : ""}
    ${editKind ? html`<button type="button" class="secondary wide" data-action="edit" data-kind="${editKind}" data-id="${refId}">Edit ${type === "bill" ? "bill" : "card"} details</button>` : ""}
  `)
}
