// The answer to "would a lower rate help?", for an offer you've typed in.
// Nothing here is saved: your cards and your plan stay exactly as they are.

import { RateOffer } from "./rate_offer.js"
import { STRATEGIES } from "./payoff_plan.js"
import { FORMS, sheet, renderFields } from "./forms.js"
import { html, money, percent, monthYear, duration, whole } from "./helpers.js"

export const waitingForOffer = html`<p class="note">Type in the offer, and the answer shows up here. This only tries it out. Your cards and plan stay as they are.</p>`

// Type in an offer, and the answer shows up under it as you go.
export function renderOfferForm(cards) {
  const names = cards.map(card => ({ value: card.id, label: card.name }))
  const choices = names.length > 1 ? [{ value: "", label: "Whichever helps most" }, ...names] : [{ ...names[0], value: "" }]

  return sheet("offer", { title: "Lower-rate check", cancel: "Close", submit: "Check" }, html`
    <div class="fields">${renderFields(FORMS.offer.fields, {}, { cards: choices })}</div>
    <div data-offer-result aria-live="polite">${waitingForOffer}</div>
  `)
}

// Re-rendered live as you type, without redrawing the form.
export function renderRateOffer(ledger, { cardId, lowerRate, lowerMonths, ...typed }) {
  const plan = ledger.plan()
  const terms = typed.kind === "lower" ? { kind: "lower", rate: lowerRate, months: lowerMonths } : typed
  const best = RateOffer.best(plan, terms)
  const card = plan.cards.find(card => card.id === cardId)
  const offer = card ? new RateOffer(plan, card, terms) : best
  const comparable = Number.isFinite(offer.cost)

  return html`
    ${verdict(offer, { picked: !card && plan.cards.length > 1 })}
    ${betterCard(offer, best)}
    ${comparable ? comparison(offer) : ""}
    ${comparable ? whenItEnds(offer) : ""}
    ${comparable ? finePrint(offer, ledger) : ""}
  `
}

function verdict(offer, { picked }) {
  const { headline, tone, body } = VERDICTS[offer.verdict](offer)
  return html`
    <div class="answer ${tone}">
      <h3>${headline}</h3>
      <p>${body}</p>
      <p>${whichCard(offer, picked)}</p>
    </div>
  `
}

const VERDICTS = {
  yes: offer => offer.now.paysOff
    ? { tone: "good", headline: `Yes, it could save you about ${whole(savings(offer))}`, body: html`That's ${offer.fee ? html`after the ${whole(offer.fee)} fee, ` : ""}with the same money going to your cards each month.${sooner(offer)}` }
    : { tone: "good", headline: "Yes, it could turn things around", body: html`As things are, these cards never get paid off. With this, you'd be debt-free by <strong>${monthYear(offer.after.debtFreeOn)}</strong>.` },

  close: offer => ({ tone: "", headline: "Too close to call", body: offer.isTransfer
    ? `On paper you'd come out about ${whole(savings(offer))} ahead. A few weeks' wait for the transfer to go through could use that up.`
    : `On paper it saves about ${whole(savings(offer))}, which is too small to count on.` }),

  no: offer => ({ tone: "bad", headline: "No, this wouldn't help", body: whyNot(offer) }),

  never: offer => offer.now.paysOff
    ? { tone: "bad", headline: "No, this would make things worse", body: "With this, interest and new charges would outgrow your payments, and these cards would never get paid off." }
    : { tone: "bad", headline: "Not by itself", body: "Even with this, your payments can't get ahead of the interest and new charges. Put more toward your cards each month first." },

  unaffordable: offer => ({ tone: "bad", headline: "Not with the money in your plan", body: `With the new card, your minimum payments would come to ${money(offer.minimums)} a month, and your plan can have as little as ${money(offer.leastMoney)} for them.` })
}

function sooner({ monthsSooner: months, after }) {
  return months > 0 ? html` You'd be debt-free by <strong>${monthYear(after.debtFreeOn)}</strong>, ${duration(months)} sooner.` : ""
}

function whyNot(offer) {
  const more = -savings(offer)
  const cost = more >= 1 ? `You'd pay about ${whole(more)} more than if you leave things alone.` : "You'd pay about the same as if you leave things alone."
  if (!offer.fee) return cost
  return `${cost} ${offer.after.totalInterest < offer.now.totalInterest
    ? `It saves some interest, but not enough to cover the ${whole(offer.fee)} fee.`
    : `The new card would charge at least as much interest, plus the ${whole(offer.fee)} fee.`}`
}

function whichCard({ card, isTransfer, moved, verdict }, picked) {
  if (!picked) return isTransfer ? html`This moves ${whole(moved)} from <strong>${card.name}</strong>.` : html`This lowers the rate on <strong>${card.name}</strong>.`

  const action = isTransfer ? html`move ${whole(moved)} from <strong>${card.name}</strong>` : html`lower the rate on <strong>${card.name}</strong>`
  return ["yes", "close"].includes(verdict)
    ? html`Your best choice is to ${action}.`
    : html`That's true of all your cards. The closest was to ${action}.`
}

function betterCard(offer, best) {
  if (best.card === offer.card || !["yes", "close"].includes(best.verdict)) return ""
  const more = offer.cost - best.cost
  if (more < 1) return ""
  return html`<p class="note"><strong>${best.card.name}</strong> would be a better card for this${Number.isFinite(more) ? `: about ${whole(more)} more saved` : ""}.</p>`
}

// In whole dollars, so the savings always match the table under them.
function costs({ now, after, fee }) { return [now.totalInterest, after.totalInterest, fee].map(Math.round) }
function savings(offer) {
  const [before, then, fee] = costs(offer)
  return before - then - fee
}

function comparison(offer) {
  const { now, after, isTransfer } = offer
  const [before, then, fee] = costs(offer)
  const never = "Never"

  return html`
    <table class="compare">
      <thead><tr><td></td><th scope="col">As things are</th><th scope="col">With this</th></tr></thead>
      <tbody>
        <tr><th scope="row">Interest</th><td>${now.paysOff ? whole(before) : never}</td><td>${whole(then)}</td></tr>
        ${isTransfer ? html`<tr><th scope="row">Transfer fee</th><td>${whole(0)}</td><td>${whole(fee)}</td></tr>` : ""}
        ${isTransfer ? html`<tr class="sum"><th scope="row">Total cost</th><td>${now.paysOff ? whole(before) : never}</td><td>${whole(then + fee)}</td></tr>` : ""}
        <tr><th scope="row">Debt-free</th><td>${monthYear(now.debtFreeOn)}</td><td>${monthYear(after.debtFreeOn)}</td></tr>
      </tbody>
    </table>
  `
}

// The catch in most offers: what's still owed when the good rate runs out.
function whenItEnds({ endsOn, rate, laterApr, card, isTransfer, leftWhenItEnds: left }) {
  if (!endsOn) return ""
  const name = isTransfer ? "the new card" : card.name

  return left > 0
    ? html`<p class="caution">About <strong>${whole(left)}</strong> would still be on ${name} when the ${percent(rate)} rate ends in ${monthYear(endsOn)}. It's charged ${percent(isTransfer ? laterApr : card.apr)} from then on, and that's counted here.</p>`
    : html`<p class="note">The ${percent(rate)} rate ends in ${monthYear(endsOn)}. Your plan has ${name} paid off by then.</p>`
}

function finePrint({ card, now, isTransfer }, ledger) {
  const late = ledger.statusFor(card)?.state === "late"

  return html`
    <ul class="note fine-print">
      ${late ? html`<li><strong>${card.name} has a missed payment.</strong> Catch that up first, whatever you decide.</li>` : ""}
      <li>Both sides send the same money each month, in your plan's ${STRATEGIES[now.strategy].name} order.</li>
      ${now.chargesTotal > 0 ? html`<li>The ${money(now.chargesTotal)} a month of new charges stays on the cards it's on now.</li>` : ""}
      ${isTransfer ? html`
        <li>This assumes you buy nothing with the new card. Purchases can be charged its full rate right away.</li>
        <li>Keep paying ${card.name} until the transfer shows up. It charges interest while you wait.</li>
        <li>Banks usually won't move a balance between two of their own cards, and approval and your limit are up to them.</li>` : ""}
      <li>It's an estimate. Interest here is monthly, and real cards charge it daily, so expect both sides to cost a bit more.</li>
    </ul>
  `
}
