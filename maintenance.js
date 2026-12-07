// The maintenance log: what it costs to keep things running, and what you put
// into the things you care about (hobbies, health). Filter by category, tap a
// thing to see its timeline, and export any of it as a PDF.

import { html, money } from "./helpers.js"
import { parseDate } from "./pay_schedule.js"
import { CATEGORIES, ENTRY_TYPES, repeats, recurringSummary } from "./upkeep.js"
import { stackedMonths, countMonths, rankedBars } from "./charts.js"

export function renderMaintenance(ledger, view = {}) {
  const asset = view.assetId && ledger.find("assets", view.assetId)
  return asset ? renderAsset(ledger, asset) : renderAssets(ledger, view.category ?? null)
}

function renderAssets(ledger, category) {
  const all = ledger.all("assets")
  if (all.length === 0) return emptyState()

  const present = Object.keys(CATEGORIES).filter(key => all.some(asset => asset.category === key))
  if (category && !present.includes(category)) category = null
  const filter = { category }
  const assets = all.filter(asset => !category || asset.category === category).map(asset => ({ asset, summary: ledger.upkeepSummary(asset.id) }))
  const summary = ledger.expenseSummary(filter)
  const recent = ledger.expenses(filter).slice(0, 5)
  const label = category ? CATEGORIES[category].name : "Maintenance & more"

  return html`
    ${present.length > 1 ? html`
      <section class="filters" role="tablist" aria-label="Category">
        <button role="tab" aria-selected="${!category}" data-action="category" data-category="">All</button>
        ${present.map(key => html`<button role="tab" aria-selected="${key === category}" data-action="category" data-category="${key}">${CATEGORIES[key].emoji} ${CATEGORIES[key].name}</button>`)}
      </section>` : ""}

    <section class="summary">
      <p class="eyebrow">${label} this year</p>
      <h2>${money(summary.thisYear)}</h2>
      <dl class="stats muted-stats">
        <div><dt>Last 12 months</dt><dd>${money(summary.lastTwelveMonths, { whole: true })}</dd></div>
        <div><dt>Per month</dt><dd>${money(summary.monthlyAverage, { whole: true })}</dd></div>
        <div><dt>Entries</dt><dd>${summary.count}</dd></div>
      </dl>
    </section>

    <section>
      <ul class="list">
        ${assets.map(({ asset, summary }) => html`
          <li class="row" data-action="asset" data-id="${asset.id}">
            <div>
              <strong>${CATEGORIES[asset.category]?.emoji ?? "📦"} ${asset.name}</strong>
              <small>${summary.count} ${summary.count === 1 ? "entry" : "entries"} · ${money(summary.allTime)} all time</small>
            </div>
            <div class="right"><strong class="amount">${money(summary.thisYear)}</strong><small>this year ›</small></div>
          </li>
        `)}
      </ul>
      <button class="secondary wide" data-action="new" data-kind="assets" data-category="${category ?? ""}">Add something to track</button>
      ${summary.count ? html`<button class="secondary wide" data-action="export-expenses" data-category="${category ?? ""}">📄 Export ${category ? CATEGORIES[category].name.toLowerCase() : "everything"} as PDF</button>` : ""}
    </section>

    ${recent.length ? html`
      <section>
        <h3>Recent</h3>
        <ul class="list">${recent.map(entry => entryRow(ledger, entry, { showThing: true }))}</ul>
      </section>` : ""}

    ${trends(ledger, filter, category)}
  `
}

// Charts at the bottom: where the money goes, and how often.
function trends(ledger, filter, category) {
  const series = ledger.expensesByMonth(filter)
  if (!series.some(month => month.total > 0)) return ""

  const byCategory = ledger.expensesByCategory(filter)
  const byAccount = ledger.expensesByAccount(filter).filter(row => row.key)
  const trendCategory = category ?? (ledger.expenses({ category: "health" }).length ? "health" : null)
  const trendSeries = trendCategory === category ? series : ledger.expensesByMonth({ category: trendCategory })

  return html`
    <section class="trends">
      <h3>Trends</h3>
      ${stackedMonths(series, { title: "Spending by month" })}
      ${trendCategory ? countMonths(trendSeries, {
        title: trendCategory === "health" ? "💪 Health: visits, sessions, and purchases per month" : `${CATEGORIES[trendCategory].emoji} ${CATEGORIES[trendCategory].name}: entries per month`,
        category: trendCategory,
        unit: "entry",
        units: "entries"
      }) : ""}
      ${!category && byCategory.length > 1 ? rankedBars(byCategory.map(row => ({ label: `${CATEGORIES[row.key].emoji} ${CATEGORIES[row.key].name}`, total: row.total, color: `var(--cat-${row.key})` })), { title: "By category, all time" }) : ""}
      ${byAccount.length ? rankedBars(byAccount.map(row => ({ label: ledger.accountName(row.key), total: row.total, color: "var(--cat-vehicle)" })), { title: "Paid from" }) : ""}
    </section>
  `
}

function renderAsset(ledger, asset) {
  const all = ledger.upkeepFor(asset.id)
  const recurring = all.filter(repeats)
  const entries = all.filter(entry => !repeats(entry))
  const summary = ledger.upkeepSummary(asset.id)
  const budget = ledger.all("spending").find(item => item.name === `${asset.name} upkeep`)
  const category = CATEGORIES[asset.category] ?? CATEGORIES.other

  return html`
    <section class="subnav">
      <button class="link" data-action="assets">‹ Maintenance</button>
      <button class="link" data-action="edit" data-kind="assets" data-id="${asset.id}">Edit</button>
    </section>

    <section class="summary">
      <p class="eyebrow">${category.emoji} ${asset.name}</p>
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
          ${budget && Math.abs(budget.amount - summary.monthlyAverage) < 0.5
            ? html`✅ You're setting aside <strong>${money(budget.amount)}</strong> a month for ${asset.name} in your spending budget.`
            : html`
              Over the last year, ${asset.name} has cost about <strong>${money(summary.monthlyAverage)} a month</strong>.
              ${budget ? html`Your budget sets aside ${money(budget.amount)}.` : "Setting that aside each month means the next one is already paid for, not charged to a card."}
              <button class="secondary wide" data-action="set-aside" data-id="${asset.id}" data-amount="${summary.monthlyAverage}">
                ${budget ? "Update" : "Add"} ${money(summary.monthlyAverage)}/month to spending budget
              </button>`}
        </div>
      </section>` : ""}

    <section>
      <button class="primary wide first" data-action="new" data-kind="upkeep" data-asset-id="${asset.id}">Add an expense</button>
      ${all.length ? html`<button class="secondary wide" data-action="export-expenses" data-asset-id="${asset.id}">📄 Export ${asset.name} as PDF</button>` : ""}
    </section>

    ${recurring.length ? html`
      <section>
        <h3>Recurring</h3>
        <ul class="list">${recurring.map(entry => recurringRow(ledger, entry))}</ul>
      </section>` : ""}

    ${byYear(entries).map(([year, list]) => html`
      <section>
        <h3>${year} <span class="total">${money(list.reduce((sum, e) => sum + (Number(e.amount) || 0), 0))}</span></h3>
        <ul class="list">${list.map(entry => entryRow(ledger, entry))}</ul>
      </section>
    `)}

    ${all.length === 0 ? html`<p class="note center">Nothing logged for ${asset.name} yet.</p>` : ""}
  `
}

// A membership or subscription: what it costs, and what it's cost so far.
function recurringRow(ledger, entry) {
  const summary = recurringSummary(entry)
  const per = { weekly: "week", monthly: "month", yearly: "year" }[entry.repeats]
  const details = [
    `${money(entry.amount)} a ${per} ${summary.ended ? `from ${shortDate(entry.date)} to ${shortDate(entry.endedOn)}` : `since ${shortDate(entry.date)}`}`,
    `${summary.count} ${summary.count === 1 ? "payment" : "payments"}`,
    entry.paidFrom ? `from ${ledger.accountName(entry.paidFrom)}` : null
  ].filter(Boolean).join(" · ")

  return html`
    <li class="row" data-action="edit" data-kind="upkeep" data-id="${entry.id}">
      <div><strong>${entry.name}</strong><small>${details}</small></div>
      <div class="right"><strong class="amount">${money(summary.total)}</strong><small>so far</small></div>
    </li>
  `
}

function entryRow(ledger, entry, { showThing = false } = {}) {
  if (repeats(entry)) return recurringRow(ledger, entry)
  const thing = showThing && ledger.find("assets", entry.assetId)
  const details = [
    shortDate(entry.date),
    thing ? thing.name : null,
    ENTRY_TYPES[entry.type],
    entry.paidFrom ? `from ${ledger.accountName(entry.paidFrom)}` : null,
    entry.notes
  ].filter(Boolean).join(" · ")

  return html`
    <li class="row" data-action="edit" data-kind="upkeep" data-id="${entry.id}">
      <div><strong>${entry.name}</strong><small>${details}</small></div>
      <span class="amount">${money(entry.amount)}</span>
    </li>
  `
}

function emptyState() {
  return html`
    <section class="empty">
      <div class="emoji">🔧</div>
      <h2>Track what keeps things going</h2>
      <p>Log repairs and upgrades for your car or home, and what you put into hobbies and your health. See what each really costs, spot trends, and export a PDF timeline anytime.</p>
      <button class="primary wide" data-action="new" data-kind="assets">Add something to track</button>
    </section>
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
  return date ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""
}
