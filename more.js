// Backups, and how the plan works.

import { html } from "./helpers.js"

export function renderMore(ledger) {
  return html`
    <section>
      <h3>Your data</h3>
      <div class="card-panel">
        <p>Everything stays on this iPhone. Nothing is sent anywhere. Back up now and then so you don't lose it if you clear Safari's data or get a new phone.</p>
        <button class="secondary wide" data-action="export">Back up to Files</button>
        ${ledger.clothes.photoIds.size ? html`<button class="secondary wide" data-action="export-photos">Back up closet photos</button>` : ""}
        <label class="button secondary wide">Restore from backup<input type="file" accept="application/json,.json" data-action="import" hidden></label>
        ${ledger.clothes.photoIds.size ? html`<small class="note">Photos have a backup file of their own. On a new phone, restore your data first, then the photos.</small>` : ""}
      </div>
    </section>

    <section>
      <h3>Reports</h3>
      <div class="card-panel">
        <p>A two-page PDF of your whole budget: where each dollar goes, your cards in payoff order, debt over time, recent months, and what stands out.</p>
        <button class="secondary wide" data-action="export-budget">📄 Export budget report</button>
      </div>
    </section>

    <section>
      <h3>Reminders</h3>
      <div class="card-panel">
        <p>Add the next 12 months of paydays, bill due dates, and card payments to your iPhone Calendar, with alerts a few days before each one is due. Card reminders include the exact amount the plan says to pay.</p>
        <button class="secondary wide" data-action="calendar">Add to Calendar</button>
        <small class="note">Tip: create a calendar called "Payoff" first and choose it when importing. When your plan changes, delete that calendar and import a fresh copy.</small>
      </div>
    </section>

    <section>
      <h3>How the plan works</h3>
      <div class="card-panel prose">
        <p>Each month, every card gets its <strong>minimum payment</strong> so you never pay late fees. Everything else goes to <strong>one focus card</strong> until it's paid off. Then that card's whole payment rolls onto the next one.</p>
        <p><strong>Avalanche</strong> (the default) focuses on the highest APR first. It costs the least interest, unless a promo rate is about to end. The Plan tab shows the difference for your cards. <strong>Snowball</strong> focuses on the smallest balance first. It usually costs more, but the quick wins keep some people going. The best plan is the one you'll stick with.</p>
        <p><strong>Paychecks:</strong> your budget runs on the checks you get every month. When a month brings an extra one (paid every 2 weeks, that happens 2 or 3 times a year), the whole check goes to your cards, along with any windfalls you add.</p>
        <p><strong>Maintenance</strong> keeps a log of what your car, home, or anything else costs to keep running. Its monthly average (the last 12 months ÷ 12) can go into your spending budget, so repairs are saved for instead of charged.</p>
        <p><strong>New charges</strong> you're still putting on a card get added to its balance every month, so the plan shows what they really cost.</p>
        <p>Cards on a <strong>0% promo</strong> get only their minimum until the promo ends, because the money saves more on a card that's charging interest now. You'll see a warning if a promo will end before the card is paid off, and then it can pay to clear that card first.</p>
        <p>The math is an estimate. Interest is calculated monthly from your APR, and minimums are held at the amount you entered. Update your balances from each statement to keep it accurate.</p>
      </div>
    </section>

    <section>
      <button class="danger wide" data-action="reset">Erase everything</button>
    </section>
  `
}
