// How to use each paycheck: what it has to cover before the next payday
// (anyone's), and where the leftover goes.

import { addMonths, firstOfMonth, startOfDay, addDays } from "./pay_schedule.js"
import { html, money } from "./helpers.js"

export function renderPaychecks(ledger, { monthOffset = 0 } = {}) {
  const payroll = ledger.payroll
  if (!payroll.isDated) return setUp(ledger)

  const month = addMonths(firstOfMonth(new Date()), monthOffset)
  const { checks } = ledger.paychecks(month)
  const focus = ledger.debtTotal > 0 ? ledger.plan().focusIn(monthOffset) : null
  const extras = payroll.extraPaychecks(month, 1)
  const showNames = payroll.schedules.length > 1

  return html`
    <section class="month-nav">
      <button class="link" data-action="month" data-step="-1" aria-label="Previous month" ${monthOffset <= -1 ? html`disabled` : ""}>‹</button>
      <div>
        <h2>${month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</h2>
        <small>${checks.length} paycheck${checks.length === 1 ? "" : "s"} · ${money(checks.reduce((sum, c) => sum + c.amount, 0))}</small>
      </div>
      <button class="link" data-action="month" data-step="1" aria-label="Next month" ${monthOffset >= 11 ? html`disabled` : ""}>›</button>
    </section>

    ${extras.map(extra => html`<div class="alert good"><strong>Extra paycheck month!</strong> ${showNames ? `${extra.name} comes` : "You get paid"} ${extra.perMonth + extra.count} times this month. The budget counts ${extra.perMonth}, so the extra ${money(extra.amount)} goes to your cards.</div>`)}

    ${checks.map(check => renderCheck(check, focus, showNames))}

    <section>
      <p class="note">Each paycheck pays for everything due from that payday until the day before the next one. That's why a late-month check often covers next month's rent. Leftovers differ from check to check because bills don't land evenly, and your payoff plan follows these exact amounts.</p>
      <button class="secondary wide" data-action="calendar">Add paydays and due dates to Calendar</button>
    </section>
  `
}

function renderCheck(check, focus, showNames) {
  const past = check.until <= startOfDay(new Date())
  const lastDay = addDays(check.until, -1)

  return html`
    <section class="check ${past ? "past" : ""}">
      <div class="check-head">
        <div>
          <strong>${weekdayDate(check.payday)}</strong>
          ${showNames ? html`<small class="who">${check.sources.map(source => source.name).join(" + ")}</small>` : ""}
          <small>Covers ${shortDate(check.payday)} – ${shortDate(lastDay)}</small>
        </div>
        <span class="amount">${money(check.amount)}</span>
      </div>
      <ul class="list">
        ${check.items.map(item => html`
          <li class="row" data-action="edit" data-kind="${item.kind === "card" ? "cards" : "bills"}" data-id="${item.record.id}">
            <div>
              <strong>${item.record.name}${item.kind === "card" ? " minimum" : ""}</strong>
              <small>${item.due ? `Due ${weekdayDate(item.due)}` : "No due date set"}</small>
            </div>
            <span class="amount">−${money(item.amount)}</span>
          </li>
        `)}
        ${check.saving > 0 ? html`
          <li class="row">
            <div><strong>Savings</strong><small>${check.days} days of your savings goals</small></div>
            <span class="amount">−${money(check.saving)}</span>
          </li>` : ""}
        <li class="row">
          <div><strong>Everyday spending</strong><small>${check.days} days of your spending budget</small></div>
          <span class="amount">−${money(check.spending)}</span>
        </li>
        ${check.leftover < 0 ? html`
          <li class="row short">
            <div><strong>Short by ${money(-check.leftover)}</strong><small>Covered by money held back from your previous check.</small></div>
            <span class="amount">${money(0)}</span>
          </li>` : ""}
        ${check.hold > 0 ? html`
          <li class="row hold">
            <div><strong>Keep in checking</strong><small>A check coming up is short. This covers it.</small></div>
            <span class="amount">${money(check.hold)}</span>
          </li>` : ""}
        ${check.send > 0 || check.leftover >= 0 ? html`
          <li class="row leftover">
            <div>
              <strong>${focus ? html`Send to ${focus.name}` : "Left over"}</strong>
              <small>${focus ? "Your focus card. Pay it as soon as this check lands." : "Keep it as a buffer, or save it."}</small>
            </div>
            <span class="amount">${money(check.send)}</span>
          </li>` : ""}
      </ul>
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
