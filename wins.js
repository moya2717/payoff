// Small wins that make paying off debt feel like progress, because it is.
// Everything here is earned by things you already do (paying, checking off,
// checking in), so there's nothing extra to keep up with. Streaks count months,
// not days: missing a Tuesday never breaks anything.

export const BADGES = [
  { id: "first-swing", emoji: "🥊", name: "First swing", goal: "Check off your first card payment.", earned: c => c.cardPayments > 0 },
  { id: "checked-in", emoji: "📋", name: "Checked in", goal: "Do your first monthly check-in.", earned: c => c.checkIns > 0 },
  { id: "clean-sweep", emoji: "🧹", name: "Clean sweep", goal: "Check off everything on a paycheck.", earned: c => c.cleanSweep },
  { id: "paid-500", emoji: "💪", name: "$500 knocked out", goal: "Pay down $500 of debt.", earned: c => c.paid >= 500 },
  { id: "percent-10", emoji: "🌱", name: "10% gone", goal: "Pay off 10% of your debt.", earned: c => c.percent >= 10 },
  { id: "paid-1000", emoji: "💵", name: "$1,000 knocked out", goal: "Pay down $1,000 of debt.", earned: c => c.paid >= 1000 },
  { id: "safety-net", emoji: "🛟", name: "Safety net", goal: "Have $1,000 in savings.", earned: c => c.saved >= 1000 },
  { id: "first-boss", emoji: "⚔️", name: "First boss defeated", goal: "Pay off a card.", earned: c => c.defeated > 0 },
  { id: "streak-3", emoji: "🔥", name: "3 months on time", goal: "Pay every card on time, 3 months running.", earned: c => c.bestStreak >= 3 },
  { id: "percent-25", emoji: "🥉", name: "A quarter gone", goal: "Pay off 25% of your debt.", earned: c => c.percent >= 25 },
  { id: "paid-5000", emoji: "🚀", name: "$5,000 knocked out", goal: "Pay down $5,000 of debt.", earned: c => c.paid >= 5000 },
  { id: "streak-6", emoji: "☄️", name: "6 months on time", goal: "Pay every card on time, 6 months running.", earned: c => c.bestStreak >= 6 },
  { id: "percent-50", emoji: "🥈", name: "Halfway there", goal: "Pay off half your debt.", earned: c => c.percent >= 50 },
  { id: "percent-75", emoji: "🥇", name: "Three-quarters gone", goal: "Pay off 75% of your debt.", earned: c => c.percent >= 75 },
  { id: "streak-12", emoji: "🏅", name: "A year on time", goal: "Pay every card on time for 12 months.", earned: c => c.bestStreak >= 12 },
  { id: "debt-free", emoji: "👑", name: "Debt-free!", goal: "Pay off every card.", earned: c => c.hadDebt && c.debt === 0 }
]

// The badges you've just earned, given where things stand.
export function newBadges(earned, context) {
  return BADGES.filter(badge => !earned[badge.id] && badge.earned(context))
}

// Months in a row with card payments and nothing missed. The current month
// doesn't break a streak just because you haven't paid yet.
// activity and misses are ISO dates ("2026-12-04").
export function onTimeStreak({ activity = [], misses = [], now = new Date() }) {
  const monthOf = iso => iso.slice(0, 7)
  const active = new Set(activity.filter(Boolean).map(monthOf))
  const missed = new Set(misses.filter(Boolean).map(monthOf))
  const thisMonth = monthKey(now)
  const first = [...active, ...missed].sort()[0]
  if (!first) return { current: 0, best: 0 }

  let run = 0
  let best = 0
  for (let month = first; month <= thisMonth; month = nextMonth(month)) {
    if (missed.has(month)) run = 0
    else if (active.has(month)) run++
    else if (month !== thisMonth) run = 0
    best = Math.max(best, run)
  }
  return { current: run, best }
}

export function monthKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}` }

export function nextMonth(key, step = 1) {
  const [year, month] = key.split("-").map(Number)
  return monthKey(new Date(year, month - 1 + step, 1))
}
