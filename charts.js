// Small SVG charts, drawn as plain markup. Each category keeps its color
// everywhere (set in app.css as --cat-<key>), so filtering never repaints one.
// Tap a column to read its numbers in the line under the chart.

import { html, money } from "./helpers.js"
import { CATEGORIES } from "./upkeep.js"

const WIDTH = 340
const HEIGHT = 160
const LEFT = 36
const BOTTOM = 18
const TOP = 8
const GAP = 2

// Spending per month, stacked by category.
export function stackedMonths(series, { title }) {
  const categories = Object.keys(CATEGORIES).filter(key => series.some(month => month.byCategory[key]))
  const max = niceMax(Math.max(...series.map(month => month.total)))
  const plotHeight = HEIGHT - BOTTOM - TOP
  const slot = (WIDTH - LEFT) / series.length
  const barWidth = Math.min(18, slot - 6)
  const y = value => TOP + plotHeight - value / max * plotHeight
  const latest = [...series].reverse().find(month => month.total > 0)

  return html`
    <figure class="chart">
      <figcaption>${title}</figcaption>
      ${categories.length > 1 ? legend(categories) : ""}
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${title}">
        ${grid(max, y)}
        ${series.map((month, i) => {
          const x = LEFT + i * slot + (slot - barWidth) / 2
          let base = TOP + plotHeight
          const present = categories.filter(key => month.byCategory[key])
          const segments = present.map((key, j) => {
            const height = Math.max(1, month.byCategory[key] / max * plotHeight - (j > 0 ? GAP : 0))
            const top = base - height - (j > 0 ? GAP : 0)
            const shape = j === present.length - 1 ? roundedTop(x, top, barWidth, height) : `M${x},${top}h${barWidth}v${height}h${-barWidth}z`
            base = top
            return html`<path d="${shape}" fill="var(--cat-${key})"></path>`
          })
          return html`
            ${segments}
            <text x="${x + barWidth / 2}" y="${HEIGHT - 4}" class="axis" text-anchor="middle">${monthLetter(month.month)}</text>
            <rect class="hit" x="${LEFT + i * slot}" y="0" width="${slot}" height="${HEIGHT}" data-action="chart-detail" data-detail="${monthDetail(month)}"></rect>
          `
        })}
      </svg>
      <p class="chart-detail">${latest ? monthDetail(latest) : "Nothing logged in the last 12 months."}</p>
    </figure>
  `
}

// How often something happened each month: one series, one color.
export function countMonths(series, { title, category, unit = "time", units = `${unit}s` }) {
  const max = Math.max(4, ...series.map(month => month.count))
  const plotHeight = HEIGHT - BOTTOM - TOP
  const slot = (WIDTH - LEFT) / series.length
  const barWidth = Math.min(18, slot - 6)
  const y = value => TOP + plotHeight - value / max * plotHeight
  const peak = Math.max(...series.map(month => month.count))
  const plural = count => `${count} ${count === 1 ? unit : units}`

  return html`
    <figure class="chart">
      <figcaption>${title}</figcaption>
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${title}">
        ${grid(max, y, value => String(Math.round(value)))}
        ${series.map((month, i) => {
          const x = LEFT + i * slot + (slot - barWidth) / 2
          const height = month.count / max * plotHeight
          const labeled = month.count > 0 && (month.count === peak || i === series.length - 1)
          return html`
            ${month.count ? html`<path d="${roundedTop(x, y(month.count), barWidth, height)}" fill="var(--cat-${category})"></path>` : ""}
            ${labeled ? html`<text x="${x + barWidth / 2}" y="${y(month.count) - 4}" class="value" text-anchor="middle">${month.count}</text>` : ""}
            <text x="${x + barWidth / 2}" y="${HEIGHT - 4}" class="axis" text-anchor="middle">${monthLetter(month.month)}</text>
            <rect class="hit" x="${LEFT + i * slot}" y="0" width="${slot}" height="${HEIGHT}" data-action="chart-detail"
              data-detail="${monthName(month.month)}: ${plural(month.count)}, ${money(month.total)}"></rect>
          `
        })}
      </svg>
      <p class="chart-detail">${trendSentence(series, plural)}</p>
    </figure>
  `
}

// Where a balance is heading, a point a day: the line, the range it should land in,
// and the days money moves. days: [{ on, balance, low, high, moves }]
export function balanceLine(days, { title, detailOf }) {
  const top = niceMax(Math.max(...days.map(day => day.high)))
  const bottom = Math.min(0, ...days.map(day => day.low))
  const slot = (WIDTH - LEFT) / days.length
  const x = i => LEFT + (i + 0.5) * slot
  const y = value => TOP + (top - value) / (top - bottom) * (HEIGHT - BOTTOM - TOP)
  const path = values => values.map((value, i) => `${i ? "L" : "M"}${point(x(i))},${point(y(value))}`).join("")
  const edge = days.map((day, i) => `L${point(x(i))},${point(y(day.low))}`).reverse().join("")
  const lowest = days.reduce((low, day, i) => day.balance < days[low].balance ? i : low, 0)
  const labelEvery = Math.ceil(days.length / 5)

  return html`
    <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${title}">
      ${grid(top, y)}
      <path class="range" d="${path(days.map(day => day.high))}${edge}Z"></path>
      <path class="line" d="${path(days.map(day => day.balance))}"></path>
      ${days.map(({ on, moves, balance }, i) => html`
        ${moves.length ? html`<circle class="${moves.some(({ amount }) => amount > 0) ? "payday" : "bill"}" cx="${point(x(i))}" cy="${point(y(balance))}" r="4"></circle>` : ""}
        ${i % labelEvery === 0 ? html`<text x="${point(x(i))}" y="${HEIGHT - 4}" class="axis" text-anchor="middle">${on.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</text>` : ""}`)}
      <text x="${point(Math.min(Math.max(x(lowest), LEFT + 16), WIDTH - 16))}" y="${point(y(days[lowest].balance) + 15)}" class="value" text-anchor="middle">${money(Math.round(days[lowest].balance), { whole: true })}</text>
      ${days.map((day, i) => html`<rect class="hit" x="${point(LEFT + i * slot)}" y="0" width="${point(slot)}" height="${HEIGHT}" data-action="chart-detail" data-detail="${detailOf(day)}"></rect>`)}
    </svg>
    <ul class="legend">
      <li><span class="swatch payday"></span>Payday</li>
      <li><span class="swatch bill"></span>Bills</li>
      <li><span class="swatch range"></span>Likely range</li>
    </ul>
    <p class="chart-detail">Tap a day to see what moves the money.</p>
  `
}

function point(number) { return Math.round(number * 10) / 10 }

// Ranked totals as horizontal bars, each labeled with its value.
// rows: [{ label, total, color }]
export function rankedBars(rows, { title }) {
  const max = Math.max(...rows.map(row => row.total), 1)
  return html`
    <figure class="chart">
      <figcaption>${title}</figcaption>
      <ul class="bars">
        ${rows.map(row => html`
          <li>
            <span class="bar-label">${row.label}</span>
            <span class="bar-track"><span class="bar" style="width: ${Math.max(2, row.total / max * 100)}%; background: ${row.color}"></span></span>
            <span class="bar-value">${money(row.total, { whole: true })}</span>
          </li>`)}
      </ul>
    </figure>
  `
}

function legend(categories) {
  return html`<ul class="legend">${categories.map(key => html`<li><span class="swatch" style="background: var(--cat-${key})"></span>${CATEGORIES[key].name}</li>`)}</ul>`
}

function grid(max, y, format = value => money(value, { whole: true }).replace(/,000$/, "k")) {
  return [0, max / 2, max].map(value => html`
    <line x1="${LEFT}" x2="${WIDTH}" y1="${y(value)}" y2="${y(value)}" class="${value === 0 ? "baseline" : "gridline"}"></line>
    <text x="${LEFT - 6}" y="${y(value) + 3}" class="axis" text-anchor="end">${value === 0 ? "0" : format(value)}</text>
  `)
}

// A bar whose top corners are rounded (4px) and whose base sits flat on the axis.
function roundedTop(x, top, width, height) {
  const r = Math.min(4, width / 2, height)
  return `M${x},${top + height}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${top + height}Z`
}

function monthDetail(month) {
  const parts = Object.entries(month.byCategory).sort((a, b) => b[1] - a[1]).map(([key, total]) => `${CATEGORIES[key].emoji} ${money(total, { whole: true })}`)
  return `${monthName(month.month)}: ${money(month.total)}${parts.length > 1 ? ` (${parts.join(" · ")})` : ""}`
}

function trendSentence(series, plural) {
  const recent = series.slice(-3).reduce((sum, month) => sum + month.count, 0)
  const before = series.slice(-6, -3).reduce((sum, month) => sum + month.count, 0)
  if (recent === 0 && before === 0) return "Nothing logged recently. Tap a month for details."
  const direction = recent > before ? "up from" : recent < before ? "down from" : "same as"
  return `Last 3 months: ${plural(recent)}, ${direction} ${before} the 3 before.`
}

// Round the axis top up to 1, 2, 2.5, 4, or 5 times a power of ten.
function niceMax(value) {
  if (!(value > 0)) return 100
  const power = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 2.5, 4, 5, 10].map(step => step * power).find(step => step >= value)
}

function monthLetter(date) { return date.toLocaleDateString("en-US", { month: "narrow" }) }
function monthName(date) { return date.toLocaleDateString("en-US", { month: "short", year: "numeric" }) }
