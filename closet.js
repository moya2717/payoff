// Closet for cash: clothes you're selling to pay down your cards. List it, mark
// it sold, and tick it off once the money has gone to a card.

import { html, money, shortDate, isSet, sum, whole, plural } from "./helpers.js"
import { parseDate } from "./pay_schedule.js"
import { FORMS, sheet, renderFields } from "./forms.js"

export function renderCloset(ledger) {
  const { inStock, sold } = ledger.clothes
  if (inStock.length + sold.length === 0) return html`${back()}${emptyState()}`

  return html`
    ${back()}

    <section class="summary">
      <p class="eyebrow">Sold so far</p>
      <h2>${money(sum(sold, "soldFor"))}</h2>
      <dl class="stats muted-stats">
        <div><dt>Pieces sold</dt><dd>${pieces(ledger, sold)}</dd></div>
        <div><dt>In stock</dt><dd>${pieces(ledger, inStock)}</dd></div>
        <div><dt>Asking</dt><dd>${whole(sum(inStock, "asking"))}</dd></div>
      </dl>
    </section>

    <section>
      <button class="primary wide first" data-action="new" data-kind="closet">Add items</button>
      ${ledger.clothes.bundleChoices().length > 1 ? html`<button class="secondary wide" data-action="bundle">🧺 Bundle items together</button>` : ""}
      <button class="secondary wide" data-action="export-closet">🖨️ Print or share the list</button>
    </section>

    ${toSend(ledger, sold)}

    <section>
      <h3>In stock <span class="total">${pieces(ledger, inStock)}</span></h3>
      <ul class="list">
        ${inStock.length ? inStock.map(item => stockRow(ledger, item)) : html`<li class="row muted">Everything's sold. Nice work.</li>`}
      </ul>
      ${ifItAllSells(ledger, inStock)}
    </section>

    ${sold.length ? html`
      <section>
        <h3>Sold <span class="total">${pieces(ledger, sold)}</span></h3>
        <ul class="list">${sold.map(item => soldRow(ledger, item))}</ul>
      </section>` : ""}
  `
}

// The way in, from another screen.
export function closetRow(ledger) {
  const { inStock, sold } = ledger.clothes
  const empty = inStock.length + sold.length === 0

  return html`
    <section>
      <ul class="list">
        <li class="row" data-action="tab" data-tab="closet">
          <div>
            <strong>👕 Closet for cash</strong>
            <small>${empty ? "Sell clothes, pay down cards" : `${pieces(ledger, inStock)} in stock · ${pieces(ledger, sold)} sold`}</small>
          </div>
          <div class="right">${empty ? html`<small>Start ›</small>` : html`<strong class="amount">${money(sum(sold, "soldFor"))}</strong><small>sold ›</small>`}</div>
        </li>
      </ul>
    </section>
  `
}

// "$40.00 paid to Visa", or "" when none of a sale's money has gone to a card.
export function paidTo(ledger, item) {
  return ledger.clothes.paymentsFor(item).map(({ amount, refId }) => `${money(amount)} paid to ${ledger.accountName(`card:${refId}`)}`).join(", ")
}

function back() {
  return html`<section class="subnav"><button class="link" data-action="tab" data-tab="stuff">‹ Stuff</button></section>`
}

function toSend(ledger, sold) {
  const amount = sum(sold, item => ledger.clothes.unsent(item))
  if (amount <= 0) return ""
  const card = ledger.plan().focus

  return html`
    <section>
      <p class="callout"><strong>${money(amount)} ready for ${card.name}.</strong> Pay it on the card's own app or site, then tap ○ next to each sale below.${worth(" That's", ledger.impactOf(card, amount))}</p>
    </section>
  `
}

function ifItAllSells(ledger, inStock) {
  const asking = sum(inStock, "asking")
  if (asking <= 0 || ledger.debtTotal <= 0) return ""
  const impact = worth("Sell it all at these prices and you're", ledger.impactOfExtra(asking))
  return impact && html`<p class="note">${impact}</p>`
}

// "…about 12 days closer to debt-free, with $38 less interest."
function worth(lead, impact) {
  const days = Math.round(impact?.days ?? 0)
  if (days < 1) return ""
  return `${lead} about ${plural(days, "day")} closer to debt-free${impact.interest >= 1 ? `, with ${whole(impact.interest)} less interest` : ""}.`
}

function pieces(ledger, items) { return sum(items, item => ledger.clothes.pieces(item)) }

// "10 pieces", or what's in it when the bundle holds items from the list.
function insideOf(ledger, item) {
  const contents = ledger.clothes.contents(item)
  const count = ledger.clothes.pieces(item)
  if (contents.length) return `${count} pieces: ${contents.map(inside => inside.name).join(", ")}`
  return count > 1 ? `${count} pieces` : ""
}

function photo(ledger, item) {
  const cover = ledger.clothes.coverOf(item)
  return cover ? html`<img class="cover" data-photo="${cover}" alt="">` : ""
}

function stockRow(ledger, item) {
  const inside = insideOf(ledger, item)

  return html`
    <li class="row" ${ledger.clothes.contents(item).length ? html`data-action="bundle"` : html`data-action="edit" data-kind="closet"`} data-id="${item.id}">
      ${photo(ledger, item)}
      <div class="grow">
        <strong>${item.name}</strong>
        <small>${isSet(item.asking) ? `Asking ${money(item.asking)}` : "No price yet"}</small>
        ${inside ? html`<small>${inside}</small>` : ""}
      </div>
      <div class="selling">
        <button data-action="sell" data-id="${item.id}" aria-label="Mark sold: ${item.name}">Mark sold</button>
        <button class="quiet" data-action="listing" data-id="${item.id}" aria-label="Write a listing: ${item.name}">Listing</button>
      </div>
    </li>
  `
}

function soldRow(ledger, item) {
  const waiting = ledger.clothes.unsent(item)
  const payments = ledger.clothes.paymentsFor(item)
  const days = Math.round(sum(payments, payment => payment.impact?.days))
  const details = [
    `Sold ${shortDate(parseDate(item.soldOn))}`,
    ledger.clothes.pieces(item) > 1 ? `${ledger.clothes.pieces(item)} pieces` : "",
    paidTo(ledger, item),
    waiting > 0 && payments.length ? `${money(waiting)} still to send` : "",
    days >= 1 ? `${plural(days, "day")} closer` : "",
    item.kept && !payments.length ? "kept the money" : ""
  ].filter(Boolean).join(" · ")

  return html`
    <li class="row ${waiting > 0 ? "" : "done"}" data-action="sell" data-id="${item.id}">
      ${waiting > 0 || payments.length
        ? html`<button class="tick" data-action="toggle-sent" data-id="${item.id}" aria-pressed="${waiting <= 0}" aria-label="${waiting > 0 ? "Mark sent to a card" : "Undo sent to a card"}: ${item.name}"></button>`
        : html`<span class="tick-space"></span>`}
      ${photo(ledger, item)}
      <div class="grow"><strong>${item.name}</strong><small>${details}</small></div>
      <span class="amount">${money(item.soldFor)}</span>
    </li>
  `
}

function emptyState() {
  return html`
    <section class="empty">
      <div class="emoji">👕</div>
      <h2>Turn your closet into payments</h2>
      <p>List the clothes you're selling. When one sells, its money goes to your focus card, and you see how many days closer it gets you.</p>
      <button class="primary wide" data-action="new" data-kind="closet">Add items</button>
    </section>
  `
}

// Marking something sold, or changing a sale.
export function renderSaleForm(ledger, item, today) {
  const sent = paidTo(ledger, item)
  const record = item.soldOn ? item : { ...item, soldFor: item.asking, soldOn: today }

  return sheet("sale", { title: item.name, id: item.id, submit: item.soldOn ? "Save" : "Sold" }, html`
    <div class="fields">${renderFields(FORMS.sale.fields, record)}</div>
    ${sent ? html`<p class="note">${sent}. If that changed, untick this sale and tick it again.</p>` : ""}
    ${item.soldOn ? html`
      <button type="button" class="secondary wide" data-action="restock" data-id="${item.id}">Not sold, put it back in stock</button>
      <button type="button" class="danger wide" data-action="destroy" data-kind="closet" data-id="${item.id}">Delete item</button>` : ""}
  `)
}

// The details up top, and the words they make underneath, ready to change, copy, or share.
export function renderListingForm(ledger, item) {
  const { written, title, description, outdated } = ledger.clothes.listing(item)
  const photos = ledger.clothes.photosOf(item)
  const details = renderFields(FORMS.listing.fields, item).slice(0, -2) // the words get boxes of their own

  return sheet("listing", { title: item.name, id: item.id }, html`
    <div class="fields">
      ${photos.length ? html`<div class="photos">${photos.map(id => html`<div class="photo"><img data-photo="${id}" data-size="full" alt=""></div>`)}</div>` : ""}
      ${details}

      <div class="field words">
        <span>Title <button type="button" class="link" data-action="copy" data-words="title">Copy</button></span>
        <input name="title" type="text" value="${title}" data-written="${written.title}" aria-label="Title" enterkeyhint="next" autocomplete="off">
      </div>
      <div class="field words">
        <span>Description <button type="button" class="link" data-action="copy" data-words="description">Copy</button></span>
        <textarea name="description" rows="8" data-written="${written.description}" aria-label="Description" placeholder="Add a detail above, or type your own.">${description}</textarea>
        <small>Change anything you like. Clear a box to have it written again.</small>
      </div>
      ${outdated ? html`<p class="caution">This item changed after you wrote your own words. Check that they still fit.</p>` : ""}
    </div>

    <button type="button" class="primary wide" data-action="share-listing">${photos.length ? "Share photos and words" : "Share"}</button>
    ${photos.length
      ? html`<button type="button" class="secondary wide" data-action="share-photos" data-id="${item.id}">Save or share just the photos</button>`
      : html`<p class="note">No photo yet. Tap the item in the closet to add one.</p>`}
  `)
}
