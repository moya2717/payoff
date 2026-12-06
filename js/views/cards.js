// Your credit cards, with the details that drive the plan.

import { minimumCentsFor } from "../models/payoff_plan.js"
import { html, money, percent, ordinal, monthYear } from "../helpers.js"

export function renderCards(ledger) {
  const cards = [...ledger.all("cards")].sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0))

  return html`
    <section class="summary">
      <p class="eyebrow">Total card debt</p>
      <h2>${money(ledger.debtTotal)}</h2>
    </section>

    <section>
      <ul class="list">
        ${cards.length ? cards.map(card) : html`<li class="row muted">No cards yet.</li>`}
      </ul>
      <button class="primary wide" data-action="new" data-kind="cards">Add credit card</button>
      <p class="note">Update balances whenever a statement arrives, and the plan updates too.</p>
    </section>
  `
}

function card(card) {
  const minimum = minimumCentsFor(card) / 100
  const details = [
    `${percent(card.apr)} APR`,
    `min ${money(minimum)}${card.minimumPayment ? "" : " (est.)"}`,
    card.dueDay ? `due ${ordinal(card.dueDay)}` : null
  ].filter(Boolean).join(" · ")

  return html`
    <li class="row" data-action="edit" data-kind="cards" data-id="${card.id}">
      <div class="grow">
        <strong>${card.name}</strong>
        <small>${details}</small>
        ${card.promoEndsOn ? html`<small class="promo">${percent(card.promoApr)} promo until ${monthYear(new Date(`${card.promoEndsOn}T00:00:00`))}</small>` : ""}
        ${utilization(card)}
      </div>
      <span class="amount">${money(card.balance)}</span>
    </li>
  `
}

// Using over 30% of a limit starts to hurt your credit score.
function utilization(card) {
  if (!card.creditLimit) return ""
  const used = Math.min(100, Math.round(card.balance / card.creditLimit * 100))
  const level = used > 75 ? "bad" : used > 30 ? "warn" : "good"

  return html`
    <div class="meter ${level}" title="${used}% of limit used"><span style="width: ${used}%"></span></div>
    <small>${used}% of ${money(card.creditLimit, { whole: true })} limit used</small>
  `
}
