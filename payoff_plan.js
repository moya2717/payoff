// A PayoffPlan answers one question: "If I put this much toward my cards every
// month, what should each card get, and when am I debt-free?"
//
// It's pure math. No DOM, no storage. Money is tracked in whole cents so the
// numbers never drift. Each simulated month we:
//
//   1. Pay every card its minimum (the bank requires it).
//   2. Pour every remaining dollar into the top-priority card, then the next.
//   3. Let interest accrue on whatever is left.
//   4. Add any new charges you're still putting on the cards.
//
// Windfalls (a tax refund, a third paycheck) land in the month they arrive and
// go straight into step 2.
//
// When a card is paid off, its minimum rolls into the extra pot automatically,
// because the monthly total stays the same. That's what makes it snowball.

export const STRATEGIES = {
  avalanche: {
    name: "Avalanche",
    summary: "Highest interest rate first. Mathematically the cheapest way out.",
    compare: (a, b) => b.rate - a.rate || a.cents - b.cents
  },
  snowball: {
    name: "Snowball",
    summary: "Smallest balance first. Costs more, but you knock out cards sooner.",
    compare: (a, b) => a.cents - b.cents || b.rate - a.rate
  }
}

const MAX_MONTHS = 600

export class PayoffPlan {
  // paidNow and minimumsPaid are what you've already paid toward cards this
  // month. Balances already reflect it, so the first month only plans the rest.
  constructor({ cards, monthlyPayment, strategy = "avalanche", startOn = new Date(), rollover = true, extras = [], charges = true, paidNow = 0, minimumsPaid = [], pastDue = {} }) {
    this.cards = cards.filter(card => toCents(card.balance) > 0)
    this.strategy = STRATEGIES[strategy] ? strategy : "avalanche"
    this.startOn = firstOfMonth(startOn)
    this.rollover = rollover
    this.charges = charges
    this.extras = extrasByMonth(extras, this.startOn)

    // A fixed amount, or a function of the month (when it follows your paychecks).
    this.paymentFor = typeof monthlyPayment === "function" ? monthlyPayment : () => monthlyPayment
    this.minimumsTotal = sum(this.cards.map(minimumCentsFor))
    this.paidNowCents = toCents(paidNow)
    this.minimumsPaid = new Set(minimumsPaid)
    // A missed payment (plus its late fee) gets paid first, on top of the minimum.
    this.pastDueCents = new Map(Object.entries(pastDue).map(([id, dollars]) => [id, toCents(dollars)]))
    this.minimumsDueNow = sum(this.cards.filter(card => !this.minimumsPaid.has(card.id)).map(minimumCentsFor)) + sum([...this.pastDueCents.values()])
    this.requestedCents = toCents(this.paymentFor(0))
    this.shortfall = Math.max(0, this.minimumsTotal - this.requestedCents) / 100
    this.budgetCents = this.#budgetFor(0)

    this.#simulate()
  }

  get monthlyPayment() { return this.budgetCents / 100 }
  get paidNow() { return this.paidNowCents / 100 }
  // This month's full budget for cards, counting what's already been paid.
  get budgetThisMonth() { return Math.max(this.requestedCents, this.minimumsTotal) / 100 }
  get monthsToFreedom() { return this.months.length }
  get debtFreeOn() { return this.paysOff ? addMonths(this.startOn, this.months.length - 1) : null }
  // Months to freedom, counting the last month as a fraction: how much of that
  // month's money it actually takes. Small payments move this even when they
  // don't change the month you're debt-free.
  get exactMonths() {
    const last = this.months.at(-1)
    if (!this.paysOff || !last) return this.paysOff ? 0 : Infinity
    return this.months.length - 1 + (last.availableCents > 0 ? Math.min(1, last.paidCents / last.availableCents) : 1)
  }
  get totalInterest() { return sum(this.months.map(m => m.interestCents)) / 100 }
  get totalPaid() { return sum(this.months.map(m => m.paidCents)) / 100 }
  get thisMonth() { return this.months[0]?.payments ?? [] }
  get chargesTotal() { return this.charges ? sum(this.cards.map(card => toCents(card.monthlyCharges))) / 100 : 0 }

  // The card getting the most beyond its minimum in a given month.
  focusIn(monthIndex = 0) {
    const payments = this.months[monthIndex]?.payments ?? []
    const extra = ({ card, amount }) => amount - minimumCentsFor(card) / 100
    return payments.filter(p => extra(p) > 0.005).sort((a, b) => extra(b) - extra(a))[0]?.card ?? null
  }

  // The next card in line for extra money, even in a month with none to give.
  get topPriority() {
    const ranked = this.cards.map(card => ({ card, cents: toCents(card.balance), rate: rateOn(card, this.startOn) }))
    return ranked.sort(STRATEGIES[this.strategy].compare)[0]?.card ?? null
  }

  payoffMonthFor(cardId) { return this.payoffs.get(cardId) }
  payoffDateFor(cardId) {
    const index = this.payoffs.get(cardId)
    return index === undefined ? null : addMonths(this.startOn, index)
  }

  // Cards whose 0% (or low) promo ends before they're paid off, and how much
  // will still be owed when the regular APR kicks in.
  get promoWarnings() {
    return this.cards.flatMap(card => {
      const leftover = this.promoLeftovers.get(card.id)
      return leftover ? [{ card, endsOn: promoEndFor(card), remaining: leftover / 100 }] : []
    })
  }

  // Never less than the minimums: those get paid no matter what.
  #budgetFor(index) {
    if (index === 0) return Math.max(toCents(this.paymentFor(0)) - this.paidNowCents, this.minimumsDueNow)
    return Math.max(toCents(this.paymentFor(index)), this.minimumsTotal)
  }

  #simulate() {
    const accounts = this.cards.map(card => ({
      card,
      cents: toCents(card.balance),
      minimumCents: minimumCentsFor(card),
      rate: 0
    }))

    this.months = []
    this.payoffs = new Map()
    this.promoLeftovers = new Map()
    this.paysOff = true

    for (let index = 0; accounts.some(a => a.cents > 0); index++) {
      if (index >= MAX_MONTHS) { this.paysOff = false; break }

      const date = addMonths(this.startOn, index)
      const open = accounts.filter(a => a.cents > 0)
      open.forEach(a => { a.rate = rateOn(a.card, date) })

      const paid = new Map()
      const pay = (account, cents) => {
        const amount = Math.min(cents, account.cents)
        account.cents -= amount
        paid.set(account.card.id, (paid.get(account.card.id) ?? 0) + amount)
        return amount
      }

      let pot = this.rollover ? this.#budgetFor(index) + (this.extras.get(index) ?? 0) : Infinity
      const availableCents = pot
      for (const account of open) {
        if (index > 0 || !this.minimumsPaid.has(account.card.id)) pot -= pay(account, account.minimumCents)
        if (index === 0 && this.pastDueCents.has(account.card.id)) pot -= pay(account, this.pastDueCents.get(account.card.id))
      }

      if (this.rollover) {
        for (const account of [...open].sort(STRATEGIES[this.strategy].compare)) {
          if (pot <= 0) break
          pot -= pay(account, pot)
        }
      }

      let interestCents = 0
      for (const account of open) {
        if (account.cents > 0) {
          const interest = Math.round(account.cents * account.rate / 100 / 12)
          account.cents += interest
          interestCents += interest
        } else if (!this.payoffs.has(account.card.id)) {
          this.payoffs.set(account.card.id, index)
        }

        if (isPromoFinalMonth(account.card, date) && account.cents > 0) {
          this.promoLeftovers.set(account.card.id, account.cents)
        }
      }

      this.months.push({
        date,
        payments: open.map(a => ({ card: a.card, amount: (paid.get(a.card.id) ?? 0) / 100, rate: a.rate })),
        paidCents: sum([...paid.values()]),
        interestCents,
        availableCents,
        remainingCents: sum(accounts.map(a => a.cents))
      })

      // Debt-free! From here on, new charges get paid in full each month.
      if (accounts.every(a => a.cents === 0)) break

      if (this.charges) accounts.forEach(a => { a.cents += toCents(a.card.monthlyCharges) })
    }
  }
}

// If no minimum was entered, estimate the way most issuers do:
// 1% of the balance plus this month's interest, but never less than $25.
export function minimumCentsFor(card) {
  const balance = toCents(card.balance)
  const entered = toCents(card.minimumPayment)
  if (entered > 0) return Math.min(entered, balance)

  const interest = Math.round(balance * rateOn(card, new Date()) / 100 / 12)
  return Math.min(balance, Math.max(2500, Math.round(balance * 0.01) + interest))
}

export function rateOn(card, date) {
  const promoEnd = promoEndFor(card)
  return promoEnd && date < promoEnd ? Number(card.promoApr) || 0 : Number(card.apr) || 0
}

function promoEndFor(card) {
  if (!card.promoEndsOn) return null
  const date = new Date(`${card.promoEndsOn}T00:00:00`)
  return isNaN(date) ? null : date
}

function isPromoFinalMonth(card, date) {
  const end = promoEndFor(card)
  if (!end) return false
  const next = addMonths(date, 1)
  return date < end && next >= end
}

function extrasByMonth(extras, startOn) {
  const byMonth = new Map()
  for (const { on, amount } of extras) {
    const index = (on.getFullYear() - startOn.getFullYear()) * 12 + on.getMonth() - startOn.getMonth()
    if (index >= 0) byMonth.set(index, (byMonth.get(index) ?? 0) + toCents(amount))
  }
  return byMonth
}

function toCents(dollars) { return Math.round((Number(dollars) || 0) * 100) }
function sum(numbers) { return numbers.reduce((total, n) => total + n, 0) }
function firstOfMonth(date) { return new Date(date.getFullYear(), date.getMonth(), 1) }
function addMonths(date, months) { return new Date(date.getFullYear(), date.getMonth() + months, 1) }
