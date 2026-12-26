// Writes the words for selling something from your closet: a title and a
// description, from what you've entered and nothing else. Whatever you leave
// blank stays out, so a listing never promises something you didn't say.

import { isSet, money } from "./helpers.js"

export const CONDITIONS = { new: "New with tags", "like-new": "Like new", good: "Good", worn: "Some wear" }

// contents are the items inside a bundle; pieces is how many it comes to.
export function writeListing(item, { contents = [], pieces = 1 } = {}) {
  return { title: titleOf(item, pieces), description: descriptionOf(item, contents, pieces) }
}

// "Levi's denim jacket, size M", without repeating what the name already says.
function titleOf({ name, brand, size }, pieces = 1) {
  return [
    brand && !says(name, brand) ? `${brand} ${name}` : name,
    size && !says(name, "size") && !says(name, size) && (says(size, "size") ? size : `size ${size}`),
    pieces > 1 && !says(name, pieces) && `${pieces} pieces`
  ].filter(Boolean).join(", ")
}

function descriptionOf({ brand, size, condition, notes, asking }, contents, pieces) {
  const details = [["Brand", brand], ["Size", size], ["Condition", CONDITIONS[condition]]]
  const together = pieces > 1 ? `${pieces} pieces, sold together` : ""
  const price = isSet(asking) && `Asking ${money(asking, { whole: Number.isInteger(asking) })}`

  return [
    details.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join("\n"),
    contents.length ? [`${together}:`, ...contents.map(inside => `• ${lineFor(inside)}`)].join("\n") : sentence(together),
    sentence(notes),
    price && sentence(together ? `${price} for all of it` : price)
  ].filter(Boolean).join("\n\n")
}

// "Blue tee, size M, like new. Small mark on the hem."
function lineFor(item) {
  const what = [titleOf(item, item.pieces), CONDITIONS[item.condition]?.toLowerCase()].filter(Boolean).join(", ")
  return item.notes ? `${sentence(what)} ${sentence(item.notes)}` : what
}

// Whole words only, so "Men's shirt" doesn't already say size S.
function says(text, words) { return ` ${plain(text)} `.includes(` ${plain(words)} `) }
function plain(text) { return String(text).toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim() }

function sentence(text) {
  if (!text) return ""
  return text[0].toUpperCase() + text.slice(1) + (/[.!?…]$/.test(text) ? "" : ".")
}
