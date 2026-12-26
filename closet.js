// Closet for cash: clothes you're selling to pay down your cards. List it, mark
// it sold, and tick it off once the money has gone to a card.

import { html, money, shortDate, isSet, sum } from "./helpers.js"
import { parseDate } from "./pay_schedule.js"

export function renderCloset(ledger) {
  const { inStock, sold } = ledger
  if (inStock.length + sold.length === 0) return html`${back()}${emptyState()}`

  return html`
    ${back()}

    <section class="summary">
      <p class="eyebrow">Sold so far</p>
      <h2>${money(sum(sold, "soldFor"))}</h2>
      <dl class="stats muted-stats">
        <div><dt>Pieces sold</dt><dd>${sold.length}</dd></div>
        <div><dt>In stock</dt><dd>${inStock.length}</dd></div>
        <div><dt>Asking</dt><dd>${money(sum(inStock, "asking"), { whole: true })}</dd></div>
      </dl>
    </section>

    <section>
      <button class="primary wide first" data-action="new" data-kind="closet">Add items</button>
      <button class="secondary wide" data-action="export-closet">🖨️ Print or share the list</button>
    </section>

    ${toSend(ledger, sold)}

    <section>
      <h3>In stock <span class="total">${inStock.length}</span></h3>
      <ul class="list">
        ${inStock.length ? inStock.map(stockRow) : html`<li class="row muted">Everything's sold. Nice work.</li>`}
      </ul>
      ${ifItAllSells(ledger, inStock)}
    </section>

    ${sold.length ? html`
      <section>
        <h3>Sold <span class="total">${sold.length}</span></h3>
        <ul class="list">${sold.map(item => soldRow(ledger, item))}</ul>
      </section>` : ""}
  `
}

// The way in, from another screen.
export function closetRow(ledger) {
  const { inStock, sold } = ledger
  const empty = inStock.length + sold.length === 0

  return html`
    <section>
      <ul class="list">
        <li class="row" data-action="tab" data-tab="closet">
          <div>
            <strong>👕 Closet for cash</strong>
            <small>${empty ? "Sell clothes, pay down cards" : `${inStock.length} in stock · ${sold.length} sold`}</small>
          </div>
          <div class="right">${empty ? html`<small>Start ›</small>` : html`<strong class="amount">${money(sum(sold, "soldFor"))}</strong><small>sold ›</small>`}</div>
        </li>
      </ul>
    </section>
  `
}

// "$40.00 paid to Visa", or "" when none of a sale's money has gone to a card.
export function paidTo(ledger, item) {
  return ledger.salePayments(item).map(({ amount, refId }) => `${money(amount)} paid to ${ledger.accountName(`card:${refId}`)}`).join(", ")
}

function back() {
  return html`<section class="subnav"><button class="link" data-action="tab" data-tab="maintenance">‹ Maintenance</button></section>`
}

function toSend(ledger, sold) {
  const amount = sold.reduce((total, item) => total + ledger.unsent(item), 0)
  if (amount <= 0) return ""
  const card = ledger.saleCard

  return html`
    <section>
      <p class="callout"><strong>${money(amount)} ready for ${card.name}.</strong> Pay it on the card's own app or site, then tap ○ next to each sale below.${worth(" That's", ledger.impactOf(card, amount))}</p>
    </section>
  `
}

function ifItAllSells(ledger, inStock) {
  const asking = sum(inStock, "asking")
  if (asking <= 0 || ledger.debtTotal <= 0) return ""
  const impact = worth("Sell it all at these prices and you're", ledger.impactOfExtra(asking))
  return impact && html`<p class="note">${impact}</p>`
}

// "…about 12 days closer to debt-free, with $38 less interest."
function worth(lead, impact) {
  const days = Math.round(impact?.days ?? 0)
  if (days < 1) return ""
  return `${lead} about ${days} ${days === 1 ? "day" : "days"} closer to debt-free${impact.interest >= 1 ? `, with ${money(impact.interest, { whole: true })} less interest` : ""}.`
}

function stockRow(item) {
  return html`
    <li class="row" data-action="edit" data-kind="closet" data-id="${item.id}">
      <div class="grow"><strong>${item.name}</strong><small>${isSet(item.asking) ? `Asking ${money(item.asking)}` : "No price yet"}</small></div>
      <button class="sell" data-action="sell" data-id="${item.id}" aria-label="Mark sold: ${item.name}">Mark sold</button>
    </li>
  `
}

function soldRow(ledger, item) {
  const waiting = ledger.unsent(item)
  const payments = ledger.salePayments(item)
  const days = Math.round(payments.reduce((total, payment) => total + (payment.impact?.days ?? 0), 0))
  const details = [
    `Sold ${shortDate(parseDate(item.soldOn))}`,
    paidTo(ledger, item),
    waiting > 0 && payments.length ? `${money(waiting)} still to send` : "",
    days >= 1 ? `${days} ${days === 1 ? "day" : "days"} closer` : "",
    item.kept && !payments.length ? "kept the money" : ""
  ].filter(Boolean).join(" · ")

  return html`
    <li class="row ${waiting > 0 ? "" : "done"}" data-action="sell" data-id="${item.id}">
      ${waiting > 0 || payments.length
        ? html`<button class="tick" data-action="toggle-sent" data-id="${item.id}" aria-pressed="${waiting <= 0}" aria-label="${waiting > 0 ? "Mark sent to a card" : "Undo sent to a card"}: ${item.name}"></button>`
        : html`<span class="tick-space"></span>`}
      <div class="grow"><strong>${item.name}</strong><small>${details}</small></div>
      <span class="amount">${money(item.soldFor)}</span>
    </li>
  `
}

function emptyState() {
  return html`
    <section class="empty">
      <div class="emoji">👕</div>
      <h2>Turn your closet into payments</h2>
      <p>List the clothes you're selling. When one sells, its money goes to your focus card, and you see how many days closer it gets you.</p>
      <button class="primary wide" data-action="new" data-kind="closet">Add items</button>
    </section>
  `
}
