// The fun part: cards as bosses with health bars, a trophy shelf, your
// streak, and a one-screen monthly recap. All of it comes from things you
// already do, so it takes no extra time.

import { html, money, monthYear } from "./helpers.js"
import { parseDate } from "./pay_schedule.js"

// How much of the credit line a card is using, on its way down to 0%.
// Under 30% is good for your credit score; over 75% hurts it. Without a
// limit, it shows how much of the starting balance is left instead.
export function creditGauge(card) {
  const balance = Number(card.balance) || 0
  const limit = Number(card.creditLimit) || 0

  if (limit > 0) {
    const used = Math.min(100, balance / limit * 100)
    const level = used > 75 ? "bad" : used > 30 ? "warn" : "good"
    return html`
      <div class="gauge ${level}" role="meter" aria-label="${card.name}: credit used" aria-valuenow="${Math.round(used)}" aria-valuemin="0" aria-valuemax="100"><span style="width: ${used}%"></span></div>
      <small class="gauge-label ${level}">${Math.round(used)}% of ${money(limit, { whole: true })} limit used${used > 30 ? ` · under 30% helps your score` : ""}</small>
    `
  }

  const start = Number(card.startBalance) || balance
  const left = start > 0 ? Math.min(100, balance / start * 100) : 0
  return html`
    <div class="gauge" role="meter" aria-label="${card.name}: balance left" aria-valuenow="${Math.round(left)}" aria-valuemin="0" aria-valuemax="100"><span style="width: ${left}%"></span></div>
    <small class="gauge-label">${Math.round(left)}% of the starting balance left · add the credit limit to track usage</small>
  `
}

// All your cards together: total credit used.
export function overallGauge(cards) {
  const withLimits = cards.filter(card => Number(card.creditLimit) > 0)
  if (withLimits.length === 0) return ""
  const limit = withLimits.reduce((sum, card) => sum + Number(card.creditLimit), 0)
  const used = Math.min(100, withLimits.reduce((sum, card) => sum + (Number(card.balance) || 0), 0) / limit * 100)
  const level = used > 75 ? "bad" : used > 30 ? "warn" : "good"
  return html`
    <div class="gauge ${level}" role="meter" aria-label="Total credit used" aria-valuenow="${Math.round(used)}" aria-valuemin="0" aria-valuemax="100"><span style="width: ${used}%"></span></div>
    <small class="gauge-label">${Math.round(used)}% of ${money(limit, { whole: true })} total credit used</small>
  `
}

// The Plan tab's "current boss": your focus card.
export function bossPanel(plan) {
  const boss = plan.focusIn(0) ?? plan.topPriority
  if (!boss) return ""
  const defeatOn = plan.payoffDateFor(boss.id)

  return html`
    <section>
      <h3>Current boss <a href="#cards" data-action="tab" data-tab="cards">All bosses</a></h3>
      <div class="card-panel boss">
        <div class="boss-head">
          <strong>⚔️ ${boss.name}</strong>
          <span class="amount">${money(boss.balance)}</span>
        </div>
        ${creditGauge(boss)}
        <small>${defeatOn ? `Defeated by ${monthYear(defeatOn)} at this pace. Every extra dollar hits this one.` : "Every extra dollar hits this one."}</small>
      </div>
    </section>
  `
}

// Streak, badges, and this month's recap, in one line under the hero.
export function winsLine(ledger) {
  const { current } = ledger.streak
  const earned = ledger.badges.filter(badge => badge.earnedOn).length

  return html`
    <div class="wins">
      ${current > 0 ? html`<span>🔥 ${current} ${current === 1 ? "month" : "months"} on time</span>` : ""}
      <a href="#cards" data-action="tab" data-tab="cards">🏅 ${earned}/${ledger.badges.length} badges</a>
      <button class="link" data-action="recap">This month →</button>
    </div>
  `
}

export function recapBanner(ledger) {
  const recap = ledger.recapReady
  if (!recap) return ""
  return html`<button class="recap-ready wide" data-action="recap" data-month="${recap.month}">🎁 Your ${monthName(recap.month)} recap is ready</button>`
}

// Defeated cards and every badge, earned or still to win.
export function trophyShelf(ledger) {
  const defeated = ledger.defeated
  const badges = ledger.badges

  return html`
    <section>
      <h3>🏆 Trophy shelf</h3>
      ${defeated.length ? html`
        <ul class="list trophies">
          ${defeated.map(card => html`
            <li class="row" data-action="edit" data-kind="cards" data-id="${card.id}">
              <div class="grow"><strong>⚔️ ${card.name}</strong><small>Defeated ${shortDate(card.paidOffOn)}</small></div>
              <span class="amount">${money(card.startBalance, { whole: true })}</span>
            </li>`)}
        </ul>` : ""}
      <ul class="badges">
        ${badges.map(badge => html`
          <li class="${badge.earnedOn ? "earned" : "locked"}">
            <span class="emoji" aria-hidden="true">${badge.emoji}</span>
            <strong>${badge.name}</strong>
            <small>${badge.earnedOn ? shortDate(badge.earnedOn) : badge.goal}</small>
          </li>`)}
      </ul>
      <p class="note">Badges come from things you already do: paying, checking off, checking in. Your streak counts months, not days.</p>
    </section>
  `
}

export function renderRecap(recap, { isCurrent }) {
  const headline = recap.defeated.length
    ? `A boss went down! 🏆`
    : recap.debtDown > 0
      ? `Debt down ${money(recap.debtDown, { whole: true })} 📉`
      : recap.payments > 0 ? "Every payment counts 💪" : "A fresh start"

  return html`
    <form method="dialog" class="recap">
      <header>
        <span></span>
        <h2>${monthName(recap.month)}${isCurrent ? " so far" : " recap"}</h2>
        <button type="button" class="link strong" data-action="close-dialog">Done</button>
      </header>

      <div class="recap-hero">
        <p class="eyebrow">${headline}</p>
        <h2>${money(recap.paid, { whole: true })}</h2>
        <small>paid toward your cards</small>
      </div>

      <dl class="recap-stats">
        <div><dt>Debt ${recap.debtDown < 0 ? "up" : "down"}</dt><dd>${recap.debtDown === null ? "—" : money(Math.abs(recap.debtDown), { whole: true })}</dd></div>
        <div><dt>Days closer</dt><dd>⏩ ${recap.days}</dd></div>
        <div><dt>Interest dodged</dt><dd>${money(recap.interest, { whole: true })}</dd></div>
        <div><dt>Streak</dt><dd>🔥 ${recap.streak}</dd></div>
      </dl>

      ${recap.defeated.map(card => html`<p class="recap-line">⚔️ <strong>${card.name}</strong> defeated. ${money(card.startBalance, { whole: true })} gone for good.</p>`)}
      ${recap.badges.length ? html`<p class="recap-line">${recap.badges.map(badge => html`<span class="chip">${badge.emoji} ${badge.name}</span>`)}</p>` : ""}
      <p class="recap-line">${recap.stillLate ? `⚠️ ${recap.stillLate} missed ${recap.stillLate === 1 ? "payment" : "payments"} still to catch up. It's first on your current paycheck.` : recap.missed ? `${recap.missed} missed ${recap.missed === 1 ? "payment" : "payments"}, caught up. Next month's a clean slate.` : "✓ No missed payments."}</p>

      <button type="button" class="primary wide" data-action="close-dialog">${recap.paid > 0 ? "Nice!" : "Let's go"}</button>
    </form>
  `
}

function monthName(key) {
  const [year, month] = key.split("-").map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "long" })
}

function shortDate(iso) {
  return parseDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}
