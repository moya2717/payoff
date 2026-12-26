// The money forecast: how low checking gets before payday, a line of where it's
// heading, and what your balances say about your spending. Tap a day to see why.

import { html, money, shortDate, weekdayDate } from "./helpers.js"
import { balanceLine } from "./charts.js"
import { daysBetween } from "./pay_schedule.js"

const ENOUGH_DAYS = 21 // before we'll say what lands on a card in a month
const WORTH_SAYING = 25

export function forecastPanel(forecast) {
  if (!forecast.isKnown) return ""

  const { headline, detail, tone = "" } = outlook(forecast)
  return html`
    <section>
      <h3>Money forecast</h3>
      <figure class="chart forecast">
        <p class="headline ${tone}">${headline}</p>
        <p>${detail}</p>
        ${forecast.knowsBalance ? html`
          ${balanceLine(forecast.days, { title: `Checking through ${shortDate(forecast.lastDay)}`, detailOf: dayDetail })}
          ${basis(forecast)}
          ${newCharges(forecast.ledger)}` : ""}
        <button class="secondary wide" data-action="check-in">${forecast.knowsBalance ? "Update balances" : "Add your checking balance"}</button>
      </figure>
    </section>
  `
}

function outlook(forecast) {
  if (!forecast.knowsBalance) {
    const { total, payday } = forecast.dueBeforePayday
    return { headline: `${about(total)} goes out before ${shortDate(payday)}`, detail: "Add your checking balance, and this shows if you're covered each day." }
  }

  const { shortfall, lowest, today, lastDay } = forecast
  if (shortfall) return { tone: "bad", headline: `Checking runs out ${weekdayDate(shortfall.on)}`, detail: html`${blame(shortfall)} ${remedy(shortfall)}` }

  const isToday = +lowest.on === +today
  const range = `It should land between ${about(lowest.low)} and ${about(lowest.high)}.`
  return {
    tone: lowest.low < 0 ? "warn" : "",
    headline: `Lowest: ${about(lowest.balance)} ${isToday ? "today" : `on ${weekdayDate(lowest.on)}`}`,
    detail: lowest.low < 0 ? `That's close. ${range}` : isToday ? `After today it should stay higher, through ${shortDate(lastDay)}.` : range
  }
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
  const plan = `To cover it, ${listed.format(fixes.map(fix => REMEDIES[fix.type](fix)))}.`
  return Math.round(stillShort) > 0 ? `${plan} You'd still need ${about(stillShort)}: try a later due date, or less spending that week.` : plan
}

function dayDetail({ on, moves, spending, balance, low, high }) {
  const lines = [
    ...moves.map(({ type, name, amount }) => `${type === "paycheck" ? "Payday" : name} ${amount > 0 ? "+" : "−"}${money(Math.abs(amount))}`),
    ...(spending > 0 ? [`everyday spending −${money(spending)}`] : [])
  ]
  return `${weekdayDate(on)}: ${lines.join(", ") || "nothing due"}. About ${about(Math.abs(balance))} ${balance < 0 ? "short" : "left"}${high > low ? `, likely ${about(low)} to ${about(high)}` : ""}.`
}

// What the forecast stands on, and how the last one did.
function basis({ pace, age, spentSince, unticked, unsent }) {
  const { latest, perDay, budget, days } = pace
  const missed = latest && Math.round(Math.abs(latest.spent - latest.expected))

  return html`
    <p class="note">${days
      ? `Counts on ${about(perDay)} a day of everyday spending, from ${plural(days, "day")} of your balances${budget ? ` and your ${about(budget)} budget` : ""}.`
      : `Counts on your budget of ${about(budget)} a day for everyday spending. Update your balances now and then, and it learns what you really spend.`}
      ${age > 0 ? `${about(spentSince)} is already taken off for the ${age === 1 ? "day" : `${age} days`} since you typed checking.` : ""}
      ${latest ? `The last forecast was ${about(missed)} off after ${plural(daysBetween(new Date(`${latest.from}T00:00`), new Date(`${latest.on}T00:00`)), "day")}.` : ""}</p>
    ${unticked ? html`<p class="note">This counts your ${shortDate(unticked.due)} paycheck, which isn't ticked off yet.</p>` : ""}
    ${unsent.length ? html`<p class="note">This leaves out ${listed.format(unsent.map(({ name, owed }) => `${about(owed)} ${name === "Savings" ? "to savings" : name[0].toLowerCase() + name.slice(1)}`))}, since that hadn't gone out when you last typed checking. Safe to spend still holds it back.</p>` : ""}
  `
}

// What's landing on each card, when your plan doesn't already count on it.
function newCharges(ledger) {
  return ledger.all("cards").map(card => {
    const { days, perDay } = ledger.chargesPace(card)
    const monthly = Math.round(perDay * 365 / 12)
    const planned = Number(card.monthlyCharges) || 0
    if (days < ENOUGH_DAYS || Math.abs(monthly - planned) < WORTH_SAYING) return ""

    return html`<p class="note"><strong>${card.name}</strong> gets ${about(monthly)} a month in new charges. Your plan counts on ${about(planned)}.
      <a href="#today" data-action="count-charges" data-id="${card.id}" data-amount="${monthly}">Use ${about(monthly)}</a>, unless that's already in your budget.</p>`
  })
}

function plural(count, thing) { return `${count} ${thing}${count === 1 ? "" : "s"}` }
function about(amount) { return money(Math.round(amount) || 0, { whole: true }) }
