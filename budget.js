// Money in and money out: savings and races first, then the household's paychecks,
// fixed bills, everyday spending, and one-time windfalls.

import { PaySchedule, addDays } from "./pay_schedule.js"
import { racesSection } from "./races.js"
import { rateOn } from "./payoff_plan.js"
import { html, money, percent, ordinal, monthYear, shortDate, duration, isSet } from "./helpers.js"

export function renderBudget(ledger) {
  const bills = [...ledger.all("bills")].sort((a, b) => (a.dueDay || 99) - (b.dueDay || 99))
  const spending = [...ledger.all("spending")].sort((a, b) => b.amount - a.amount)

  return html`
    ${savingsSection(ledger)}

    ${racesSection(ledger)}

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
        <div><dt>Savings</dt><dd>−${money(ledger.savingsTotal)}</dd></div>
        <div><dt>Bills + spending</dt><dd>−${money(ledger.billsTotal + ledger.spendingTotal)}</dd></div>
        <div class="sum ${ledger.leftover < 0 ? "bad" : ""}"><dt>Left for cards</dt><dd>${money(ledger.leftover)}</dd></div>
      </dl>
      ${ledger.raceFunds.some(fund => fund.toSave > 0) ? html`<p class="note">Until your races are saved for, what they need comes out of this too.</p>` : ""}
    </section>

    <section>
      <button class="secondary wide" data-action="export-budget">📄 Export budget report</button>
      <p class="note">Two pages with your trends and insights, ready to save or share.</p>
    </section>
  `
}

function savingsSection(ledger) {
  const goals = ledger.all("savings")

  return html`
    <section>
      <h3>Savings <span class="total">${money(ledger.savingsTotal)}/mo</span></h3>
      <ul class="list">
        ${goals.length ? goals.map(goal => html`
          <li class="row" data-action="edit" data-kind="savings" data-id="${goal.id}">
            <div>
              <strong>${goal.name}</strong>
              ${isSet(goal.saved) ? html`<small>${money(goal.saved)} saved so far</small>` : ""}
            </div>
            <span class="amount">${money(goal.amount)}</span>
          </li>
        `) : html`<li class="row muted">Emergency fund, vacation, anything you set aside each month.</li>`}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="savings">Add savings goal</button>
      <p class="note">Savings comes out first, before bills and cards.</p>
      ${ledger.savingsTotal > 0 && ledger.debtTotal > 0 ? html`
        <div class="card-panel savings-whatif">
          <label class="field inline">
            <span>What if I only saved…</span>
            <input data-savings-whatif inputmode="decimal" placeholder="${money(Math.round(ledger.savingsTotal / 2), { whole: true })}" aria-label="Savings amount to try" autocomplete="off">
          </label>
          <div class="whatif" data-savings-result>${renderSavingsWhatIf(ledger, null)}</div>
        </div>` : ""}
    </section>
  `
}

// Re-rendered live as you type, without redrawing the page.
export function renderSavingsWhatIf(ledger, amount) {
  const current = ledger.savingsTotal
  if (amount === null) return html`You save <strong>${money(current)}</strong> a month. Type a smaller amount to see what the difference would do for your cards.`
  if (amount < 0) return "Type an amount of $0 or more."
  if (amount >= current) return html`That's not less than the ${money(current)} you save now.`

  const freed = current - amount
  const base = ledger.plan()
  const focus = base.focusIn(0) ?? base.topPriority
  const rate = rateOn(focus, new Date())
  const once = ledger.plan(undefined, { extraNow: freed })
  const always = ledger.plan(undefined, { extraMonthly: freed })
  const months = base.monthsToFreedom - always.monthsToFreedom

  return html`
    <p><strong>${money(freed)}</strong> more would go to <strong>${focus.name}</strong>, which charges ${percent(rate)}${rate >= 5 ? ". A savings account earns far less than that, so every dollar moved there works harder." : " right now. Savings may be the better place for it until that rate goes up."}</p>
    ${base.paysOff ? html`<dl class="breakdown">
      <div><dt>Just this month</dt><dd>saves ${money(base.totalInterest - once.totalInterest)} interest</dd></div>
      <div><dt>Every month</dt><dd>saves ${money(base.totalInterest - always.totalInterest, { whole: true })}${months > 0 ? html`, ${duration(months)} sooner` : ""}</dd></div>
    </dl>` : html`<p>${always.paysOff
      ? html`As things are, your cards never get paid off. Sending that every month would get you out by <strong>${monthYear(always.debtFreeOn)}</strong>.`
      : "Even so, your cards wouldn't get paid off. Interest and new charges would still outgrow your payments."}</p>`}
    ${ledger.knowsSavedSoFar && ledger.savedSoFar < 1000 ? html`
      <p class="caution">⚠️ You have ${money(ledger.savedSoFar)} saved. Try to keep at least $1,000 for emergencies, so a surprise bill doesn't go right back on a card.</p>` : ""}
    <p class="note">To do it, lower a savings goal above. For a single month, just send the extra to ${focus.name}.</p>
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
  if (schedule.byInterval) return ` · next ${shortDate(schedule.nextPaydayAfter(addDays(new Date(), -1)))}`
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
        ${windfalls.length + paychecks.length === 0 ? html`<li class="row muted">Tax refunds, bonuses, gifts…</li>` : ""}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="windfalls">Add windfall</button>
      <p class="note">Every windfall goes straight to your focus card in the month it arrives. Closet sales are added for you, so don't list them here too.</p>
    </section>
  `
}
