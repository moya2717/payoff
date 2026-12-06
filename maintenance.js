// The maintenance log: what each thing you own costs to keep running.
// Shows every thing with its totals; tap one to see and add to its log.

import { html, money, monthYear } from "../helpers.js"
import { parseDate } from "../models/pay_schedule.js"

export function renderMaintenance(ledger, view = {}) {
  const asset = view.assetId && ledger.find("assets", view.assetId)
  return asset ? renderAsset(ledger, asset) : renderAssets(ledger)
}

function renderAssets(ledger) {
  const assets = ledger.all("assets").map(asset => ({ asset, summary: ledger.upkeepSummary(asset.id) }))
  const thisYear = assets.reduce((sum, { summary }) => sum + summary.thisYear, 0)

  return html`
    ${assets.length ? html`
      <section class="summary">
        <p class="eyebrow">Maintenance this year</p>
        <h2>${money(thisYear)}</h2>
      </section>` : html`
      <section class="empty">
        <div class="emoji">🔧</div>
        <h2>What does it cost to keep things running?</h2>
        <p>Track every repair and service for your car, your home, or anything else. See what each one really costs, and set money aside so the next repair doesn't land on a credit card.</p>
      </section>`}

    <section>
      ${assets.length ? html`
        <ul class="list">
          ${assets.map(({ asset, summary }) => html`
            <li class="row" data-action="asset" data-id="${asset.id}">
              <div>
                <strong>${asset.name}</strong>
                <small>${summary.count} ${summary.count === 1 ? "entry" : "entries"} · ${money(summary.allTime)} all time</small>
              </div>
              <div class="right"><strong class="amount">${money(summary.thisYear)}</strong><small>this year ›</small></div>
            </li>
          `)}
        </ul>` : ""}
      <button class="${assets.length ? "secondary" : "primary"} wide" data-action="new" data-kind="assets">Add something to track</button>
    </section>
  `
}

function renderAsset(ledger, asset) {
  const entries = ledger.upkeepFor(asset.id)
  const summary = ledger.upkeepSummary(asset.id)
  const category = ledger.all("spending").find(item => item.name === `${asset.name} upkeep`)

  return html`
    <section class="subnav">
      <button class="link" data-action="assets">‹ Maintenance</button>
      <button class="link" data-action="edit" data-kind="assets" data-id="${asset.id}">Rename</button>
    </section>

    <section class="summary">
      <p class="eyebrow">${asset.name}</p>
      <h2>${money(summary.thisYear)} <small class="inline">this year</small></h2>
      <dl class="stats muted-stats">
        <div><dt>Last 12 months</dt><dd>${money(summary.lastTwelveMonths, { whole: true })}</dd></div>
        <div><dt>All time</dt><dd>${money(summary.allTime, { whole: true })}</dd></div>
        <div><dt>Per month</dt><dd>${money(summary.monthlyAverage, { whole: true })}</dd></div>
      </dl>
    </section>

    ${summary.monthlyAverage > 0 ? html`
      <section>
        <div class="callout">
          ${category && Math.abs(category.amount - summary.monthlyAverage) < 0.5
            ? html`✅ You're setting aside <strong>${money(category.amount)}</strong> a month for ${asset.name} in your spending budget.`
            : html`
              Over the last year, ${asset.name} has cost about <strong>${money(summary.monthlyAverage)} a month</strong>.
              ${category ? html`Your budget sets aside ${money(category.amount)}.` : "Setting that aside each month means the next repair is already paid for, not charged to a card."}
              <button class="secondary wide" data-action="set-aside" data-id="${asset.id}" data-amount="${summary.monthlyAverage}">
                ${category ? "Update" : "Add"} ${money(summary.monthlyAverage)}/month to spending budget
              </button>`}
        </div>
      </section>` : ""}

    <section>
      <button class="primary wide first" data-action="new" data-kind="upkeep" data-asset-id="${asset.id}">Add maintenance</button>
    </section>

    ${byYear(entries).map(([year, list]) => html`
      <section>
        <h3>${year} <span class="total">${money(list.reduce((sum, e) => sum + (Number(e.amount) || 0), 0))}</span></h3>
        <ul class="list">
          ${list.map(entry => html`
            <li class="row" data-action="edit" data-kind="upkeep" data-id="${entry.id}">
              <div>
                <strong>${entry.name}</strong>
                <small>${[shortDate(entry.date), entry.notes].filter(Boolean).join(" · ")}</small>
              </div>
              <span class="amount">${money(entry.amount)}</span>
            </li>
          `)}
        </ul>
      </section>
    `)}

    ${entries.length === 0 ? html`<p class="note center">No maintenance logged for ${asset.name} yet.</p>` : ""}
  `
}

function byYear(entries) {
  const years = new Map()
  for (const entry of entries) {
    const year = String(entry.date ?? "").slice(0, 4) || "No date"
    years.set(year, [...(years.get(year) ?? []), entry])
  }
  return [...years.entries()]
}

function shortDate(iso) {
  const date = parseDate(iso)
  return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""
}
