// The odds engine's screens: a way in on the Plan tab, and the answer.

import { OddsEngine, guessSetbacks, surprisesInLog } from "./odds_engine.js"
import { STRATEGIES } from "./payoff_plan.js"
import { FORMS, sheet, renderFields } from "./forms.js"
import { html, monthYear, whole } from "./helpers.js"

const SURE = "over 99%"

export const playingFutures = html`<p class="note">Playing your future 1,000 times…</p>`

export function oddsPanel(plan) {
  if (!plan.paysOff) return ""

  return html`
    <section class="card-panel checkin">
      <div>
        <strong>What are my real odds?</strong>
        <small>Plays your future 1,000 times, with car repairs and bad months thrown in.</small>
      </div>
      <button class="secondary" data-action="odds">Run it</button>
    </section>
  `
}

// Your odds up top, and the guesses behind them below, ready to change.
export function renderOddsForm(ledger) {
  const guesses = guessSetbacks(ledger)
  const fields = FORMS.odds.fields.map(field => ({ ...field, placeholder: guesses[field.name] }))

  return sheet("odds", { title: "The odds engine", cancel: "Close", submit: "Run" }, html`
    <div data-odds-result aria-live="polite">${playingFutures}</div>
    <h3>What could go wrong</h3>
    <div class="fields">${renderFields(fields, ledger.data.setbacks)}</div>
    <p class="note">The gray numbers are guesses. Type your own and tap Run, or clear one to go back to the guess.</p>
  `)
}

export function renderOdds(ledger) {
  const engine = new OddsEngine(ledger)

  return html`
    <div class="recap-hero">
      <small>Your chance of being debt-free by ${monthYear(engine.target)}</small>
      <h2>${chance(engine.chance)}</h2>
      <small>${range(engine)}</small>
    </div>

    ${advice(engine)}
    ${evenOdds(engine)}

    <ul class="odds">
      ${bar("As things are", engine.chance)}
      ${engine.changes.map(change => bar(nameOf(change), change.chance, change === engine.best))}
    </ul>

    ${finePrint(engine, ledger)}
  `
}

function range({ likely, nearlySure }) {
  if (!likely) return "In more than half of these futures, setbacks keep the cards from ever being paid off."
  if (+likely === +nearlySure) return html`At least 9 in 10 of your futures finish by <strong>${monthYear(likely)}</strong>.`
  return html`Half of your futures finish by <strong>${monthYear(likely)}</strong>${nearlySure ? html`, and 9 in 10 by <strong>${monthYear(nearlySure)}</strong>` : ""}.`
}

function advice({ best, chance: now }) {
  if (chance(now) === SURE) return html`<p>Your plan can take a hit. Almost every future still makes it on time.</p>`
  if (!best) return html`<p>None of the changes below would raise your odds.</p>`

  const name = html`<strong>${midSentence(nameOf(best))}</strong>`
  return chance(best.chance) === chance(now)
    ? html`<p>None of the changes below moves your odds much, but this one gets you out soonest: ${name}.</p>`
    : html`<p>The change that helps most: ${name}. It takes you from ${chance(now)} to <strong>${chance(best.chance)}</strong>.</p>`
}

// When the date stays a long shot, what it would take to make it a fair bet.
function evenOdds(engine) {
  if (Math.max(engine.chance, engine.best?.chance ?? 0) >= 0.5) return ""
  const extra = engine.extraForEvenOdds
  return html`<p>${extra
    ? html`About <strong>${whole(extra)} more a month</strong> would make ${monthYear(engine.target)} at least a coin flip.`
    : `Even $1,000 more a month wouldn't make ${monthYear(engine.target)} a coin flip. The later dates above are the ones to plan around.`}</p>`
}

function nameOf({ key, card, amount, strategy }) {
  return {
    monthly: "An extra $50 every month",
    once: "An extra $500, just this month",
    rate: `A rate 5 points lower on ${card?.name}`,
    charges: `No more new charges (${whole(amount)} a month)`,
    strategy: `Switching to ${STRATEGIES[strategy]?.name}`
  }[key]
}

function bar(label, share, isBest = false) {
  return html`
    <li class="${isBest ? "best" : ""}">
      <span>${label}</span>
      <strong>${chance(share)}</strong>
      <div class="meter"><span style="width: ${share * 100}%"></span></div>
    </li>
  `
}

function finePrint({ setbacks }, ledger) {
  const { surpriseEvery, surpriseCost, shortEvery, shortBy } = setbacks
  const logged = surprisesInLog(ledger)
  const fromLog = logged && logged.surpriseEvery === surpriseEvery && logged.surpriseCost === surpriseCost

  return html`
    <ul class="note fine-print">
      <li>This is an estimate. It imagines a surprise bill of about ${whole(surpriseCost)} every ${every(surpriseEvery)}${fromLog ? " (from the repairs in your Maintenance log)" : ""}, and a month you're about ${whole(shortBy)} short every ${every(shortEvery)}. Each one can be half that size, or half again as big.</li>
      <li>${ledger.knowsSavedSoFar || ledger.savingsTotal > 0
        ? `Savings pay for a setback first. You start with ${whole(ledger.knowsSavedSoFar ? ledger.savedSoFar : 0)} and add ${whole(ledger.savingsTotal)} a month. What they can't cover goes on the card you're focusing on.`
        : "You haven't entered any savings, so every setback goes on the card you're focusing on."}</li>
      <li>The odds only move when your numbers do. Nothing here changes your cards or your plan.</li>
    </ul>
  `
}

// A thousand tries can't promise never or always.
function chance(share) {
  const percent = Math.round(share * 100)
  return percent < 1 ? "under 1%" : percent > 99 ? SURE : `${percent}%`
}

function midSentence(text) { return text[0].toLowerCase() + text.slice(1) }
function every(months) { return months === 1 ? "month" : `${months} months` }
