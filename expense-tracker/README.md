
Intern Id : CITS7192


# Ledger — Full-Stack Expense Tracker Dashboard

Track spending by category, set a monthly budget, and see it all on a live dashboard
with charts — backed by a real server and database.

## Stack
- **Backend:** Node.js + Express
- **Database:** SQLite (via `better-sqlite3`), file-based, zero setup
- **Frontend:** Vanilla HTML/CSS/JS single-page app + Chart.js (no build step, no framework)

## Features
- Add, edit, and delete expenses with category, amount, date, and a note
- Custom categories (name, emoji icon, color)
- Month switcher — browse spending history month by month
- Monthly budget with a live remaining/over-budget indicator
- Dashboard stat cards: total spent, budget remaining, top category, daily average,
  and month-over-month change
- Category breakdown donut chart + daily spending bar chart
- Searchable, filterable transaction ledger

## Getting started
```bash
npm install
npm start
```
Then open ## **http://localhost:3000**.

The database is created and seeded automatically on first run: 9 starter categories,
a $2000 starter budget, and ~55 sample transactions spread across the last two months
so the dashboard isn't empty. Re-running `npm start` won't duplicate that data.

To start over with a clean, empty ledger, stop the server and delete `data/expenses.db*`.

## Project structure
```
expense-tracker/
├── package.json
├── data/                  # SQLite file lives here
├── server/
│   ├── index.js           # Express app + REST API
│   ├── db.js               # SQLite connection + schema
│   └── seed.js              # Default categories, budget, and sample data
└── public/
    ├── index.html
    ├── styles.css          # Design system (ledger/receipt theme)
    └── app.js               # SPA: dashboard, charts, ledger table, modals
```

## API reference

| Method | Route | Description |
|---|---|---|
| GET | `/api/categories` | List categories with expense counts |
| POST | `/api/categories` | `{ name, color, icon }` → create a category |
| DELETE | `/api/categories/:id` | Delete an unused category |
| GET | `/api/expenses?month=&category=&q=` | List expenses, optionally filtered |
| POST | `/api/expenses` | `{ amount, category_id, date, note }` → add an expense |
| PUT | `/api/expenses/:id` | Update an expense |
| DELETE | `/api/expenses/:id` | Delete an expense |
| GET | `/api/summary?month=YYYY-MM` | Totals, category breakdown, daily trend, budget status |
| GET | `/api/settings` | Current monthly budget |
| PUT | `/api/settings` | `{ monthly_budget }` → update the budget |

All aggregation (totals, category breakdown, daily trend, month-over-month change) is
computed server-side with SQL — the frontend just renders what the API returns.

## Extending it
- **Per-category budgets:** currently there's a single overall monthly budget stored
  in the `settings` table; add a `budget` column to `categories` for per-category limits.
- **Multi-user / accounts:** add a `users` table and a `user_id` column on `expenses`
  and `categories`, plus basic auth or sessions.
- **Recurring expenses:** add a `recurring` flag and a small scheduler that inserts
  new rows on a cadence.
- **Export:** add a `/api/expenses/export` route that streams a CSV of the current
  filtered view.
- **Deploy:** any Node host works (Render, Railway, Fly.io, a VPS). SQLite is a single
  file — for multi-instance deployments, switch to Postgres and swap out `db.js`.

## Design notes
The visual language is a ledger book: dark ink-navy chrome around warm paper-toned
"receipt" cards with a torn top edge, monospaced tabular figures for every amount and
date (so numbers line up like a real ledger), and brass/emerald/rust accents for
neutral, under-budget, and over-budget states.
