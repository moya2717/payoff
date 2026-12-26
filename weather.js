// Money weather: the next two weeks of your checking account, one small tile a day.
// Tap a day to see what moves the money.

import { MoneyWeather } from "./money_weather.js"
import { html, money, shortDate, weekdayDate } from "./helpers.js"
import { daysBetween } from "./pay_schedule.js"

const SKIES = { sun: "☀️", rain: "🌧️", storm: "⛈️" }

export function weatherPanel(ledger) {
  const weather = new MoneyWeather(ledger)
  if (!weather.isKnown) return ""

  const { headline, detail } = outlook(weather)
  return html`
    <section>
      <h3>Money weather</h3>
      <figure class="chart weather">
        <p class="headline">${headline}</p>
        ${detail ? html`<p>${detail}</p>` : ""}
        <div class="sky">${weather.days.map(tile)}</div>
        <p class="chart-detail">${weather.knowsBalance ? "What's left in checking each day, after everyday spending. Tap a day to see why." : "Tap a day to see what's due."}</p>
        ${basis(weather, ledger)}
      </figure>
    </section>
  `
}

// For the Plan tab: only speaks up when a storm is coming.
export function stormAlert(ledger) {
  const { storm } = new MoneyWeather(ledger)
  if (!storm) return ""
  return html`<div class="alert bad"><strong>⛈️ Checking could run out on ${weekdayDate(storm.on)}.</strong> ${blame(storm)} <a href="#paychecks" data-action="tab" data-tab="paychecks">See your money weather →</a></div>`
}

function outlook(weather) {
  if (!weather.knowsBalance) {
    const { total, payday } = weather.dueBeforePayday
    return { headline: `${about(total)} goes out before ${shortDate(payday)}`, detail: "Add your checking balance, and this shows if you're covered each day." }
  }

  const { storm, tightest } = weather
  if (storm) return { headline: `⛈️ Checking runs out ${weekdayDate(storm.on)}`, detail: html`${blame(storm)} ${remedy(storm)}` }
  if (tightest.sky === "rain") return { headline: `🌧️ Covered, but tight on ${weekdayDate(tightest.on)}`, detail: `About ${about(tightest.balance)} left in checking that day.` }
  return { headline: "☀️ Clear for two weeks", detail: `The lowest checking gets is about ${about(tightest.balance)}, on ${weekdayDate(tightest.on)}.` }
}

function blame({ causes, payday, short }) {
  if (!causes.length) return `You'd be about ${about(short)} short by your ${shortDate(payday)} paycheck.`
  return `${causes.map(({ name, on }) => `${name} (${shortDate(on)})`).join(" and ")} ${causes.length > 1 ? "come" : "comes"} out before your ${shortDate(payday)} paycheck, leaving you about ${about(short)} short.`
}

const listed = new Intl.ListFormat("en-US")

const REMEDIES = {
  extra: ({ amount, cards }) => `send ${about(amount)} less to ${listed.format(cards)}`,
  savings: ({ amount }) => `hold back ${about(amount)} of what's going to savings`,
  saved: ({ amount }) => `move ${about(amount)} over from savings`
}

function remedy({ fixes, stillShort }) {
  if (!fixes.length) return "A later due date or less spending that week could cover it."
  const plan = `To clear it, ${listed.format(fixes.map(fix => REMEDIES[fix.type](fix)))}.`
  return Math.round(stillShort) > 0 ? `${plan} You'd still need ${about(stillShort)}: try a later due date, or less spending that week.` : plan
}

function tile({ on, moves, spending, balance, sky }) {
  const payday = moves.some(({ type }) => type === "paycheck")
  const out = moves.filter(({ amount }) => amount < 0).reduce((sum, { amount }) => sum + amount, 0)
  const figure = sky ? tiny(balance) : out ? tiny(out) : ""

  return html`
    <button class="${sky ?? ""} ${payday ? "payday" : ""}" data-action="chart-detail" data-detail="${dayDetail({ on, moves, spending, balance })}" aria-label="${weekdayDate(on)}${sky ? `, about ${about(balance)} left` : ""}">
      <small>${on.toLocaleDateString("en-US", { weekday: "short" })} ${on.getDate()}</small>
      <span aria-hidden="true">${sky ? SKIES[sky] : payday ? "💵" : out ? "🧾" : "·"}</span>
      <strong>${figure}</strong>
    </button>
  `
}

function dayDetail({ on, moves, spending, balance }) {
  const lines = [
    ...moves.map(({ type, name, amount }) => `${type === "paycheck" ? "Payday" : name} ${amount > 0 ? "+" : "−"}${money(Math.abs(amount))}`),
    ...(spending > 0 ? [`everyday spending −${money(spending)}`] : [])
  ]
  return `${weekdayDate(on)}: ${lines.join(", ") || "nothing due"}.${balance === null ? "" : ` ${money(Math.abs(balance))} ${balance < 0 ? "short" : "left"}.`}`
}

// What the forecast is standing on, when that's worth knowing.
function basis({ knowsBalance, unticked, today }, ledger) {
  if (!knowsBalance) return ""
  const typedOn = Number(ledger.data.checkInAt) ? new Date(ledger.data.checkInAt) : null
  const age = typedOn ? daysBetween(typedOn, today) : 0

  return html`
    ${unticked ? html`<p class="note">This counts your ${shortDate(unticked.payday)} paycheck, which isn't ticked off yet.</p>` : ""}
    ${age > 7 ? html`<p class="note">You last typed your checking balance ${age} days ago, and everyday spending since then isn't in it. <a href="#paychecks" data-action="check-in">Update it →</a></p>` : ""}
  `
}

function about(amount) { return money(Math.round(amount) || 0, { whole: true }) }

// Small enough for a tile: −$85, $940, $2.4k.
function tiny(amount) {
  const size = Math.abs(Math.round(amount))
  return `${Math.round(amount) < 0 ? "−" : ""}$${size >= 1000 ? `${(size / 1000).toFixed(1)}k` : size}`
}
