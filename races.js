// Races and competitions, on the Budget tab: what each one costs, what every
// paycheck sets aside for it, and what that does to your debt-free date.

import { html, money, brief, shortDate } from "./helpers.js"

export function racesSection(ledger) {
  const funds = ledger.raceFunds
  const saving = funds.some(fund => fund.toSave > 0)

  return html`
    <section>
      <h3>Races & competitions ${saving ? html`<span class="total">${brief(funds.reduce((sum, { toSave }) => sum + toSave, 0))} to go</span>` : ""}</h3>
      <ul class="list">
        ${funds.length ? funds.map(fund => raceRow(ledger, fund)) : html`<li class="row muted">A 10K, a tournament: anything with a cost and a date.</li>`}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="races">Add race or competition</button>
      ${saving ? html`
        ${shortWarning(ledger)}
        <p class="note">${effect(ledger)}</p>
        <p class="note">If a savings goal or your spending budget already covers these, lower it, so you don't save twice.</p>` : ""}
    </section>
  `
}

function raceRow(ledger, fund) {
  const { race, on, cost, saved, spent, isDone } = fund
  const onCard = ledger.raceMoneyOnCards(fund)

  return html`
    <li class="row ${isDone ? "muted" : ""}" data-action="edit" data-kind="races" data-id="${race.id}">
      <div class="grow">
        <strong>${race.name}</strong>
        <small>${shortDate(on)} · ${status(ledger, fund)}</small>
        ${isDone ? "" : html`
          <div class="meter"><span style="width: ${cost > 0 ? Math.min(100, (cost - fund.toSave) / cost * 100) : 100}%"></span></div>
          <small>${brief(saved)} set aside of ${brief(cost)}${spent ? ` · ${brief(spent)} paid` : ""}</small>`}
        ${onCard > 0 ? html`<small class="promo">${brief(onCard)} went on a card. Move that much there from savings, then update your balances.</small>` : ""}
      </div>
      ${isDone ? html`<span class="amount">${brief(spent)}</span>` : html`<button class="sell" data-action="race-cost" data-id="${race.id}">Log cost</button>`}
    </li>
  `
}

function status(ledger, { isDone, isOver, toSave, shares, unspent }) {
  if (isDone) return unspent > 0 ? `paid for, with ${brief(unspent)} left in savings` : "paid for"
  if (isOver) return "what did it cost?"
  if (toSave === 0) return "all set"
  if (shares.length === 0) return `no paycheck left before it, so ${brief(toSave)} has to come from somewhere else`

  const [{ amount }] = shares
  const each = `${shares.at(-1).amount === amount ? "" : "about "}${brief(amount)}`
  if (!ledger.payroll.isDated) return `${each} a month`
  return `${each} a paycheck, ${shares.length} to go`
}

function shortWarning(ledger) {
  const tight = ledger.raceShortfall
  return tight ? html`<p class="caution">⚠️ Your ${shortDate(tight.payday)} paycheck comes up ${brief(tight.short)} short with this in it. Lower the cost, or plan to cover some of it another way.</p>` : ""
}

// Every dollar for a race is a dollar the cards don't get, so say what that costs.
function effect(ledger) {
  const comesOut = `Comes out ${ledger.payroll.isDated ? "of each paycheck " : ""}before anything extra goes to your cards`
  const impact = ledger.debtTotal > 0 && ledger.raceImpact
  if (!impact) return `${comesOut}.`

  const days = Math.round(impact.days)
  if (days < 1) return `${comesOut}. Your debt-free date barely moves.`
  return html`${comesOut}. It moves your debt-free date about <strong>${days} ${days === 1 ? "day" : "days"}</strong> later${impact.interest >= 1 ? ` and adds ${money(impact.interest, { whole: true })} of interest` : ""}.`
}
