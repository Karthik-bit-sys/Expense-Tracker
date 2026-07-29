/* =========================================================
   STATE
   ========================================================= */
const state = {
  month: new Date().toISOString().slice(0, 7), // 'YYYY-MM'
  categories: [],
  expenses: [],
  summary: null,
  filters: { category: "", q: "" },
  editingExpenseId: null,
  charts: { category: null, daily: null },
};

const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

/* =========================================================
   HELPERS
   ========================================================= */
function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function money(n) {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}
function monthLabel(month) {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}
function shiftMonth(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}
async function api(path, opts) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.add("hidden"), 2600);
}

/* =========================================================
   INIT
   ========================================================= */
document.getElementById("prevMonthBtn").addEventListener("click", () => changeMonth(-1));
document.getElementById("nextMonthBtn").addEventListener("click", () => changeMonth(1));
document.getElementById("addExpenseBtn").addEventListener("click", () => openExpenseModal());
document.getElementById("settingsBtn").addEventListener("click", openSettingsModal);
document.getElementById("searchInput").addEventListener("input", debounce((e) => {
  state.filters.q = e.target.value;
  loadExpenses();
}, 250));
document.getElementById("categoryFilter").addEventListener("change", (e) => {
  state.filters.category = e.target.value;
  loadExpenses();
});

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

async function init() {
  await loadCategories();
  await refreshAll();
}

function changeMonth(delta) {
  state.month = shiftMonth(state.month, delta);
  refreshAll();
}

async function refreshAll() {
  document.getElementById("monthLabel").textContent = monthLabel(state.month);
  await Promise.all([loadSummary(), loadExpenses()]);
}

/* =========================================================
   CATEGORIES
   ========================================================= */
async function loadCategories() {
  state.categories = await api("/api/categories");
  const filterSelect = document.getElementById("categoryFilter");
  const expenseSelect = document.getElementById("expenseCategory");
  filterSelect.innerHTML = `<option value="">All categories</option>`;
  expenseSelect.innerHTML = "";
  state.categories.forEach((c) => {
    filterSelect.appendChild(el(`<option value="${c.id}">${c.icon} ${escapeHtml(c.name)}</option>`));
    expenseSelect.appendChild(el(`<option value="${c.id}">${c.icon} ${escapeHtml(c.name)}</option>`));
  });
}

/* =========================================================
   SUMMARY (receipt cards + charts)
   ========================================================= */
async function loadSummary() {
  const summary = await api(`/api/summary?month=${state.month}`);
  state.summary = summary;
  renderReceiptRow(summary);
  renderCategoryChart(summary);
  renderDailyChart(summary);
}

function renderReceiptRow(summary) {
  const row = document.getElementById("receiptRow");
  const { totalSpent, momChangePct, budget, topCategory, avgPerDay } = summary;

  const momHtml = momChangePct === null
    ? "No data last month"
    : momChangePct > 0
      ? `<span class="up">▲ ${momChangePct}%</span> vs last month`
      : momChangePct < 0
        ? `<span class="down">▼ ${Math.abs(momChangePct)}%</span> vs last month`
        : "Same as last month";

  let budgetCard = "";
  if (budget.limit > 0) {
    const over = budget.remaining < 0;
    budgetCard = `
      <div class="receipt-card">
        <div class="receipt-label">Budget remaining</div>
        <div class="receipt-value ${over ? "rust" : "emerald"}">${money(budget.remaining)}</div>
        <div class="progress-track"><div class="progress-fill ${over ? "over" : ""}" style="width:${Math.min(100, budget.percentUsed)}%"></div></div>
        <div class="receipt-sub">${budget.percentUsed}% of ${money(budget.limit)} used</div>
      </div>`;
  } else {
    budgetCard = `
      <div class="receipt-card">
        <div class="receipt-label">Budget</div>
        <div class="receipt-value" style="font-size:16px; font-family:var(--font-body); font-weight:600;">Not set</div>
        <div class="receipt-sub">Click "Budget" above to set a monthly limit</div>
      </div>`;
  }

  row.innerHTML = `
    <div class="receipt-card">
      <div class="receipt-label">Total spent</div>
      <div class="receipt-value">${money(totalSpent)}</div>
      <div class="receipt-sub">${momHtml}</div>
    </div>
    ${budgetCard}
    <div class="receipt-card">
      <div class="receipt-label">Top category</div>
      <div class="receipt-value" style="font-size:20px;">${topCategory ? `${topCategory.icon} ${escapeHtml(topCategory.name)}` : "—"}</div>
      <div class="receipt-sub">${topCategory ? money(topCategory.total) + " this month" : "No expenses yet"}</div>
    </div>
    <div class="receipt-card">
      <div class="receipt-label">Daily average</div>
      <div class="receipt-value">${money(avgPerDay)}</div>
      <div class="receipt-sub">per day so far</div>
    </div>
  `;
}

function renderCategoryChart(summary) {
  const canvas = document.getElementById("categoryChart");
  const emptyEl = document.getElementById("categoryEmpty");
  const legendEl = document.getElementById("categoryLegend");
  const subEl = document.getElementById("categoryPanelSub");
  const { byCategory, totalSpent } = summary;

  subEl.textContent = monthLabel(state.month);

  if (byCategory.length === 0) {
    canvas.classList.add("hidden");
    emptyEl.classList.remove("hidden");
    legendEl.innerHTML = "";
    if (state.charts.category) { state.charts.category.destroy(); state.charts.category = null; }
    return;
  }
  canvas.classList.remove("hidden");
  emptyEl.classList.add("hidden");

  const labels = byCategory.map((c) => c.name);
  const data = byCategory.map((c) => c.total);
  const colors = byCategory.map((c) => c.color);

  if (state.charts.category) state.charts.category.destroy();
  state.charts.category = new Chart(canvas, {
    type: "doughnut",
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 0 }] },
    options: {
      cutout: "68%",
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${money(ctx.raw)}` } } },
      maintainAspectRatio: false,
    },
  });

  legendEl.innerHTML = byCategory
    .map((c) => `
      <li>
        <span class="swatch" style="background:${c.color}"></span>
        <span>${c.icon} ${escapeHtml(c.name)}</span>
        <span class="amt">${money(c.total)} · ${Math.round((c.total / totalSpent) * 100)}%</span>
      </li>`)
    .join("");
}

function renderDailyChart(summary) {
  const canvas = document.getElementById("dailyChart");
  const subEl = document.getElementById("dailyPanelSub");
  const { daily, totalSpent } = summary;
  subEl.textContent = `${money(totalSpent)} total`;

  const labels = daily.map((d) => Number(d.date.slice(-2)));
  const data = daily.map((d) => d.total);

  if (state.charts.daily) state.charts.daily.destroy();
  state.charts.daily = new Chart(canvas, {
    type: "bar",
    data: { labels, datasets: [{ data, backgroundColor: "#C9A227", borderRadius: 3, maxBarThickness: 14 }] },
    options: {
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, ticks: { color: "#8B93A3", font: { family: "IBM Plex Mono", size: 10 }, maxTicksLimit: 10 } },
        y: { grid: { color: "#2C3444" }, ticks: { color: "#8B93A3", font: { family: "IBM Plex Mono", size: 10 }, callback: (v) => "$" + v } },
      },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${money(ctx.raw)}` } } },
    },
  });
}

/* =========================================================
   LEDGER TABLE
   ========================================================= */
async function loadExpenses() {
  const params = new URLSearchParams({ month: state.month });
  if (state.filters.category) params.set("category", state.filters.category);
  if (state.filters.q) params.set("q", state.filters.q);

  const expenses = await api(`/api/expenses?${params.toString()}`);
  state.expenses = expenses;
  renderLedger(expenses);
}

function renderLedger(expenses) {
  const body = document.getElementById("ledgerBody");
  const emptyEl = document.getElementById("ledgerEmpty");

  if (expenses.length === 0) {
    body.innerHTML = "";
    emptyEl.classList.remove("hidden");
    return;
  }
  emptyEl.classList.add("hidden");

  body.innerHTML = expenses
    .map((e) => `
      <tr data-id="${e.id}">
        <td class="cell-date">${e.date}</td>
        <td>
          <div class="cell-category">
            <span class="cat-dot" style="background:${e.category_color}"></span>
            <span>${e.category_icon} ${escapeHtml(e.category_name)}</span>
          </div>
        </td>
        <td class="cell-note">${e.note ? escapeHtml(e.note) : "—"}</td>
        <td class="cell-amount">${money(e.amount)}</td>
        <td><button class="row-delete" data-id="${e.id}" title="Delete">🗑</button></td>
      </tr>
    `)
    .join("");

  body.querySelectorAll("tr").forEach((row) => {
    row.addEventListener("click", (ev) => {
      if (ev.target.closest(".row-delete")) return;
      const id = Number(row.dataset.id);
      openExpenseModal(state.expenses.find((e) => e.id === id));
    });
  });
  body.querySelectorAll(".row-delete").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      if (!confirm("Delete this expense?")) return;
      await api(`/api/expenses/${btn.dataset.id}`, { method: "DELETE" });
      showToast("Expense deleted.");
      refreshAll();
    });
  });
}

/* =========================================================
   EXPENSE MODAL (add / edit / delete)
   ========================================================= */
const expenseOverlay = document.getElementById("expenseModalOverlay");
const expenseForm = document.getElementById("expenseForm");
const expenseFormError = document.getElementById("expenseFormError");

function openExpenseModal(expense) {
  expenseFormError.classList.add("hidden");
  state.editingExpenseId = expense ? expense.id : null;

  document.getElementById("expenseModalTitle").textContent = expense ? "Edit expense" : "Add expense";
  document.getElementById("expenseId").value = expense ? expense.id : "";
  document.getElementById("expenseAmount").value = expense ? expense.amount : "";
  document.getElementById("expenseCategory").value = expense ? expense.category_id : (state.categories[0]?.id || "");
  document.getElementById("expenseDate").value = expense ? expense.date : (state.month === new Date().toISOString().slice(0,7) ? todayISO() : `${state.month}-01`);
  document.getElementById("expenseNote").value = expense ? expense.note : "";
  document.getElementById("deleteExpenseBtn").classList.toggle("hidden", !expense);

  expenseOverlay.classList.remove("hidden");
  document.getElementById("expenseAmount").focus();
}
function closeExpenseModal() { expenseOverlay.classList.add("hidden"); }

document.getElementById("closeExpenseModal").addEventListener("click", closeExpenseModal);
document.getElementById("cancelExpenseBtn").addEventListener("click", closeExpenseModal);
expenseOverlay.addEventListener("click", (e) => { if (e.target === expenseOverlay) closeExpenseModal(); });

expenseForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  expenseFormError.classList.add("hidden");

  const payload = {
    amount: Number(document.getElementById("expenseAmount").value),
    category_id: Number(document.getElementById("expenseCategory").value),
    date: document.getElementById("expenseDate").value,
    note: document.getElementById("expenseNote").value,
  };

  try {
    if (state.editingExpenseId) {
      await api(`/api/expenses/${state.editingExpenseId}`, { method: "PUT", body: JSON.stringify(payload) });
      showToast("Expense updated.");
    } else {
      await api("/api/expenses", { method: "POST", body: JSON.stringify(payload) });
      showToast("Expense added.");
    }
    closeExpenseModal();
    // Jump to the month of the saved expense so the user sees it land.
    state.month = payload.date.slice(0, 7);
    await refreshAll();
  } catch (err) {
    expenseFormError.textContent = err.message;
    expenseFormError.classList.remove("hidden");
  }
});

document.getElementById("deleteExpenseBtn").addEventListener("click", async () => {
  if (!state.editingExpenseId) return;
  if (!confirm("Delete this expense?")) return;
  await api(`/api/expenses/${state.editingExpenseId}`, { method: "DELETE" });
  showToast("Expense deleted.");
  closeExpenseModal();
  refreshAll();
});

/* =========================================================
   CATEGORY MODAL
   ========================================================= */
const categoryOverlay = document.getElementById("categoryModalOverlay");
const categoryForm = document.getElementById("categoryForm");
const categoryFormError = document.getElementById("categoryFormError");

document.getElementById("newCategoryBtn").addEventListener("click", () => {
  categoryFormError.classList.add("hidden");
  categoryForm.reset();
  document.getElementById("categoryIcon").value = "📌";
  document.getElementById("categoryColor").value = "#C9A227";
  categoryOverlay.classList.remove("hidden");
  document.getElementById("categoryName").focus();
});
document.getElementById("closeCategoryModal").addEventListener("click", () => categoryOverlay.classList.add("hidden"));
document.getElementById("cancelCategoryBtn").addEventListener("click", () => categoryOverlay.classList.add("hidden"));
categoryOverlay.addEventListener("click", (e) => { if (e.target === categoryOverlay) categoryOverlay.classList.add("hidden"); });

categoryForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  categoryFormError.classList.add("hidden");
  const payload = {
    name: document.getElementById("categoryName").value,
    icon: document.getElementById("categoryIcon").value || "📌",
    color: document.getElementById("categoryColor").value,
  };
  try {
    const created = await api("/api/categories", { method: "POST", body: JSON.stringify(payload) });
    await loadCategories();
    document.getElementById("expenseCategory").value = created.id;
    categoryOverlay.classList.add("hidden");
    showToast("Category created.");
  } catch (err) {
    categoryFormError.textContent = err.message;
    categoryFormError.classList.remove("hidden");
  }
});

/* =========================================================
   SETTINGS MODAL (monthly budget)
   ========================================================= */
const settingsOverlay = document.getElementById("settingsModalOverlay");
const settingsForm = document.getElementById("settingsForm");

async function openSettingsModal() {
  const settings = await api("/api/settings");
  document.getElementById("budgetInput").value = settings.monthly_budget || "";
  settingsOverlay.classList.remove("hidden");
}
document.getElementById("closeSettingsModal").addEventListener("click", () => settingsOverlay.classList.add("hidden"));
document.getElementById("cancelSettingsBtn").addEventListener("click", () => settingsOverlay.classList.add("hidden"));
settingsOverlay.addEventListener("click", (e) => { if (e.target === settingsOverlay) settingsOverlay.classList.add("hidden"); });

settingsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const monthly_budget = Number(document.getElementById("budgetInput").value || 0);
  await api("/api/settings", { method: "PUT", body: JSON.stringify({ monthly_budget }) });
  settingsOverlay.classList.add("hidden");
  showToast("Budget updated.");
  loadSummary();
});

/* =========================================================
   GO
   ========================================================= */
init();
