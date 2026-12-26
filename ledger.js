// The Ledger is everything you've told the app: the household's incomes,
// savings, bills, spending budget, windfalls, credit cards, and the maintenance log
// for the things you own (assets and their upkeep), the closet you're selling, and
// the races you're saving for. It also keeps your checking
// and savings balances and every payment you've checked off, so following the
// plan keeps the numbers current. It saves itself to this device and nowhere else.
//
// Records are plain objects so they serialize cleanly for backups.

import { PayoffPlan, minimumCentsFor } from "./payoff_plan.js"
import { PaySchedule, Payroll, parseDate, firstOfMonth, addMonths, dayInMonth, isoDate, startOfDay, daysBetween, monthsBetween } from "./pay_schedule.js"
import { PaycheckPlan, catchesUp } from "./paycheck_plan.js"
import { RaceFund } from "./race_fund.js"
import { upkeepSummary, byNewest, guessCategory, monthlySeries, totalsBy, expand, repeats } from "./upkeep.js"
import { paymentStatus, dueCovered, dueCoveredBy } from "./card_status.js"
import { BADGES, newBadges, onTimeStreak, monthKey, nextMonth } from "./wins.js"
import { SpendingPace } from "./spending_pace.js"
import { CheckIn } from "./check_in.js"
import { writeListing } from "./listing.js"
import { round, isSet, sum } from "./helpers.js"

const EMPTY = {
  incomes: [],
  savings: [],
  races: [],
  debtPayment: null,
  strategy: "avalanche",
  bills: [],
  spending: [],
  windfalls: [],
  cards: [],
  assets: [],
  upkeep: [],
  closet: [],
  accounts: { checking: null, savings: null },
  payments: [],
  startDebt: null,
  lastCheckIn: null,
  checkIns: 0,
  typedAt: {}, // when you last typed each balance: checking, savings, and every card by id
  stretches: [], // what left checking, or landed on a card, between two of those times
  badges: {},
  history: {},
  recapSeen: null,
  setbacks: {} // your own numbers for the odds engine; blank means its guess
}

const CARD_PAYMENTS = ["card", "extra", "pastdue", "sale"]

export class Ledger extends EventTarget {
  constructor(storage = globalThis.localStorage, key = "payoff.ledger") {
    super()
    this.storage = storage
    this.key = key
    this.data = upgrade(this.#read())
    // Catch up on anything earned before this version, without fanfare.
    if (this.data.cards.length) this.#commit({ quiet: true })
  }

  // Money in, money out

  get payroll() { return new Payroll(this.data.incomes.map(income => new PaySchedule(income))) }

  // Budgeted on the paychecks that come every month. Extra checks are windfalls.
  get income() { return this.payroll.monthlyIncome }
  get billsTotal() { return total(this.data.bills) }
  get spendingTotal() { return total(this.data.spending) }

  // Savings comes out first: pay yourself, then the bills, then the cards.
  get savingsTotal() { return total(this.data.savings) }
  // Your savings balance when you track it, minus what's spoken for by a race;
  // otherwise what your goals say.
  get savedSoFar() {
    if (this.tracks("savings")) return round(Math.max(0, Number(this.data.accounts.savings) - this.raceFunds.reduce((sum, { held }) => sum + held, 0)))
    return round(this.data.savings.reduce((sum, goal) => sum + (Number(goal.saved) || 0), 0))
  }
  get knowsSavedSoFar() { return this.tracks("savings") || this.data.savings.some(goal => isSet(goal.saved)) }

  get leftover() { return round(this.income - this.savingsTotal - this.billsTotal - this.spendingTotal) }

  // When we know your paydays and you haven't picked a fixed amount, the plan
  // follows your actual paychecks month by month.
  get followsPaychecks() {
    return this.payroll.isDated && (this.data.debtPayment === null || this.data.debtPayment === "")
  }

  // What goes to the cards each month. Defaults to everything left over,
  // unless you've chosen a specific amount.
  get debtPayment() {
    const chosen = this.data.debtPayment
    return chosen === null || chosen === "" ? Math.max(0, this.leftover) : Number(chosen)
  }

  get debtTotal() { return round(this.data.cards.reduce((sum, card) => sum + (Number(card.balance) || 0), 0)) }
  get chargesTotal() { return round(this.data.cards.reduce((sum, card) => sum + (Number(card.monthlyCharges) || 0), 0)) }
  get strategy() { return this.data.strategy }

  // extraMonthly answers "what if I found another $100 a month?"
  // extraNow answers "what if I put $300 more toward cards just this month?"
  // charges: false answers "what if I stopped using the cards?"
  // races: false answers "what if I weren't saving for any races?"
  // adjust adds to card balances: "what if this payment hadn't happened?"
  plan(strategy = this.strategy, { from = new Date(), ...whatIf } = {}) {
    return this.#remember(JSON.stringify(["plan", strategy, isoDate(from), whatIf]), () => this.#planFrom(from, strategy, whatIf))
  }

  #planFrom(from, strategy, { extraMonthly = 0, extraNow = 0, charges = true, races = true, adjust = {} }) {
    const extras = this.extraMoney(from).filter(item => !this.followsPaychecks || !item.paycheck)
    if (extraNow > 0) extras.push({ on: firstOfMonth(from), amount: extraNow })
    if (this.payroll.isDated) extras.push({ on: firstOfMonth(from), amount: this.#catchUpFromLastMonth(from) })

    return new PayoffPlan({
      ...this.#cardsAsOf(from, adjust),
      monthlyPayment: index => this.#cardBudgetIn(addMonths(from, index), { races }) + extraMonthly,
      strategy,
      extras,
      charges,
      paidNow: this.paidToCardsIn(from).total
    })
  }

  // Where every plan starts: what each card owes (a missed payment adds its
  // late fee) and what still has to be paid this month. The past-due money comes on
  // top of the month's minimum, so when that's the one you missed, it's in there once.
  #cardsAsOf(from, adjust = {}) {
    const late = this.lateCards(from)
    const fees = Object.fromEntries(late.map(({ card, status }) => [card.id, status.fees]))
    const added = card => (adjust[card.id] ?? 0) + (fees[card.id] ?? 0)
    const { minimumsLeft } = this.paidToCardsIn(from)
    const minimumIn = ({ card, status }) => this.#missesMinimumIn(from, card) ? minimumsLeft[card.id] ?? status.minimum : 0

    return {
      cards: this.data.cards.map(card => added(card) ? { ...card, balance: round((Number(card.balance) || 0) + added(card)) } : card),
      startOn: from,
      minimumsLeft,
      pastDue: Object.fromEntries(late.map(({ card, status }) => [card.id, round(Math.max(0, status.payNow - minimumIn({ card, status })))]))
    }
  }

  // Early in a month you can still be living on last month's check. A missed payment
  // comes out of that one, not out of this month's money.
  #catchUpFromLastMonth(from) {
    const [first] = this.payroll.paydaysIn(from)
    return first.on > startOfDay(from) ? sum(this.lateCards(from).map(({ status }) => status), "payNow") : 0
  }

  // Did you miss the minimum a month was going to pay? Paychecks can pay it in a
  // different month than it's due.
  #missesMinimumIn(month, card) {
    if (!this.payroll.isDated) return Boolean(card.dueDay) && this.#catchUps().some(catchUp => catchesUp(catchUp, card, dayInMonth(month, card.dueDay)))

    const minimums = this.#paychecksIn(month).checks.flatMap(({ items }) => items).filter(({ kind, record }) => kind === "card" && record.id === card.id)
    return minimums.length > 0 && minimums.every(({ missed }) => missed)
  }

  // What a month has for cards, after races take theirs. An amount you picked
  // yourself stays put.
  #cardBudgetIn(month, { races }) {
    if (this.followsPaychecks) return this.#cardMoneyIn(month) + (races ? 0 : this.#racesIn(month))
    if (isSet(this.data.debtPayment)) return this.debtPayment
    return Math.max(0, round(this.leftover - (races ? this.#racesIn(month) : 0)))
  }

  // What a month's paychecks can really send to cards: money one month holds for
  // the next one's bills counts in the month it's needed, not twice.
  #cardMoneyIn(month) {
    const { cardMoney, heldForNextMonth } = this.#paychecksIn(month)
    return round(cardMoney - heldForNextMonth + this.#paychecksIn(addMonths(month, -1)).heldForNextMonth)
  }

  // One screen asks for the same plan and paychecks many times over, so they're
  // remembered until your data changes, or the day does.
  #remembered = new Map()
  #rememberedOn = null
  #remember(key, work) {
    const today = isoDate(new Date())
    if (today !== this.#rememberedOn) this.#remembered.clear()
    this.#rememberedOn = today
    if (!this.#remembered.has(key)) this.#remembered.set(key, work())
    return this.#remembered.get(key)
  }
  #paychecksIn(month) { return this.#remember(monthKey(month), () => this.paychecks(month)) }

  minimumsOnlyPlan(from = new Date()) {
    return new PayoffPlan({ ...this.#cardsAsOf(from), monthlyPayment: 0, rollover: false })
  }

  // Windfalls you've entered, closet sales, and extra paychecks, for the next year.
  extraMoney(from = new Date(), months = 12) {
    const start = firstOfMonth(from)
    const finish = addMonths(start, months)

    const windfalls = this.data.windfalls
      .map(windfall => ({ name: windfall.name, amount: Number(windfall.amount) || 0, on: parseDate(`${windfall.month}-01`), record: windfall }))
    const oneTime = [...windfalls, ...this.#salesByMonth()].filter(item => item.on && item.on >= start && item.on < finish)

    const paychecks = this.payroll.extraPaychecks(start, months)
      .map(({ on, name, count, amount }) => ({ name: `${name}: ${count > 1 ? `${count} extra paychecks` : "extra paycheck"}`, amount, on, paycheck: true }))

    return [...oneTime, ...paychecks].sort((a, b) => a.on - b.on)
  }

  paychecks(month = new Date()) {
    const everyMonth = this.#remember("every month", () => ({
      payroll: this.payroll,
      bills: this.data.bills,
      cards: this.data.cards,
      spendingTotal: this.spendingTotal,
      savingsTotal: this.savingsTotal,
      setAsides: this.#setAsides,
      paidCardIds: this.data.payments.filter(p => CARD_PAYMENTS.includes(p.type)).map(p => p.refId),
      paid: new Map(this.data.payments.filter(p => ["bill", "card", "pastdue"].includes(p.type)).map(p => [p.key, p.amount])),
      catchUps: this.#catchUps()
    }))
    return new PaycheckPlan({ ...everyMonth, month })
  }

  // A month's checks, each with the cards its leftover goes to (extras). They
  // follow the plan's order, so a card that's almost gone gets just what it owes
  // and the next one gets the rest. Whatever the plan doesn't need is spare.
  checksIn(month = new Date(), now = new Date()) {
    return this.#remember(`checks:${monthKey(month)}:${isoDate(now)}`, () => this.#checksWithExtras(month, now))
  }

  #checksWithExtras(month, now) {
    const from = firstOfMonth(month) < firstOfMonth(now) ? firstOfMonth(month) : now
    const planned = this.plan(this.strategy, { from }).months[monthsBetween(from, month)]?.extras ?? []
    const queue = planned.map(extra => ({ ...extra }))

    return this.#paychecksIn(month).checks.map(check => {
      let spare = round(Math.max(0, check.send - total(this.#extrasPaid(check))))
      const extras = queue.flatMap(waiting => {
        const amount = round(Math.min(spare, waiting.amount))
        waiting.amount = round(waiting.amount - amount)
        spare = round(spare - amount)
        return amount > 0 ? [{ card: waiting.card, amount }] : []
      })
      return { ...check, spare, extras }
    })
  }

  #extrasPaid(check) { return this.data.payments.filter(p => p.type === "extra" && p.check === isoDate(check.payday)) }

  // Due dates

  statusFor(card, now = new Date()) { return paymentStatus(card, now) }

  lateCards(now = new Date()) {
    return this.data.cards.map(card => ({ card, status: paymentStatus(card, now) })).filter(({ status }) => status?.state === "late")
  }

  // Late cards to catch up on now, plus catch-ups you've already paid (so
  // they stay checked off on their paycheck).
  #catchUps(now = new Date()) {
    const late = this.lateCards(now).map(({ card, status }) => ({
      record: card,
      key: `pastdue:${card.id}:${isoDate(status.missed[0])}`,
      amount: status.payNow,
      on: startOfDay(now),
      due: status.missed[0],
      through: status.missed.at(-1)
    }))
    // Paying part of it leaves the rest still to pay.
    const paid = this.data.payments.filter(p => p.type === "pastdue").map(p => {
      const due = parseDate(p.key.split(":")[2])
      const rest = late.find(catchUp => catchUp.key === p.key)
      return {
        record: this.find("cards", p.refId) ?? { id: p.refId, name: p.name },
        key: p.key,
        amount: round(p.amount + (rest?.amount ?? 0)),
        on: parseDate(p.check),
        due,
        through: rest?.through ?? parseDate(p.changes?.lastPayment?.covers) ?? due
      }
    })
    return [...paid, ...late.filter(catchUp => !paid.some(p => p.key === catchUp.key))]
  }

  // Following the plan

  tracks(account) { return isSet(this.data.accounts[account]) }
  payment(key) { return this.data.payments.find(payment => payment.key === key) }

  // Everything on a paycheck (from checksIn) you can check off, in the order you'd pay it.
  // Keys name the occurrence ("bill:<id>:2027-01-01"), so a payment stays
  // checked off no matter how the plan shifts around it. A minimum you missed is
  // part of its past-due line, so it's only here if you paid some of it.
  checklist(check) {
    return this.#linesOn(check).filter(step => !step.missed || step.payment).map(step => step.missed ? { ...step, owed: 0 } : step)
  }

  #linesOn(check) {
    const payday = isoDate(check.payday)
    const steps = [
      ...check.items.map(item => ({
        key: item.key,
        type: item.kind,
        refId: item.record.id,
        name: { card: `${item.record.name} minimum`, pastdue: `${item.record.name} past due` }[item.kind] ?? item.record.name,
        amount: item.planned,
        missed: item.missed,
        item
      })),
      check.saving > 0 && { key: `savings:${payday}`, type: "savings", name: "Savings", amount: check.saving },
      ...check.setAsides.map(({ key, refId, name, amount }) => ({ key, type: "savings", refId, name, amount })),
      ...this.#extraSteps(check)
    ].filter(Boolean)

    return steps
      .map(step => ({ ...step, check: payday, payment: this.payment(step.key) }))
      .filter(step => step.amount > 0 || step.payment)
      .map(step => ({ ...step, owed: owedOn(step) }))
  }

  // Extra you've sent from this check, then extra still to send. Sending a card
  // less than planned leaves the rest on the same line.
  #extraSteps(check) {
    const payday = isoDate(check.payday)
    const paid = this.#extrasPaid(check)
    const waiting = check.extras.filter(({ card }) => !paid.some(payment => payment.refId === card.id))

    return [
      ...paid.map(({ key, refId, name, amount }) => ({ key, type: "extra", refId, name, amount: round(amount + (check.extras.find(({ card }) => card.id === refId)?.amount ?? 0)) })),
      ...waiting.map(({ card, amount }, i) => ({
        key: i === 0 && !this.payment(`extra:${payday}`) ? `extra:${payday}` : `extra:${payday}:${card.id}`,
        type: "extra", refId: card.id, name: `Extra to ${card.name}`, amount
      }))
    ]
  }

  receiptFor(check) {
    const payday = isoDate(check.payday)
    const key = `paycheck:${payday}`
    return { key, type: "paycheck", name: check.sources.map(source => source.name).join(" + ") || "Paycheck", amount: check.amount, check: payday, payment: this.payment(key) }
  }

  // Checks something off: a paycheck lands in checking, a bill or card payment
  // leaves it, savings moves across, and a card payment lowers that card's
  // balance. Each payment remembers exactly what it changed, so undo puts it back.
  // Money that never sat in checking (cash for a sold jacket), or that's already in the
  // balance you just typed, doesn't change it.
  markDone({ key, type, refId = null, name, amount, on = isoDate(new Date()), check = null, movesChecking = true }) {
    const existing = this.payment(key)
    if (existing) this.#reverse(existing)

    amount = round(Number(amount) || 0)
    const changes = { checking: 0, savings: 0, card: 0 }
    if (this.tracks("checking") && movesChecking) changes.checking = type === "paycheck" ? amount : -amount
    if (type === "savings" && this.tracks("savings")) changes.savings = amount

    const card = CARD_PAYMENTS.includes(type) && this.find("cards", refId)
    const minimum = card ? minimumCentsFor(card) / 100 : 0
    const status = type === "pastdue" && card && paymentStatus(card)
    const late = status?.state === "late" ? status : null
    // The late fee gets paid too, but it was never part of the balance.
    const fee = late ? Math.min(late.fees, Math.max(0, round(amount - late.pastDue))) : 0
    if (card) changes.card = -Math.min(round(amount - fee), Math.max(0, Number(card.balance) || 0))

    // Catching up covers the due dates you missed, not the one coming up.
    // Anything less than what's past due and you're still behind.
    const caughtUp = late && amount >= late.pastDue
    const paidFor = type === "card" && card?.dueDay ? key.split(":")[2] : null
    const covers = caughtUp ? { amount: late.minimum, on: isoDate(late.missed.at(-1)) } : late ? { amount, on: isoDate(late.missed[0]) } : { amount, on, paidFor }

    this.#apply(changes, refId, 1)
    if (card) changes.lastPayment = this.#recordLastPayment(card, { ...covers, minimum })
    this.data.payments = this.data.payments.filter(payment => payment.key !== key)
    const entry = { key, type, refId, name, amount, on, check, changes }
    if (type === "card") entry.short = round(Math.max(0, minimum - amount))
    this.data.payments.push(entry)
    this.#remembered.clear()
    if (card && changes.card < 0) entry.impact = this.impactOf(card, -changes.card)
    this.#commit()

    if (entry.impact) this.dispatchEvent(new CustomEvent("impact", { detail: entry }))
  }

  // How much sooner you're debt-free, and how much interest you skip, because
  // this money went to a card. Compares the plan to one where it hadn't.
  impactOf(card, reduction) {
    return difference(this.plan(this.strategy, { adjust: { [card.id]: reduction } }), this.plan())
  }

  // The same, for money you don't have yet: "what if everything in the closet sold?"
  impactOfExtra(amount) { return difference(this.plan(), this.plan(this.strategy, { extraNow: amount })) }

  undo(key) {
    const payment = this.payment(key)
    if (!payment) return
    this.#reverse(payment)
    this.data.payments = this.data.payments.filter(p => p !== payment)
    this.#commit()
  }

  #reverse(payment) {
    this.#apply(payment.changes ?? {}, payment.refId, -1)
    const card = payment.changes?.lastPayment && this.find("cards", payment.refId)
    if (card) this.#unrecordLastPayment(card, payment)
  }

  // A card's last payment says whether its due date is covered. Payments in
  // the same cycle add up, so a minimum plus an extra counts as one payment.
  // It remembers the minimum it was made for, since the next statement can raise it.
  #recordLastPayment(card, { amount, on, minimum, paidFor = null }) {
    const before = lastPaymentOf(card)
    const covers = card.dueDay ? parseDate(paidFor) ?? dueCoveredBy(card.dueDay, parseDate(on)) : null
    const covered = card.dueDay && before.on ? dueCovered(card) : null

    if (covers && +covers === +covered) {
      setLastPayment(card, { ...before, on: before.on > on ? before.on : on, amount: round((Number(before.amount) || 0) + amount), paidFor: isoDate(covers) })
    } else if (!(covered > covers)) { // paying an older bill doesn't undo a newer one
      setLastPayment(card, { on, amount, minimum, paidFor: covers && isoDate(covers) })
    }
    return { before, after: lastPaymentOf(card), covers: covers && isoDate(covers) }
  }

  #unrecordLastPayment(card, payment) {
    const { before, after, covers } = payment.changes.lastPayment
    if (card.lastPaymentOn === after.on && Number(card.lastPaymentAmount) === after.amount) {
      setLastPayment(card, before)
    } else if (card.dueDay && card.lastPaymentOn && +dueCovered(card) === +(parseDate(covers) ?? dueCoveredBy(card.dueDay, parseDate(payment.on)))) {
      card.lastPaymentAmount = round(Math.max(0, (Number(card.lastPaymentAmount) || 0) - payment.amount))
    }
  }

  #apply({ checking = 0, savings = 0, card = 0 }, cardId, sign) {
    const { accounts } = this.data
    if (checking) accounts.checking = round(Number(accounts.checking) + sign * checking)
    if (savings) accounts.savings = round(Number(accounts.savings) + sign * savings)
    const record = card && this.find("cards", cardId)
    if (record) record.balance = round(Math.max(0, (Number(record.balance) || 0) + sign * card))
  }

  // What's gone to cards from this month's paychecks. The plan counts it as
  // paid, so nothing is paid twice. A minimum you only paid part of still owes the rest.
  // One you missed and then caught up on owes nothing.
  paidToCardsIn(month = new Date()) {
    const prefix = isoDate(firstOfMonth(month)).slice(0, 7)
    const payments = this.data.payments.filter(p => CARD_PAYMENTS.includes(p.type) && (p.check ?? p.on)?.startsWith(prefix))
    const short = payments.filter(p => p.type === "card").reduce((left, p) => ({ ...left, [p.refId]: round((left[p.refId] ?? 0) + (p.short ?? 0)) }), {})
    const caughtUp = this.data.cards.filter(card => this.#missesMinimumIn(month, card) && this.statusFor(card)?.state !== "late")
    return {
      total: round(payments.reduce((sum, p) => sum + p.amount, 0)),
      minimumsLeft: { ...short, ...Object.fromEntries(caughtUp.map(({ id }) => [id, 0])) },
      byCard: payments.reduce((map, p) => map.set(p.refId, round((map.get(p.refId) ?? 0) + p.amount)), new Map())
    }
  }

  // The paycheck you're living on right now.
  currentCheck(now = new Date()) {
    const today = startOfDay(now)
    const checks = [...this.checksIn(addMonths(today, -1), today), ...this.checksIn(today, today)]
    return checks.filter(check => check.payday <= today).at(-1) ?? null
  }

  // Checking, minus what this paycheck still has to pay, anything it's holding
  // for a short check, and closet money on its way to a card. What's left is
  // yours to spend until payday.
  safeToSpend(now = new Date()) {
    if (!this.tracks("checking")) return null
    const checking = round(Number(this.data.accounts.checking))
    const check = this.currentCheck(now)
    const fromCloset = round(this.sold.filter(item => this.#inChecking(item)).reduce((sum, item) => sum + this.unsent(item), 0))
    if (!check) return { amount: round(checking - fromCloset), owed: 0, fromCloset, check: null }

    const owed = round(this.checklist(check).reduce((sum, step) => sum + step.owed, 0) + check.reserve)
    return { amount: round(checking - owed - fromCloset), owed, fromCloset, check, received: Boolean(this.receiptFor(check).payment) }
  }

  // Balances from your bank and statements, whichever ones you typed. done is what
  // had already been paid by then; left out, it's whatever the balances suggest.
  checkIn({ balances = {}, accounts = {}, done }) {
    const checkIn = new CheckIn(this, { balances, accounts })
    const steps = checkIn.steps.filter(({ key }) => (done ?? checkIn.likely).includes(key))
    checkIn.stretches(done).forEach(stretch => this.#learn(stretch))

    // What you typed has the last word, so it goes in after the steps.
    const typedChecking = isSet(checkIn.accounts.checking)
    for (const { due, ...step } of steps) this.markDone({ ...step, on: isoDate(due), movesChecking: !typedChecking })
    for (const [id, balance] of Object.entries(checkIn.balances)) this.find("cards", id).balance = balance
    Object.assign(this.data.accounts, checkIn.accounts)
    this.#noteTyped(...Object.keys(checkIn.balances), ...Object.keys(checkIn.accounts))

    // Typing only your bank balances doesn't put off the monthly look at your cards.
    if (Object.keys(checkIn.balances).length || !typedChecking || !this.data.cards.length) this.data.lastCheckIn = isoDate(new Date())
    this.data.checkIns = (Number(this.data.checkIns) || 0) + 1
    this.#commit()
  }

  // Everything due by now that isn't checked off: on the check you're living on, or
  // since you last typed your checking balance. It may have been paid without a word.
  // A paycheck from before then is already in the balance, so nothing's owed on it.
  unticked(now = new Date()) { return this.#dueBy(now).filter(step => !step.missed) }

  // What a check-in asks about. A payment that looks missed may have gone out on time,
  // so that comes up as the minimum it was, without a late fee.
  maybePaid(now = new Date()) {
    return this.#dueBy(now).filter((step, _, steps) => step.type === "pastdue"
      ? !steps.some(({ missed, refId }) => missed && refId === step.refId)
      : !step.missed || steps.some(({ type, refId }) => type === "pastdue" && refId === step.refId))
  }

  #dueBy(now) {
    const today = startOfDay(now)
    const since = this.typedOn("checking") ?? today
    return [-2, -1, 0].flatMap(offset => this.checksIn(addMonths(today, offset), today)).filter(check => check.payday <= today).flatMap(check => {
      const isCurrent = check.until > today
      const receipt = { ...this.receiptFor(check), due: check.payday, owed: check.payday >= since ? check.amount : 0 }
      const steps = this.#linesOn(check).map(({ item, ...step }) => ({ ...step, due: item?.due ?? check.payday }))
      return [
        ...(receipt.payment || !isCurrent && !receipt.owed ? [] : [receipt]),
        ...steps.filter(({ type, owed, due }) => owed > 0 && due <= today && (isCurrent || due > since && type !== "extra"))
      ]
    })
  }

  // How fast everyday money leaves checking, and how fast new charges land on a card.
  pace(now = new Date()) { return new SpendingPace(this.#stretchesOf("checking"), { budget: this.spendingTotal * 12 / 365, now }) }
  chargesPace(card, now = new Date()) { return new SpendingPace(this.#stretchesOf(card.id), { now }) }

  #stretchesOf(account) { return this.data.stretches.filter(stretch => stretch.account === account) }

  // Two balances typed on the same day are one: the second corrects the first.
  #learn(stretch) {
    const last = this.#stretchesOf(stretch.account).at(-1)
    if (last?.on === stretch.on) last.spent = round(last.spent + stretch.spent)
    else if (stretch.from < stretch.on) this.data.stretches.push(stretch)
  }

  typedOn(account) {
    const at = this.data.typedAt[account]
    return at ? startOfDay(new Date(at)) : null
  }

  // Always later than the time before, so an expense logged in between keeps its place.
  #noteTyped(...accounts) {
    for (const account of accounts) {
      this.data.typedAt[account] = Math.max(Date.now(), (this.data.typedAt[account] ?? 0) + 2)
    }
  }

  daysSinceCheckIn(now = new Date()) {
    const last = parseDate(this.data.lastCheckIn)
    return last ? daysBetween(last, now) : null
  }

  // How far you've come since you started using Payoff.
  get progress() {
    const start = Math.max(Number(this.data.startDebt) || 0, this.debtTotal)
    const paid = round(start - this.debtTotal)
    return { start, current: this.debtTotal, paid, percent: start > 0 ? paid / start * 100 : 0 }
  }

  // Races and competitions, soonest first

  get raceFunds() {
    return this.#remember("races", () => this.data.races.map(race => new RaceFund(race, {
      payments: this.data.payments.filter(({ key }) => key.startsWith(`race:${race.id}:`)),
      expenses: this.#raceExpenses(race),
      paydays: this.#paydaysUntil(parseDate(race.on))
    })).sort((a, b) => a.on - b.on))
  }

  raceFund(id) { return this.raceFunds.find(({ race }) => race.id === id) }

  // The cost comes from your expense log, never a copy of it, so changing or
  // deleting an expense changes the fund with it.
  #raceExpenses({ id }) { return this.data.upkeep.filter(entry => entry.raceId === id) }

  // What each paycheck sets aside: what you've ticked off, then what's still to come.
  get #setAsides() {
    return this.#remember("set-asides", () => [
      ...this.data.payments.filter(({ key }) => key.startsWith("race:")).map(({ check, ...payment }) => ({ ...payment, payday: check })),
      ...this.raceFunds.flatMap(fund => fund.shares)
    ])
  }

  #racesIn(month) { return total(this.#setAsides.filter(({ payday }) => payday.startsWith(monthKey(month)))) }

  // From the paycheck you're living on. Until we know your paydays, the first of
  // each month stands in for them.
  #paydaysUntil(last, now = new Date()) {
    const days = []
    for (let month = addMonths(now, -1); month <= last; month = addMonths(month, 1)) {
      days.push(...this.payroll.isDated ? this.payroll.paydaysIn(month).map(({ on }) => on) : [month])
    }
    const current = days.filter(day => day <= now).at(-1)
    return days.filter(day => day >= (current ?? now))
  }

  // What saving for races does to your plan: days later, and interest added.
  get raceImpact() { return difference(this.plan(), this.plan(this.strategy, { races: false })) }

  // The first paycheck a race leaves short, even with the ones before it helping
  // out. A shortage that was there without the race isn't the race's doing.
  get raceShortfall() {
    const last = this.raceFunds.at(-1)?.on
    const paydays = last && this.payroll.isDated ? this.#paydaysUntil(last).filter(day => day < last) : []
    let [left, races] = [0, 0]
    for (const payday of paydays) {
      const check = this.#paychecksIn(payday).checks.find(check => +check.payday === +payday)
      races = round(races + total(check.setAsides))
      left = round(Math.max(left + check.leftover - total(this.#extrasPaid(check)), -races))
      if (left < 0) return { payday, short: -left }
    }
    return null
  }

  // Paid with a card since your last check-in, while the money waits in savings.
  raceMoneyOnCards({ race, saved }) {
    const charged = this.#raceExpenses(race).filter(entry => entry.applied?.card > 0 && !this.#foldedIn(entry))
    return Math.min(saved, total(charged))
  }

  // A new race starts with the next paycheck if this one has nothing left over, or
  // it's already on a card.
  #raceStart() {
    const check = this.payroll.isDated && this.currentCheck()
    return check && check.spare + total(check.extras) <= 0 ? isoDate(check.until) : null
  }

  // Closet for cash: clothes to sell, and what they sold for.

  // An item inside a bundle sells with it, so only the bundle is listed.
  get inStock() { return this.data.closet.filter(item => !item.soldOn && !item.bundleId).sort((a, b) => a.name.localeCompare(b.name)) }
  get sold() { return this.data.closet.filter(item => item.soldOn).sort((a, b) => b.soldOn.localeCompare(a.soldOn)) }

  // A bundle is one item with one price. It either holds items from the list, or
  // just says how many pieces it is: "10 t-shirts".
  contents({ id }) { return this.data.closet.filter(item => id && item.bundleId === id).sort((a, b) => a.name.localeCompare(b.name)) }

  pieces(item) {
    const contents = this.contents(item)
    return contents.length ? contents.reduce((count, inside) => count + this.pieces(inside), 0) : Number(item.pieces) || 1
  }

  // What can go in a bundle: anything in stock that isn't one already.
  bundleChoices(id) { return [...this.contents({ id }), ...this.inStock.filter(item => !this.contents(item).length)] }

  saveBundle({ contents, ...attributes }) {
    const bundle = this.save("closet", attributes)
    for (const item of this.data.closet) {
      if (contents.includes(item.id)) item.bundleId = bundle.id
      else if (item.bundleId === bundle.id) delete item.bundleId
    }
    this.#commit()
  }

  get photoIds() { return new Set(this.data.closet.flatMap(item => item.photos ?? [])) }

  forgetPhoto(id) {
    const item = this.data.closet.find(item => item.photos?.includes(id))
    if (item) this.save("closet", { id: item.id, photos: item.photos.filter(photo => photo !== id) })
  }

  // A bundle's own photos, then those of what's inside.
  photosOf(item) { return [item, ...this.contents(item)].flatMap(({ photos }) => photos ?? []) }
  coverOf(item) { return this.photosOf(item)[0] }

  // The words for selling an item: yours if you changed them, or else the app's,
  // which keep up with the item. If it changed after you wrote yours, outdated says so.
  listing(item) {
    const written = writeListing(item, { contents: this.contents(item), pieces: this.pieces(item) })
    return {
      written,
      title: item.title || written.title,
      description: item.description || written.description,
      outdated: Object.keys(written).some(words => item[words] && item.written?.[words] !== written[words])
    }
  }

  // Words you didn't change aren't kept, so they never go stale.
  saveListing({ title, description, ...details }) {
    const { written } = this.listing({ ...this.find("closet", details.id), ...details })
    return this.save("closet", {
      ...details,
      title: title === written.title ? "" : title,
      description: description === written.description ? "" : description,
      written
    })
  }

  // The card a sale's money goes to next.
  get saleCard() {
    const plan = this.plan()
    return plan.focusIn(0) ?? plan.topPriority
  }

  // The money comes from the sale itself, never a copy of it, so it can't be
  // counted twice: changing, undoing, or deleting a sale changes the plan with it.
  salePayments({ id }) { return this.data.payments.filter(p => p.type === "sale" && p.key.startsWith(`sale:${id}:`)) }

  // What a sale still has waiting to go to a card.
  unsent(item) {
    if (!item.soldOn || item.kept || this.debtTotal <= 0) return 0
    return round(Math.max(0, (Number(item.soldFor) || 0) - total(this.salePayments(item))))
  }

  // Sends a sale to your focus card. If the card owes less than the sale made,
  // the rest keeps waiting, for the next card.
  sendSale(id) {
    const item = this.find("closet", id)
    const card = this.saleCard
    const amount = Math.min(this.unsent(item), Number(card?.balance) || 0)
    if (amount <= 0) return
    this.markDone({ key: `sale:${id}:${this.salePayments(item).length + 1}`, type: "sale", refId: card.id, name: item.name, amount, movesChecking: this.#inChecking(item) })
  }

  unsendSale(id) { this.salePayments({ id }).forEach(payment => this.undo(payment.key)) }

  // Not sold after all, so nothing went to a card either.
  restock(id) {
    this.unsendSale(id)
    this.save("closet", { id, soldFor: null, soldOn: null, kept: "" })
  }

  // Money still waiting counts this month. Money you've sent counts in the month
  // you sent it, next to the payment, so it never eats into that month's budget.
  #salesByMonth() {
    const amounts = new Map()
    const add = (on, amount) => amounts.set(+firstOfMonth(on), round((amounts.get(+firstOfMonth(on)) ?? 0) + amount))
    this.sold.forEach(item => add(new Date(), this.unsent(item)))
    this.data.payments.filter(p => p.type === "sale").forEach(p => add(parseDate(p.on), p.amount))
    return [...amounts].filter(([, amount]) => amount > 0).map(([on, amount]) => ({ name: "Closet sales", amount, on: new Date(on) }))
  }

  // A balance you typed in after a sale already has its money in it.
  #inChecking(item, typedOn = this.typedOn("checking")) { return Boolean(typedOn) && isoDate(typedOn) > item.soldOn }

  // Sales that a balance typed today would have in it, and the last one didn't.
  closetMoneySince(today) {
    return sum(this.sold.filter(item => this.#inChecking(item, today) && !this.#inChecking(item)).map(item => ({ amount: this.unsent(item) })), "amount")
  }

  // Maintenance

  upkeepFor(assetId) { return this.data.upkeep.filter(entry => entry.assetId === assetId).sort(byNewest) }
  upkeepSummary(assetId, now = new Date()) { return upkeepSummary(expand(this.upkeepFor(assetId), now), now) }

  categoryOf(entry) { return this.find("assets", entry.assetId)?.category ?? "other" }

  // Every expense, newest first, narrowed to a category or one thing.
  expenses({ category = null, assetId = null } = {}) {
    return this.data.upkeep
      .filter(entry => (!assetId || entry.assetId === assetId) && (!category || this.categoryOf(entry) === category))
      .sort(byNewest)
  }

  // Every payment, with memberships and subscriptions counted out to today.
  expensePayments(filter, now = new Date()) { return expand(this.expenses(filter), now) }

  expenseSummary(filter, now = new Date()) { return upkeepSummary(this.expensePayments(filter, now), now) }
  expensesByMonth(filter, now = new Date(), months = 12) { return monthlySeries(this.expensePayments(filter, now), entry => this.categoryOf(entry), now, months) }
  expensesByCategory(filter) { return totalsBy(this.expensePayments(filter), entry => this.categoryOf(entry)) }
  expensesByAccount(filter) { return totalsBy(this.expensePayments(filter), entry => entry.paidFrom || "") }

  // Where money can come from: "checking", "savings", "cash", or "card:<id>".
  get accountOptions() {
    return [
      ...this.data.cards.map(card => ({ value: `card:${card.id}`, label: `💳 ${card.name}` })),
      { value: "checking", label: "🏦 Checking" },
      { value: "savings", label: "🐷 Savings" },
      { value: "cash", label: "💵 Cash" }
    ]
  }

  accountName(value) {
    if (!value) return ""
    if (value.startsWith("card:")) return this.find("cards", value.slice(5))?.name ?? "A card you deleted"
    return { checking: "Checking", savings: "Savings", cash: "Cash" }[value] ?? value
  }

  // An expense since your last check-in comes out of the account that paid
  // for it: checking or savings go down, a card's balance goes up. Older ones
  // are already in the balances you typed, so they change nothing.
  #spend(entry) {
    delete entry.applied
    const amount = Number(entry.amount) || 0
    // Something that repeats is tracked as spending, not taken out of balances each time.
    if (!entry.paidFrom || amount <= 0 || repeats(entry) || !this.#sinceTyped(entry)) return

    const applied = { at: Math.max(Date.now(), (this.data.typedAt[accountOf(entry)] ?? 0) + 1), checking: 0, savings: 0, card: 0, cardId: null }
    if (entry.paidFrom === "checking" && this.tracks("checking")) applied.checking = -amount
    if (entry.paidFrom === "savings" && this.tracks("savings")) applied.savings = -amount
    if (entry.paidFrom.startsWith("card:") && this.find("cards", entry.paidFrom.slice(5))) {
      applied.card = amount
      applied.cardId = entry.paidFrom.slice(5)
    }
    this.#apply(applied, applied.cardId, 1)
    entry.applied = applied
  }

  // Undone only if a check-in hasn't already folded it into your balances.
  #unspend(entry) {
    const { applied } = entry
    if (applied && !this.#foldedIn(entry)) this.#apply(applied, applied.cardId, -1)
    delete entry.applied
  }

  #foldedIn(entry) { return this.data.typedAt[accountOf(entry)] >= entry.applied.at }

  #sinceTyped(entry) {
    const date = parseDate(entry.date)
    if (!date) return false
    const typedOn = this.typedOn(accountOf(entry))
    return typedOn ? date >= typedOn : daysBetween(date, new Date()) <= 31
  }

  // Budget for a thing's upkeep as a spending category, so repairs are saved
  // for instead of charged.
  setAsideFor(assetId, amount) {
    const name = `${this.find("assets", assetId).name} upkeep`
    const existing = this.data.spending.find(category => category.name === name)
    this.save("spending", { id: existing?.id, name, amount: Math.round(amount * 100) / 100 })
  }

  // Wins

  // Months in a row with every card paid on time.
  get streak() {
    const activity = [
      ...this.data.payments.filter(p => CARD_PAYMENTS.includes(p.type)).map(p => p.on),
      ...this.data.cards.map(card => card.lastPaymentOn)
    ]
    const misses = [
      ...this.data.payments.filter(p => p.type === "pastdue").map(p => p.key.split(":")[2]),
      ...this.#missedDates()
    ]
    return onTimeStreak({ activity, misses })
  }

  #missedDates() { return this.lateCards().flatMap(({ status }) => status.missed.map(isoDate)) }

  get badges() {
    return BADGES.map(badge => ({ ...badge, earnedOn: this.data.badges[badge.id] ?? null }))
  }

  // Your cards, each one a boss to beat. Defeated ones go on the trophy shelf.
  get bosses() { return this.data.cards.filter(card => !card.paidOffOn) }
  get defeated() { return this.data.cards.filter(card => card.paidOffOn).sort((a, b) => a.paidOffOn < b.paidOffOn ? -1 : 1) }

  // A month at a glance: what you paid, what moved, what you won.
  recap(month = monthKey(new Date())) {
    const inMonth = iso => Boolean(iso?.startsWith(month))
    const payments = this.data.payments.filter(p => CARD_PAYMENTS.includes(p.type) && inMonth(p.check ?? p.on))
    const start = this.data.history[month]?.debt
    const end = this.data.history[nextMonth(month)]?.debt ?? (month === monthKey(new Date()) ? this.debtTotal : undefined)

    return {
      month,
      paid: round(payments.reduce((sum, p) => sum + p.amount, 0)),
      payments: payments.length,
      debtDown: start === undefined || end === undefined ? null : round(start - end),
      days: Math.round(payments.reduce((sum, p) => sum + (p.impact?.days ?? 0), 0)),
      interest: round(payments.reduce((sum, p) => sum + (p.impact?.interest ?? 0), 0)),
      defeated: this.data.cards.filter(card => inMonth(card.paidOffOn)),
      badges: this.badges.filter(badge => inMonth(badge.earnedOn)),
      missed: this.data.payments.filter(p => p.type === "pastdue" && inMonth(p.key.split(":")[2])).length,
      stillLate: this.#missedDates().filter(inMonth).length,
      streak: this.streak.current
    }
  }

  // Last month's recap, until you've seen it.
  get recapReady() {
    const last = nextMonth(monthKey(new Date()), -1)
    if (this.data.recapSeen && this.data.recapSeen >= last) return null
    const recap = this.recap(last)
    return recap.payments > 0 || recap.badges.length || recap.defeated.length ? recap : null
  }

  #winsContext() {
    const ledger = this
    const { paid, percent } = this.progress
    return {
      get cardPayments() { return ledger.data.payments.filter(p => CARD_PAYMENTS.includes(p.type)).length },
      get checkIns() { return Number(ledger.data.checkIns) || 0 },
      get cleanSweep() { return ledger.#cleanSweep() },
      paid,
      percent,
      get saved() { return ledger.knowsSavedSoFar ? ledger.savedSoFar : 0 },
      get defeated() { return ledger.defeated.length },
      get bestStreak() { return ledger.streak.best },
      debt: this.debtTotal,
      hadDebt: Number(this.data.startDebt) > 0 && this.data.cards.length > 0
    }
  }

  // A paycheck with everything checked off, this month or last.
  #cleanSweep(now = new Date()) {
    if (!this.payroll.isDated || this.data.payments.length === 0) return false
    const checks = [...this.checksIn(addMonths(now, -1), now), ...this.checksIn(now, now)]
    return checks.some(check => {
      const steps = this.checklist(check)
      return this.receiptFor(check).payment && steps.length > 0 && steps.every(step => step.payment)
    })
  }

  #trackBosses() {
    const today = isoDate(new Date())
    const defeated = []
    for (const card of this.data.cards) {
      const balance = Number(card.balance) || 0
      card.startBalance = round(Math.max(Number(card.startBalance) || 0, balance))
      if (balance <= 0 && card.startBalance > 0 && !card.paidOffOn) {
        card.paidOffOn = today
        defeated.push(card)
      } else if (balance > 0 && card.paidOffOn) {
        delete card.paidOffOn
      }
    }
    return defeated
  }

  // Where each month's debt started, for the monthly recap.
  #noteMonth() { this.data.history[monthKey(new Date())] ??= { debt: this.debtTotal } }

  // A card you add brings debt you already had, and one you delete takes what it
  // still owes with it. Neither is progress, so the starting points move too.
  #shiftStart(amount) {
    const noted = this.data.history[monthKey(new Date())]
    this.data.startDebt = Math.max(0, round((Number(this.data.startDebt) || 0) + amount))
    if (noted) noted.debt = Math.max(0, round(noted.debt + amount))
  }

  // Records

  all(kind) { return this.data[kind] }
  find(kind, id) { return this.data[kind].find(record => record.id === id) }

  save(kind, attributes) {
    const existing = attributes.id && this.find(kind, attributes.id)
    if (!existing && kind === "races") attributes = { ...attributes, startsOn: this.#raceStart() }
    if (kind === "upkeep" && attributes.raceId && !attributes.assetId) attributes = { ...attributes, assetId: this.#racesThing().id }
    if (existing && kind === "upkeep") this.#unspend(existing)
    if (!existing && kind === "cards") this.#shiftStart(Number(attributes.balance) || 0)
    if (kind === "cards") attributes = { ...attributes, ...this.#aboutLastPayment(existing, { ...existing, ...attributes }) }
    if (existing && kind === "cards") this.#noteCard(existing, attributes)
    const record = existing ? Object.assign(existing, attributes) : { ...attributes, id: crypto.randomUUID() }
    if (!existing) this.data[kind].push(record)
    if (!existing && kind === "cards") this.#noteTyped(record.id)
    if (kind === "upkeep") this.#spend(record)
    if (kind === "cards") this.data.lastCheckIn = isoDate(new Date())
    this.#commit()
    return record
  }

  // A new balance typed on the card itself says as much as a check-in does.
  #noteCard({ id }, { balance }) {
    const checkIn = isSet(balance) && new CheckIn(this, { balances: { [id]: balance } })
    if (!checkIn || !(id in checkIn.balances)) return
    checkIn.stretches([]).forEach(stretch => this.#learn(stretch))
    this.#noteTyped(id)
  }

  // What races cost shows up with everything else you track.
  #racesThing() {
    const about = { name: "Races & competitions", category: "hobby" }
    return this.data.assets.find(({ name }) => name === about.name) ?? this.save("assets", about)
  }

  // When you type in a different last payment: the minimum it had to meet. If its
  // due date has already passed, that's the minimum from before this edit, not
  // the new statement's.
  #aboutLastPayment(existing, card) {
    if (!card.lastPaymentOn) return { lastPaymentMinimum: null, lastPaymentFor: null }
    if (existing?.lastPaymentOn === card.lastPaymentOn && Number(existing.lastPaymentAmount) === Number(card.lastPaymentAmount)) return {}

    const minimum = minimumCentsFor(card) / 100
    const passed = card.dueDay && dueCoveredBy(card.dueDay, parseDate(card.lastPaymentOn)) < startOfDay(new Date())
    return { lastPaymentMinimum: existing && passed ? Math.min(minimum, minimumCentsFor(existing) / 100) : minimum, lastPaymentFor: null }
  }

  destroy(kind, id) {
    if (kind === "cards") this.#shiftStart(-(Number(this.find(kind, id)?.balance) || 0))
    const gone = kind === "upkeep" ? [this.find(kind, id)] : kind === "assets" ? this.upkeepFor(id) : []
    gone.filter(Boolean).forEach(entry => this.#unspend(entry))
    if (kind === "closet") this.#unbundle(this.find(kind, id))
    this.data[kind] = this.data[kind].filter(record => record.id !== id)
    if (kind === "assets") this.data.upkeep = this.data.upkeep.filter(entry => entry.assetId !== id)
    this.#commit()
  }

  // Taking a bundle apart puts its items back on the list. Deleting one you've
  // sold deletes what was in it.
  #unbundle(bundle) {
    if (bundle.soldOn) this.data.closet = this.data.closet.filter(item => item.bundleId !== bundle.id)
    else this.contents(bundle).forEach(item => delete item.bundleId)
  }

  update(settings) {
    Object.assign(this.data, settings)
    this.#commit()
  }

  // Backups

  export() { return JSON.stringify({ app: "payoff", version: 1, ...this.data }, null, 2) }

  import(json) {
    const { app, version, ...data } = JSON.parse(json)
    if (app !== "payoff") throw new Error("That file isn't a Payoff backup.")
    this.data = upgrade(data)
    this.#commit({ quiet: true })
  }

  reset() {
    this.data = structuredClone(EMPTY)
    this.#commit({ quiet: true })
  }

  #read() {
    try { return JSON.parse(this.storage.getItem(this.key)) ?? {} }
    catch { return {} }
  }

  #commit({ quiet = false } = {}) {
    this.#remembered.clear()
    this.data.startDebt = Math.max(Number(this.data.startDebt) || 0, this.debtTotal)
    this.#noteMonth()
    const defeated = this.#trackBosses()

    const earned = newBadges(this.data.badges, this.#winsContext())
    const today = isoDate(new Date())
    for (const badge of earned) this.data.badges[badge.id] = today

    this.storage.setItem(this.key, JSON.stringify(this.data))
    this.dispatchEvent(new Event("change"))

    if (quiet) return
    for (const card of defeated) this.dispatchEvent(new CustomEvent("paidoff", { detail: card }))
    if (earned.length) this.dispatchEvent(new CustomEvent("badges", { detail: earned }))
  }
}

// Fills in anything missing, and carries older data forward. Early versions
// had a single paycheck ("pay"); it becomes the household's first income.
function upgrade({ pay, ...data }) {
  const upgraded = { ...structuredClone(EMPTY), ...data }
  upgraded.accounts = { ...EMPTY.accounts, ...data.accounts }
  upgraded.badges = { ...data.badges }
  upgraded.assets = upgraded.assets.map(asset => asset.category ? asset : { ...asset, category: guessCategory(asset.name) })
  upgraded.history = { ...data.history }
  upgraded.setbacks = { ...data.setbacks }
  upgraded.typedAt = { ...data.typedAt ?? typedAtOnce(data) }
  upgraded.cards = upgraded.cards.map(card => card.lastPaymentOn ? { ...card, lastPaymentMinimum: card.lastPaymentMinimum ?? minimumCentsFor(card) / 100 } : card)
  if (!data.incomes && pay && (Number(pay.paycheck) > 0 || pay.payday || pay.firstDay)) {
    upgraded.incomes = [{ ...pay, name: "My paycheck", id: crypto.randomUUID() }]
  }
  return upgraded
}

// Earlier versions kept one time for every balance.
function typedAtOnce({ checkInAt, lastCheckIn, accounts = {}, cards = [] }) {
  const at = Number(checkInAt) || parseDate(lastCheckIn)?.getTime()
  if (!at) return {}
  return Object.fromEntries([...Object.keys(accounts).filter(name => isSet(accounts[name])), ...cards.map(({ id }) => id)].map(account => [account, at]))
}

// "checking", "savings", "cash", or a card's id.
function accountOf({ paidFrom }) { return paidFrom.replace("card:", "") }

// What's left to pay on a line. A minimum still owes what it was short when you
// paid it; extra and past-due money owes whatever hasn't been sent.
function owedOn({ type, amount, payment }) {
  if (!payment) return amount
  if (type === "card") return payment.short ?? 0
  return ["extra", "pastdue"].includes(type) ? round(Math.max(0, amount - payment.amount)) : 0
}

function lastPaymentOf({ lastPaymentOn: on = null, lastPaymentAmount: amount = null, lastPaymentMinimum: minimum = null, lastPaymentFor: paidFor = null }) {
  return { on, amount, minimum, paidFor }
}
function setLastPayment(card, { on, amount, minimum = null, paidFor = null }) {
  Object.assign(card, { lastPaymentOn: on, lastPaymentAmount: amount, lastPaymentMinimum: minimum, lastPaymentFor: paidFor })
}

// What a change to the plan is worth: days sooner, and interest skipped.
function difference(before, after) {
  if (!before.paysOff || !after.paysOff) return null
  return {
    days: Math.round((before.exactMonths - after.exactMonths) * 30.44 * 10) / 10,
    interest: round(Math.max(0, before.totalInterest - after.totalInterest))
  }
}

function total(records) { return sum(records, "amount") }
