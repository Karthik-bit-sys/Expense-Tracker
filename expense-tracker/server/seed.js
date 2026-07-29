const db = require("./db");

const categories = [
  { name: "Groceries", color: "#2F7A55", icon: "🛒" },
  { name: "Food & Dining", color: "#C9A227", icon: "🍽️" },
  { name: "Transport", color: "#3E7CB1", icon: "🚗" },
  { name: "Bills & Utilities", color: "#B5533C", icon: "🧾" },
  { name: "Shopping", color: "#8B5FBF", icon: "🛍️" },
  { name: "Entertainment", color: "#D97B3F", icon: "🎬" },
  { name: "Health", color: "#4FA3A0", icon: "💊" },
  { name: "Travel", color: "#B08D57", icon: "✈️" },
  { name: "Other", color: "#8B93A3", icon: "📌" },
];

const insertCategory = db.prepare(
  "INSERT OR IGNORE INTO categories (name, color, icon) VALUES (@name, @color, @icon)"
);
const getCategoryByName = db.prepare("SELECT id FROM categories WHERE name = ?");
const insertExpense = db.prepare(`
  INSERT INTO expenses (category_id, amount, note, date) VALUES (?, ?, ?, ?)
`);
const countExpensesStmt = db.prepare("SELECT COUNT(*) AS n FROM expenses");
const setSetting = db.prepare(
  "INSERT INTO settings (key, value) VALUES (@key, @value) ON CONFLICT(key) DO NOTHING"
);

function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

// Sample demo transactions, spread across the current and previous month,
// so the dashboard has something to show on first run.
const sampleNotes = {
  Groceries: ["Weekly grocery run", "Farmers market", "Supermarket restock", "Fruits & veg"],
  "Food & Dining": ["Lunch with team", "Coffee shop", "Dinner out", "Takeout"],
  Transport: ["Fuel", "Ride share", "Metro card top-up", "Parking"],
  "Bills & Utilities": ["Electricity bill", "Internet bill", "Phone bill", "Water bill"],
  Shopping: ["New shoes", "Home supplies", "Electronics", "Clothing"],
  Entertainment: ["Movie tickets", "Streaming subscription", "Concert", "Game purchase"],
  Health: ["Pharmacy", "Gym membership", "Doctor visit", "Vitamins"],
  Travel: ["Flight booking", "Hotel stay", "Travel insurance", "Airport transfer"],
  Other: ["Gift", "Donation", "Miscellaneous", "Bank fee"],
};

function amountFor(category) {
  const ranges = {
    Groceries: [15, 90],
    "Food & Dining": [8, 55],
    Transport: [5, 60],
    "Bills & Utilities": [30, 180],
    Shopping: [12, 150],
    Entertainment: [8, 70],
    Health: [10, 120],
    Travel: [50, 400],
    Other: [5, 50],
  };
  const [min, max] = ranges[category] || [5, 50];
  return Math.round((min + Math.random() * (max - min)) * 100) / 100;
}

function seed() {
  const insertAll = db.transaction(() => {
    for (const cat of categories) insertCategory.run(cat);

    setSetting.run({ key: "monthly_budget", value: "2000" });

    if (countExpensesStmt.get().n > 0) return; // don't re-seed sample data on restart

    const today = new Date();
    const names = categories.map((c) => c.name);

    // ~55 transactions spread across the last 55 days
    for (let i = 0; i < 55; i++) {
      const catName = names[Math.floor(Math.random() * names.length)];
      const { id: categoryId } = getCategoryByName.get(catName);
      const notes = sampleNotes[catName];
      const note = notes[Math.floor(Math.random() * notes.length)];
      const daysAgo = Math.floor(Math.random() * 55);
      const date = new Date(today);
      date.setDate(date.getDate() - daysAgo);
      insertExpense.run(categoryId, amountFor(catName), note, fmtDate(date));
    }
  });
  insertAll();
  console.log("Database seeded.");
}

if (require.main === module) seed();

module.exports = seed;
