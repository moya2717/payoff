// Your credit cards, with the details that drive the plan.

import { minimumCentsFor } from "./payoff_plan.js"
import { html, money, percent, ordinal, monthYear } from "./helpers.js"
import { DEFAULT_LATE_FEE } from "./card_status.js"
import { hpBar, trophyShelf } from "./trophies.js"

export function renderCards(ledger) {
  const cards = [...ledger.bosses].sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0))
  const plan = ledger.debtTotal > 0 ? ledger.plan() : null
  const boss = plan && (plan.focusIn(0) ?? plan.topPriority)

  return html`
    <section class="summary">
      <p class="eyebrow">Total card debt</p>
      <h2>${money(ledger.debtTotal)}</h2>
    </section>

    ${ledger.all("cards").length ? checkIn(ledger) : ""}

    <section>
      <ul class="list">
        ${cards.length ? cards.map(c => card(c, ledger.statusFor(c), c.id === boss?.id)) : html`<li class="row muted">${ledger.defeated.length ? "Every card is paid off! 🎉" : "No cards yet."}</li>`}
      </ul>
      <button class="primary wide" data-action="new" data-kind="cards">Add credit card</button>
      <p class="note">Payments you check off on the Paychecks tab lower these balances. Check in when a statement arrives to catch interest and new charges.</p>
    </section>

    ${ledger.all("cards").length ? trophyShelf(ledger) : ""}
  `
}

// Statements bring interest and charges the app can't see, so once a month
// you type the real balances. Everything else stays current on its own.
function checkIn(ledger) {
  const days = ledger.daysSinceCheckIn()
  const due = days === null || days > 35
  const last = days === null ? "Not yet" : days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`

  return html`
    <section class="card-panel checkin ${due ? "due" : ""}">
      <div>
        <strong>Monthly check-in</strong>
        <small>Last check-in: ${last}</small>
      </div>
      <button class="${due ? "primary" : "secondary"}" data-action="check-in">${due ? "Check in" : "Update"}</button>
    </section>
  `
}

function card(card, status, isBoss) {
  const minimum = minimumCentsFor(card) / 100
  const details = [
    `${percent(card.apr)} APR`,
    `min ${money(minimum)}${card.minimumPayment ? "" : " (est.)"}`,
    card.dueDay ? `due ${ordinal(card.dueDay)}` : null
  ].filter(Boolean).join(" · ")

  return html`
    <li class="row" data-action="edit" data-kind="cards" data-id="${card.id}">
      <div class="grow">
        <strong>${card.name}</strong>${isBoss ? html`<span class="badge">Current boss</span>` : ""}
        <small>${details}</small>
        ${dueLine(status)}
        ${card.promoEndsOn ? html`<small class="promo">${percent(card.promoApr)} promo until ${monthYear(new Date(`${card.promoEndsOn}T00:00:00`))}</small>` : ""}
        ${hpBar(card)}
        ${utilization(card)}
      </div>
      <span class="amount">${money(card.balance)}</span>
    </li>
  `
}

// Paid up, coming due, or late: the one line that says what to do next.
export function dueLine(status) {
  if (!status) return ""
  const { state, next, daysLeft } = status

  if (state === "unknown") return html`<small class="due muted">Add your last payment to see if you're paid up.</small>`
  if (state === "paid") return html`<small class="due ok">✓ Paid for ${dayMonth(status.paidFor)} · next ${money(status.minimum)} due ${dayMonth(next)}</small>`
  if (state === "late") {
    return html`<small class="due late">⚠️ Missed ${dayMonth(status.missed[0])}${status.missed.length > 1 ? ` and ${status.missed.length - 1} more` : ""}. Pay ${money(status.payNow)} now</small>`
  }
  const when = daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `${weekdayDate(next)} · ${daysLeft} days`
  return html`<small class="due ${daysLeft <= 3 ? "soon" : ""}">${money(status.amount)}${status.partial ? " left" : ""} due ${when}</small>`
}

// What a missed payment means, and how to limit the damage.
export function lateAdvice(card, status) {
  const fee = card.lateFee ? money(status.fees) : `about ${money(status.missed.length * DEFAULT_LATE_FEE, { whole: true })}`
  const owed = html`Pay <strong>${money(status.payNow)}</strong> now (${money(status.pastDue)} past due + ${fee} in late fees).`

  if (status.daysLate < 30) {
    return html`${owed} Pay before ${dayMonth(status.reportedOn)} and it won't show up on your credit report. Then call and ask them to waive the late fee. Most will, once, if you're usually on time.`
  }
  if (status.daysLate < 60) {
    return html`${owed} It's 30+ days late, so it may already be on your credit report. Pay before ${dayMonth(status.penaltyOn)}: at 60 days many cards switch to a penalty APR.`
  }
  return html`${owed} At 60+ days late, many cards switch to a penalty APR (up to about 30%). Pay now, then keep paying on time: after 6 on-time months, the card company has to review the rate.`
}

function dayMonth(date) { return date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) }
function weekdayDate(date) { return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) }

// Using over 30% of a limit starts to hurt your credit score.
function utilization(card) {
  if (!card.creditLimit) return ""
  const used = Math.min(100, Math.round(card.balance / card.creditLimit * 100))
  const level = used > 75 ? "bad" : used > 30 ? "warn" : "good"

  return html`<small class="limit ${level}">${used}% of ${money(card.creditLimit, { whole: true })} limit used</small>`
}
