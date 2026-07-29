const path = require("path");
const express = require("express");
const db = require("./db");
const seed = require("./seed");

seed(); // safe on every boot — skips categories/sample data that already exist

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

// ---------- helpers ----------
function currentMonth() {
  return new Date().toISOString().slice(0, 7); // 'YYYY-MM'
}
function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const endDate = new Date(y, m, 0); // last day of month
  const end = `${month}-${String(endDate.getDate()).padStart(2, "0")}`;
  return { start, end };
}
function shiftMonth(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function daysInMonth(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}

// ---------- prepared statements ----------
const listCategories = db.prepare(`
  SELECT c.id, c.name, c.color, c.icon, COUNT(e.id) AS expense_count
  FROM categories c
  LEFT JOIN expenses e ON e.category_id = c.id
  GROUP BY c.id
  ORDER BY c.name ASC
`);
const insertCategory = db.prepare(
  "INSERT INTO categories (name, color, icon) VALUES (@name, @color, @icon)"
);
const deleteCategoryStmt = db.prepare("DELETE FROM categories WHERE id = ?");
const categoryHasExpenses = db.prepare("SELECT COUNT(*) AS n FROM expenses WHERE category_id = ?");

const insertExpense = db.prepare(`
  INSERT INTO expenses (category_id, amount, note, date) VALUES (@category_id, @amount, @note, @date)
`);
const updateExpenseStmt = db.prepare(`
  UPDATE expenses SET category_id=@category_id, amount=@amount, note=@note, date=@date WHERE id=@id
`);
const deleteExpenseStmt = db.prepare("DELETE FROM expenses WHERE id = ?");
const getExpenseStmt = db.prepare("SELECT * FROM expenses WHERE id = ?");

const sumForMonth = db.prepare(`
  SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE date BETWEEN ? AND ?
`);
const byCategoryForMonth = db.prepare(`
  SELECT c.id, c.name, c.color, c.icon, COALESCE(SUM(e.amount), 0) AS total
  FROM categories c
  LEFT JOIN expenses e ON e.category_id = c.id AND e.date BETWEEN ? AND ?
  GROUP BY c.id
  HAVING total > 0
  ORDER BY total DESC
`);
const dailyForMonth = db.prepare(`
  SELECT date, SUM(amount) AS total FROM expenses WHERE date BETWEEN ? AND ? GROUP BY date
`);

const getSetting = db.prepare("SELECT value FROM settings WHERE key = ?");
const upsertSetting = db.prepare(`
  INSERT INTO settings (key, value) VALUES (@key, @value)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value
`);

// ================= CATEGORIES =================

app.get("/api/categories", (req, res) => {
  res.json(listCategories.all());
});

app.post("/api/categories", (req, res) => {
  const { name, color = "#C9A227", icon = "📌" } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: "Category name is required." });
  try {
    const info = insertCategory.run({ name: name.trim(), color, icon });
    res.status(201).json({ id: info.lastInsertRowid, name: name.trim(), color, icon });
  } catch (err) {
    if (String(err.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "A category with that name already exists." });
    }
    res.status(500).json({ error: "Could not create category." });
  }
});

app.delete("/api/categories/:id", (req, res) => {
  const id = Number(req.params.id);
  if (categoryHasExpenses.get(id).n > 0) {
    return res.status(400).json({ error: "Move or delete this category's expenses before removing it." });
  }
  const info = deleteCategoryStmt.run(id);
  if (info.changes === 0) return res.status(404).json({ error: "Category not found." });
  res.json({ ok: true });
});

// ================= EXPENSES =================

app.get("/api/expenses", (req, res) => {
  const { month, category, q } = req.query;
  const params = [];
  let sql = `
    SELECT e.id, e.amount, e.note, e.date, e.category_id,
           c.name AS category_name, c.color AS category_color, c.icon AS category_icon
    FROM expenses e JOIN categories c ON c.id = e.category_id
    WHERE 1=1
  `;
  if (month) {
    const { start, end } = monthRange(month);
    sql += " AND e.date BETWEEN ? AND ?";
    params.push(start, end);
  }
  if (category) {
    sql += " AND c.id = ?";
    params.push(Number(category));
  }
  if (q) {
    sql += " AND (e.note LIKE ? OR c.name LIKE ?)";
    params.push(`%${q}%`, `%${q}%`);
  }
  sql += " ORDER BY e.date DESC, e.id DESC";
  res.json(db.prepare(sql).all(...params));
});

app.post("/api/expenses", (req, res) => {
  const { amount, category_id, note = "", date } = req.body || {};
  if (!amount || Number(amount) <= 0) return res.status(400).json({ error: "Enter a valid amount greater than 0." });
  if (!category_id) return res.status(400).json({ error: "Choose a category." });
  if (!date) return res.status(400).json({ error: "Choose a date." });

  const info = insertExpense.run({ category_id: Number(category_id), amount: Number(amount), note: note.trim(), date });
  const created = getExpenseStmt.get(info.lastInsertRowid);
  res.status(201).json(created);
});

app.put("/api/expenses/:id", (req, res) => {
  const id = Number(req.params.id);
  const existing = getExpenseStmt.get(id);
  if (!existing) return res.status(404).json({ error: "Expense not found." });

  const { amount, category_id, note, date } = req.body || {};
  if (amount !== undefined && Number(amount) <= 0) return res.status(400).json({ error: "Amount must be greater than 0." });

  updateExpenseStmt.run({
    id,
    category_id: category_id !== undefined ? Number(category_id) : existing.category_id,
    amount: amount !== undefined ? Number(amount) : existing.amount,
    note: note !== undefined ? String(note).trim() : existing.note,
    date: date || existing.date,
  });
  res.json(getExpenseStmt.get(id));
});

app.delete("/api/expenses/:id", (req, res) => {
  const info = deleteExpenseStmt.run(Number(req.params.id));
  if (info.changes === 0) return res.status(404).json({ error: "Expense not found." });
  res.json({ ok: true });
});

// ================= SUMMARY / DASHBOARD DATA =================

app.get("/api/summary", (req, res) => {
  const month = req.query.month || currentMonth();
  const { start, end } = monthRange(month);
  const prevMonth = shiftMonth(month, -1);
  const prevRange = monthRange(prevMonth);

  const totalSpent = sumForMonth.get(start, end).total;
  const prevTotal = sumForMonth.get(prevRange.start, prevRange.end).total;
  const byCategory = byCategoryForMonth.all(start, end);
  const dailyRows = dailyForMonth.all(start, end);

  const nDays = daysInMonth(month);
  const dailyMap = Object.fromEntries(dailyRows.map((r) => [r.date, r.total]));
  const daily = [];
  for (let d = 1; d <= nDays; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    daily.push({ date, total: Math.round((dailyMap[date] || 0) * 100) / 100 });
  }

  const budgetLimit = Number(getSetting.get("monthly_budget")?.value || 0);
  const remaining = budgetLimit - totalSpent;
  const percentUsed = budgetLimit > 0 ? Math.min(999, Math.round((totalSpent / budgetLimit) * 100)) : null;

  const todayDay = month === currentMonth() ? new Date().getDate() : nDays;
  const avgPerDay = totalSpent > 0 ? totalSpent / Math.max(1, todayDay) : 0;

  const momChangePct = prevTotal > 0 ? Math.round(((totalSpent - prevTotal) / prevTotal) * 100) : null;

  res.json({
    month,
    totalSpent: Math.round(totalSpent * 100) / 100,
    prevMonthTotal: Math.round(prevTotal * 100) / 100,
    momChangePct,
    byCategory,
    daily,
    topCategory: byCategory[0] || null,
    avgPerDay: Math.round(avgPerDay * 100) / 100,
    budget: {
      limit: budgetLimit,
      spent: Math.round(totalSpent * 100) / 100,
      remaining: Math.round(remaining * 100) / 100,
      percentUsed,
    },
  });
});

// ================= SETTINGS =================

app.get("/api/settings", (req, res) => {
  res.json({ monthly_budget: Number(getSetting.get("monthly_budget")?.value || 0) });
});

app.put("/api/settings", (req, res) => {
  const { monthly_budget } = req.body || {};
  if (monthly_budget === undefined || Number(monthly_budget) < 0) {
    return res.status(400).json({ error: "Enter a valid budget amount." });
  }
  upsertSetting.run({ key: "monthly_budget", value: String(Number(monthly_budget)) });
  res.json({ monthly_budget: Number(monthly_budget) });
});

app.listen(PORT, () => {
  console.log(`Expense tracker running at http://localhost:${PORT}`);
});
