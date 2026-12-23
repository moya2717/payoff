// A RateOffer answers one question: "Would this lower rate really save me money?"
//
// The offer is either a balance transfer (part or all of a card moves to a new
// one, plus a fee) or a lower APR on a card you keep. We run your payoff plan
// twice with the same money each month, once as things are and once with the
// offer, and compare what each one costs in interest and fees.
//
// It's pure math, and it never touches your saved cards.

import { rateOn } from "./payoff_plan.js"
import { addMonths, isoDate } from "./pay_schedule.js"

const NEW_CARD = "new-card"

// Savings smaller than this are too close to call, however good the math looks.
const WORTH_THE_TROUBLE = 25

export class RateOffer {
  // Tries the offer on every card and keeps the one it helps most.
  static best(plan, terms) {
    const offers = plan.cards.map(card => new RateOffer(plan, card, terms))
    return offers.reduce((best, offer) => offer.cost < best.cost ? offer : best)
  }

  // months is how long the rate lasts; without it, the rate is for good.
  // laterApr is what a new card charges after that.
  constructor(plan, card, { kind = "transfer", amount, fee, rate, months, laterApr, minimumPayment }) {
    this.now = plan
    this.card = card
    this.kind = kind
    this.rate = Number(rate) || 0
    this.endsOn = months ? addMonths(plan.startOn, Number(months)) : null
    this.laterApr = laterApr

    this.moved = this.isTransfer ? Math.min(Number(amount) || Infinity, Number(card.balance)) : 0
    this.fee = round(this.moved * (Number(fee) || 0) / 100)
    this.after = this.isTransfer ? this.#planAfterTransfer(minimumPayment) : this.#planAtLowerRate()
  }

  get isTransfer() { return this.kind === "transfer" }

  get costNow() { return this.now.paysOff ? this.now.totalInterest : Infinity }
  get cost() { return this.after.paysOff && this.isAffordable ? round(this.after.totalInterest + this.fee) : Infinity }
  get saved() { return this.cost === this.costNow ? 0 : round(this.costNow - this.cost) }
  get monthsSooner() { return this.now.monthsToFreedom - this.after.monthsToFreedom }

  // A new card brings its own minimum. If the plan's money can't cover every
  // minimum, it isn't the same money anymore and there's nothing to compare.
  get isAffordable() {
    return this.after.months.every((_, index) => index === 0 || this.minimums <= this.now.regularMoneyIn(index))
  }
  get minimums() { return this.after.minimumsTotal / 100 }
  get leastMoney() { return Math.min(...this.after.months.slice(1).map((_, i) => this.now.regularMoneyIn(i + 1))) }

  // What the offer has to beat: a transfer can take weeks to go through, so a
  // month of the interest it was supposed to save is easily lost.
  get margin() {
    const balance = this.isTransfer ? this.moved : Number(this.card.balance)
    return Math.max(WORTH_THE_TROUBLE, balance * (rateOn(this.card, this.now.startOn) - this.rate) / 100 / 12)
  }

  // A tie goes to staying put, because that takes no work.
  get verdict() {
    if (!this.isAffordable) return "unaffordable"
    if (!this.after.paysOff) return "never"
    if (this.saved <= 0) return "no"
    return this.saved < this.margin ? "close" : "yes"
  }

  // What's still owed on the offer's rate when it runs out.
  get leftWhenItEnds() {
    const id = this.isTransfer ? NEW_CARD : this.card.id
    return this.after.promoWarnings.find(warning => warning.card.id === id)?.remaining ?? 0
  }

  #planAfterTransfer(minimumPayment) {
    const left = round(this.card.balance - this.moved)
    const newCard = {
      id: NEW_CARD,
      name: "New card",
      balance: round(this.moved + this.fee),
      apr: this.laterApr,
      promoApr: this.rate,
      promoEndsOn: isoDate(this.endsOn),
      minimumPayment
    }

    // The new card's first bill comes next month.
    return this.now.with({
      cards: [...this.#replaceCard({ balance: left, minimumPayment: this.#minimumOn(left), movedOut: true }), newCard],
      minimumsLeft: { ...this.now.options.minimumsLeft, [NEW_CARD]: 0 }
    })
  }

  // A minimum you typed in shrinks along with the balance.
  #minimumOn(left) {
    const entered = Number(this.card.minimumPayment)
    return entered > 0 ? Math.max(Math.min(entered, 25), round(entered * left / this.card.balance)) : null
  }

  #planAtLowerRate() {
    const terms = this.endsOn ? { promoApr: this.rate, promoEndsOn: isoDate(this.endsOn) } : { apr: this.rate }
    return this.now.with({ cards: this.#replaceCard(terms) })
  }

  #replaceCard(changes) {
    return this.now.cards.map(card => card === this.card ? { ...card, ...changes } : card)
  }
}

function round(dollars) { return Math.round(dollars * 100) / 100 }
