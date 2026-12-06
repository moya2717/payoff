// Money in and money out: the household's paychecks, fixed bills, everyday
// spending, and one-time windfalls.

import { PaySchedule, addDays } from "../models/pay_schedule.js"
import { html, money, ordinal, monthYear } from "../helpers.js"

export function renderBudget(ledger) {
  const bills = [...ledger.all("bills")].sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99))
  const spending = [...ledger.all("spending")].sort((a, b) => b.amount - a.amount)

  return html`
    ${incomesSection(ledger)}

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

function incomesSection(ledger) {
  const schedules = ledger.all("incomes").map(income => ({ income, schedule: new PaySchedule(income) }))

  return html`
    <section>
      <h3>Income <span class="total">${money(ledger.income)}/mo</span></h3>
      <ul class="list">
        ${schedules.length ? schedules.map(({ income, schedule }) => html`
          <li class="row" data-action="edit" data-kind="incomes" data-id="${income.id}">
            <div>
              <strong>${income.name}</strong>
              <small>${money(schedule.paycheck)} ${schedule.rule.name.toLowerCase()}${when(schedule)}</small>
            </div>
            <span class="amount">${money(schedule.monthlyIncome)}</span>
          </li>
        `) : html`<li class="row muted">Add a paycheck for each person or job in your household.</li>`}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="incomes">Add income</button>
      ${ledger.income > 0 ? html`
        <p class="note">Monthly amounts count only the paychecks that come every month. Extra paychecks (from anyone paid weekly or every 2 weeks) go straight to your cards.</p>` : ""}
    </section>
  `
}

function when(schedule) {
  if (!schedule.isDated) return html` · <span class="promo">payday not set</span>`
  if (schedule.byInterval) return ` · next ${schedule.nextPaydayAfter(addDays(new Date(), -1)).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
  return ` · on the ${schedule.days.map(day => day >= 31 ? "last day" : ordinal(day)).join(" & ")}`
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
