// Money in and money out: paychecks, fixed bills, everyday spending, and
// one-time windfalls.

import { FREQUENCIES } from "../models/pay_schedule.js"
import { html, money, ordinal, monthYear, showDate } from "../helpers.js"

export function renderBudget(ledger) {
  const bills = [...ledger.all("bills")].sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99))
  const spending = [...ledger.all("spending")].sort((a, b) => b.amount - a.amount)

  return html`
    ${payPanel(ledger)}

    <section>
      <h3>Bills <span class="total">${money(ledger.billsTotal)}</span></h3>
      <ul class="list">
        ${bills.length ? bills.map(bill => html`
          <li class="row" data-action="edit" data-kind="bills" data-id="${bill.id}">
            <div><strong>${bill.name}</strong>${bill.dueDay ? html`<small>Due the ${ordinal(bill.dueDay)}</small>` : ""}</div>
            <span class="amount">${money(bill.amount)}</span>
          </li>
        `) : html`<li class="row muted">Rent, utilities, insurance, phone, subscriptions…</li>`}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="bills">Add bill</button>
      <p class="note">Don't list credit card payments here. The plan works those out for you.</p>
    </section>

    <section>
      <h3>Spending budget <span class="total">${money(ledger.spendingTotal)}</span></h3>
      <ul class="list">
        ${spending.length ? spending.map(item => html`
          <li class="row" data-action="edit" data-kind="spending" data-id="${item.id}">
            <strong>${item.name}</strong>
            <span class="amount">${money(item.amount)}</span>
          </li>
        `) : html`<li class="row muted">Groceries, gas, eating out, savings…</li>`}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="spending">Add spending category</button>
    </section>

    ${windfallsSection(ledger)}

    <section>
      <dl class="breakdown card-panel">
        <div><dt>Regular income</dt><dd>${money(ledger.income)}</dd></div>
        <div><dt>Bills + spending</dt><dd>−${money(ledger.billsTotal + ledger.spendingTotal)}</dd></div>
        <div class="sum ${ledger.leftover < 0 ? "bad" : ""}"><dt>Left for cards</dt><dd>${money(ledger.leftover)}</dd></div>
      </dl>
    </section>
  `
}

function payPanel(ledger) {
  const pay = ledger.data.pay
  const schedule = ledger.paySchedule
  const [first, second] = [pay.firstDay ?? "", pay.secondDay ?? ""]

  let when
  if (schedule.byInterval) {
    when = html`
      <label class="field">
        <span>A recent payday</span>
        <input data-setting="pay.payday" data-format="date" inputmode="numeric" placeholder="MM/DD/YYYY" value="${showDate(pay.payday)}" autocomplete="off">
        <small>Any past or upcoming payday, like 12/04/2026. We count every ${schedule.rule.everyDays === 7 ? "week" : "two weeks"} from it.</small>
      </label>`
  } else if (schedule.frequency === "semimonthly") {
    when = html`
      <div class="pair">
        <label class="field"><span>First payday</span><input data-setting="pay.firstDay" data-type="number" inputmode="numeric" placeholder="15" value="${first}"></label>
        <label class="field"><span>Second payday</span><input data-setting="pay.secondDay" data-type="number" inputmode="numeric" placeholder="31" value="${second}"></label>
      </div>
      <small class="note">Day of the month. Use 31 for "the last day."</small>`
  } else {
    when = html`
      <label class="field"><span>Payday (day of month)</span><input data-setting="pay.firstDay" data-type="number" inputmode="numeric" placeholder="1" value="${first}"></label>`
  }

  return html`
    <section>
      <h3>Paychecks</h3>
      <div class="card-panel fields">
        <div class="field">
          <span>How often you're paid</span>
          <div class="segmented compact" role="radiogroup" aria-label="How often you're paid">
            ${Object.entries(FREQUENCIES).map(([key, { short }]) => html`<button type="button" role="radio" aria-checked="${key === schedule.frequency}" data-action="pay-frequency" data-frequency="${key}">${short}</button>`)}
          </div>
        </div>
        <label class="field">
          <span>Take-home pay per check</span>
          <input data-setting="pay.paycheck" data-type="number" inputmode="decimal" value="${pay.paycheck || ""}" placeholder="0.00" autocomplete="off">
          <small>After taxes and deductions: what actually lands in your account.</small>
        </label>
        ${when}
        ${schedule.paycheck > 0 ? html`
          <p class="note">You budget on <strong>${schedule.perMonth} check${schedule.perMonth > 1 ? "s" : ""} a month (${money(ledger.income)})</strong>.${
            schedule.byInterval ? " In months with an extra paycheck, the whole extra check goes to your cards." : ""}</p>` : ""}
      </div>
    </section>
  `
}

function windfallsSection(ledger) {
  const extra = ledger.extraMoney()
  const windfalls = [...ledger.all("windfalls")].sort((a, b) => String(a.month).localeCompare(String(b.month)))
  const paychecks = extra.filter(item => !item.record)

  return html`
    <section>
      <h3>Windfalls <span class="total">${money(extra.reduce((sum, item) => sum + item.amount, 0))} this year</span></h3>
      <ul class="list">
        ${windfalls.map(windfall => html`
          <li class="row" data-action="edit" data-kind="windfalls" data-id="${windfall.id}">
            <div><strong>${windfall.name}</strong><small>${monthYear(new Date(`${windfall.month}-01T00:00:00`))}</small></div>
            <span class="amount">${money(windfall.amount)}</span>
          </li>
        `)}
        ${paychecks.map(item => html`
          <li class="row">
            <div><strong>${item.name}</strong><small>${monthYear(item.on)} · automatic</small></div>
            <span class="amount">${money(item.amount)}</span>
          </li>
        `)}
        ${windfalls.length + paychecks.length === 0 ? html`<li class="row muted">Tax refunds, bonuses, gifts, sold stuff…</li>` : ""}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="windfalls">Add windfall</button>
      <p class="note">Every windfall goes straight to your focus card in the month it arrives.</p>
    </section>
  `
}
