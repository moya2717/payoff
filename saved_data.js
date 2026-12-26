// What gets saved: everything you've told the app, as plain records, so a backup is
// just this written out. Saves from earlier versions are carried forward here.

import { minimumFor } from "./payoff_plan.js"
import { parseDate } from "./pay_schedule.js"
import { guessCategory } from "./upkeep.js"
import { isSet } from "./helpers.js"

export const EMPTY = {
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

// Fills in anything missing, and carries older data forward. Early versions
// had a single paycheck ("pay"); it becomes the household's first income.
export function upgrade({ pay, ...data }) {
  const upgraded = { ...structuredClone(EMPTY), ...data }
  upgraded.accounts = { ...EMPTY.accounts, ...data.accounts }
  upgraded.badges = { ...data.badges }
  upgraded.assets = upgraded.assets.map(asset => asset.category ? asset : { ...asset, category: guessCategory(asset.name) })
  upgraded.history = { ...data.history }
  upgraded.setbacks = { ...data.setbacks }
  upgraded.typedAt = { ...data.typedAt ?? typedAtOnce(data) }
  upgraded.cards = upgraded.cards.map(card => card.lastPaymentOn ? { ...card, lastPaymentMinimum: card.lastPaymentMinimum ?? minimumFor(card) } : card)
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
