# Payoff

A private iPhone app for paying off credit card debt the smart way. Enter your
take-home pay, bills, spending budget, and credit cards (balance, APR, minimum,
promo rate). Payoff tells you exactly how much to send to each card this month,
and when you'll be debt-free.

Your data never leaves your phone.

## What it does

- **Pay this month**: the exact amount for each card, in due-date order, and why.
- **Paychecks**: for every payday, which bills and card minimums that check
  covers (everything due before your next payday), its share of everyday
  spending, and exactly how much to send to your focus card. If a check coming
  up will be short, the one before it holds back just enough to cover it.
- **Follows your real cash flow**: once your paydays are set, the payoff plan
  uses what each month's paychecks actually leave over, so extra-paycheck months
  automatically pay down more.
- **Windfalls**: tax refunds, bonuses, and extra paychecks go straight to the
  focus card the month they arrive.
- **What if I paid more?**: a slider showing how much sooner you'd be debt-free,
  and how much interest you'd save, with an extra $25 to $1,000 a month.
- **New charges**: enter what you still put on each card, and see what it costs you.
- **Savings first**: savings goals come out before bills and cards. "What if I
  only saved…" shows what moving the difference to your focus card would save,
  for one month or every month, and warns you if your emergency fund is thin.
- **Multiple incomes**: add a paycheck for each earner or job, each with its own
  schedule. Paydays merge into one household timeline.
- **Maintenance log**: track what your car, home, or anything else costs to keep
  running. See totals by year, and add the monthly average to your spending
  budget so repairs are saved for instead of charged.
- **Nicknames**: name every income, bill, card, and expense however you like.
- **Calendar reminders**: export 12 months of paydays, bill due dates, and card
  payments (with the plan's exact amounts) to the iPhone Calendar, with alerts.
- **Avalanche or Snowball**: highest APR first (cheapest) or smallest balance
  first (quickest wins), with the dollar difference between them.
- **0% promo awareness**: promo cards get only their minimum until the promo ends,
  and you're warned if a balance will still be left when the rate jumps.
- **Debt-free date, total interest, and payoff order** for every card.
- **Compared to minimums only**: how much the plan saves you.
- **Guardrails**: warns if you're spending more than you earn, or if your
  minimums cost more than you've set aside.
- **Backups** to the Files app, and restore from them.

## Put it on your iPhone

The app is a folder of static files. Host it anywhere that serves HTTPS, then
add it to your Home Screen. GitHub Pages is free:

1. Create a new repository on GitHub (it can be private if you have GitHub Pro;
   otherwise public. The code is public, **your data is not**, because it lives
   only on your phone).
2. Push this folder to it:
   ```sh
   git remote add origin https://github.com/YOUR-NAME/payoff.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Deploy from a branch →
   `main` / `(root)` → Save**. After a minute your app is at
   `https://YOUR-NAME.github.io/payoff/`.
4. On your iPhone, open that link in **Safari**, tap **Share → Add to Home Screen**.

Open it from the Home Screen icon from then on. It runs full-screen and works
offline. Data saved from the Home Screen app is separate from Safari's copy, so
always use the icon.

**Back up now and then** (More → Back up to Files). Deleting the Home Screen icon
deletes its data.

## Run it on your computer

```sh
npm start        # serves at http://localhost:8000 (just python3 -m http.server)
npm test         # runs the tests with Node's built-in test runner
```

No `npm install`. There are no dependencies.

## How it's built

Following David Heinemeier Hansson's approach (Rails doctrine, #NoBuild, "the
one-person framework"):

- **No build step.** Plain HTML, CSS, and JavaScript modules that the browser
  loads directly. What you write is what runs. No bundler, transpiler, or
  framework to upgrade.
- **Zero dependencies.** Nothing in `node_modules` can break, rot, or get
  compromised. The tests use Node's built-in runner.
- **Rich domain models.** The business logic lives in two models that know nothing
  about the DOM:
  - `payoff_plan.js`: the payoff simulation (pure math, whole cents).
  - `ledger.js`: your data, the budget math, and saving/backups.
  - `pay_schedule.js`: every payday, and which months get extra checks.
  - `paycheck_plan.js`: what each paycheck covers and where the rest goes.
  - `calendar.js`: the .ics calendar export.
  - `upkeep.js`: maintenance totals for the things you own.
- **Views are just functions** that turn the ledger into HTML (`plan.js`, `paychecks.js`, `cards.js`, `budget.js`, `maintenance.js`, `more.js`). On
  any change the current screen re-renders, so there's no state to get out of sync.
- **Convention over configuration.** One `data-action` attribute wires up every
  button; forms are generated from a field list in `forms.js`, so adding a card
  field is one line.
- **Optimize for programmer happiness and clarity.** Code reads like prose,
  comments explain *why*, and the HTML helper escapes everything by default.
- **Test what matters.** The money math and data handling are covered
  (the `*.test.js` files), including a check against textbook amortization.

Everything lives in one flat folder. That keeps updates simple: upload every
file to GitHub at once and nothing can land in the wrong place.

```
index.html, app.css     the page shell, tab bar, and iOS-style look
app.js                  wires the Ledger to the page
ledger.js, payoff_plan.js, pay_schedule.js,
paycheck_plan.js, calendar.js, upkeep.js
                        the business logic (models, all tested)
plan.js, paychecks.js, cards.js, budget.js,
maintenance.js, more.js one render function per screen (views)
forms.js                add/edit forms, built from field lists
helpers.js              formatting, typed dates, and safe HTML
*.test.js               tests: npm test
service-worker.js       offline support
manifest.webmanifest    Home Screen app settings
```

## About the math

Each month every card gets its minimum, then all remaining money goes to the
focus card. When a card is paid off, its payment rolls to the next one. Interest
is APR ÷ 12 on the balance left after payment. Real cards compound daily, so
treat the numbers as close estimates, and update balances from each statement.
Minimums are held at the amount you enter (or estimated as 1% + interest, at least
$25), which is conservative: real minimums shrink as balances fall.

This is a planning tool, not financial advice.
