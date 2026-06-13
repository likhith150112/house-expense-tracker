// ================================================================
// TRACK — app.js  (v4 · Pro Edition)
// Features: Firebase Auth, Firestore sync, Chart.js Insights,
//           Date Grouping, Profile Dropdown, 3-Panel Layout
// ================================================================

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signOut }
                                from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import {
  getFirestore, collection, doc,
  getDocs, addDoc, setDoc, deleteDoc, updateDoc,
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

import { firebaseConfig, isConfigured } from './firebase-config.js';

// ── Init Firebase (reuse existing app if already initialized by auth.js) ──
let app, auth, db, currentUser;
try {
  app  = getApps().length ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db   = getFirestore(app);
} catch (e) {
  console.error('[TRACK] Firebase init failed:', e.message);
}

// ── Auth Guard ────────────────────────────────────────────────
const isGuest = sessionStorage.getItem('track_guest_mode') === 'true';
if (isGuest) {
  currentUser = { uid: 'guest', displayName: 'Guest User', email: 'guest@track.local' };
  showUserChip(currentUser);
  loadDataFromFirestore().then(() => init());
} else if (auth) {
  onAuthStateChanged(auth, async user => {
    if (!user) { window.location.href = 'login.html'; return; }
    currentUser = user;
    showUserChip(user);
    await loadDataFromFirestore();
    init();
  });
} else {
  console.warn('[TRACK] Firebase not initialized. Redirecting to login.');
  window.location.href = 'login.html';
}

// ── User Profile Dropdown ─────────────────────────────────────
function showUserChip(user) {
  const cluster = document.querySelector('.header-cluster');
  if (!cluster) return;

  cluster.querySelector('.user-dropdown-wrapper')?.remove();

  const wrapper = document.createElement('div');
  wrapper.className = 'user-dropdown-wrapper';

  const avatar = user.photoURL
    ? `<img src="${user.photoURL}" alt="" class="user-avatar" referrerpolicy="no-referrer" />`
    : `<div class="user-avatar-placeholder">${(user.displayName || user.email || 'U')[0].toUpperCase()}</div>`;

  const isGuestMode = sessionStorage.getItem('track_guest_mode') === 'true';
  const guestBadge = isGuestMode ? `<span class="guest-badge">Demo</span>` : '';

  wrapper.innerHTML = `
    <button class="user-chip" id="btn-profile" aria-haspopup="true" aria-expanded="false">
      ${avatar}
      <span class="user-name">${user.displayName || user.email?.split('@')[0] || 'User'}</span>
      ${guestBadge}
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
    </button>
    
    <div class="profile-menu" id="profile-menu" hidden role="menu">
      <button class="menu-item" id="menu-export" role="menuitem">
        <span>📤</span> Export CSV
      </button>
      <button class="menu-item" id="menu-theme" role="menuitem">
        <span id="theme-icon-menu">☀️</span> Toggle Theme
      </button>
      <div class="menu-divider"></div>
      <button class="menu-item danger" id="menu-logout" role="menuitem">
        <span>🚪</span> Sign Out
      </button>
    </div>
  `;

  cluster.appendChild(wrapper);

  const btnProfile = document.getElementById('btn-profile');
  const menu = document.getElementById('profile-menu');
  
  btnProfile.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = menu.hasAttribute('hidden');
    if (isHidden) { menu.removeAttribute('hidden'); btnProfile.setAttribute('aria-expanded', 'true'); }
    else { menu.setAttribute('hidden', ''); btnProfile.setAttribute('aria-expanded', 'false'); }
  });

  document.addEventListener('click', (e) => {
    if (!wrapper.contains(e.target)) { menu.setAttribute('hidden', ''); btnProfile.setAttribute('aria-expanded', 'false'); }
  });

  document.getElementById('menu-logout')?.addEventListener('click', async () => {
    if (sessionStorage.getItem('track_guest_mode') === 'true') {
      sessionStorage.removeItem('track_guest_mode');
      window.location.href = 'login.html';
    } else if (auth) {
      await signOut(auth);
    } else {
      window.location.href = 'login.html';
    }
  });
  document.getElementById('menu-export')?.addEventListener('click', () => {
    if (menu) menu.setAttribute('hidden', '');
    openPdfModal();
  });
  document.getElementById('menu-theme')?.addEventListener('click', () => {
    const isLight = document.body.classList.contains('light-mode');
    applyTheme(!isLight);
  });
}

// ── Theme ─────────────────────────────────────────────────────
function applyTheme(light) {
  document.body.classList.toggle('light-mode', light);
  const ti = document.getElementById('theme-icon-menu');
  if(ti) ti.textContent = light ? '🌙' : '☀️';
  localStorage.setItem('track_theme', light ? 'light' : 'dark');
  if(window.donutChart) updateCharts(); // Refresh chart colors
}

// ── Category config ───────────────────────────────────────────
const CATEGORIES = {
  groceries:     { label: 'Groceries',      icon: '🛒', color: '#10b981' },
  food:          { label: 'Food & Dining',  icon: '🍔', color: '#f59e0b' },
  transport:     { label: 'Transport',      icon: '🚗', color: '#38bdf8' },
  bills:         { label: 'Bills & Utils',  icon: '💡', color: '#8b5cf6' },
  entertainment: { label: 'Entertainment',  icon: '🎮', color: '#ec4899' },
  shopping:      { label: 'Shopping',       icon: '👗', color: '#f43f5e' },
  health:        { label: 'Health',         icon: '💊', color: '#14b8a6' },
  other:         { label: 'Other',          icon: '📦', color: '#94a3b8' },
};

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

// ── Helpers (declared early for hoisting) ────────────────────────────
function genId() { return `e_${Date.now()}_${Math.random().toString(36).slice(2,7)}`; }
function formatINR(amount) { return '₹' + Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
function todayString() { const n=new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`; }
function monthKey(year,month) { return `${year}-${String(month+1).padStart(2,'0')}`; }

// ── State ─────────────────────────────────────────────────────
let expenses        = [];
let filterYear, filterMonth;
let pendingDeleteId = null;
let editingId       = null;
let monthBudgets    = {};

// ── Data Storage / Firestore helpers ──────────────────────────
async function loadDataFromFirestore() {
  setLoading(true);
  try {
    if (currentUser.uid === 'guest') {
      const storedExp = localStorage.getItem('track_guest_expenses');
      if (storedExp === null) {
        // First time in guest mode! Populate dummy data for the current month
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        
        const dummyExpenses = [
          { id: genId(), amount: 850, date: `${y}-${m}-${String(now.getDate()).padStart(2,'0')}`, category: 'food', note: 'Dinner with friends', recurring: false },
          { id: genId(), amount: 4500, date: `${y}-${m}-${String(Math.max(1, now.getDate() - 1)).padStart(2,'0')}`, category: 'groceries', note: 'Weekly grocery shopping', recurring: false },
          { id: genId(), amount: 250, date: `${y}-${m}-${String(Math.max(1, now.getDate() - 2)).padStart(2,'0')}`, category: 'food', note: 'Starbucks Coffee', recurring: false },
          { id: genId(), amount: 600, date: `${y}-${m}-08`, category: 'transport', note: 'Fuel fill-up', recurring: false },
          { id: genId(), amount: 2400, date: `${y}-${m}-07`, category: 'shopping', note: 'New running shoes', recurring: false },
          { id: genId(), amount: 3200, date: `${y}-${m}-05`, category: 'bills', note: 'Electricity bill', recurring: true },
          { id: genId(), amount: 999, date: `${y}-${m}-03`, category: 'entertainment', note: 'Streaming subscriptions', recurring: true },
          { id: genId(), amount: 450, date: `${y}-${m}-02`, category: 'health', note: 'Pharmacy medicines', recurring: false }
        ];
        
        const key = monthKey(y, now.getMonth());
        monthBudgets = { [key]: 20000 };
        expenses = dummyExpenses;
        
        localStorage.setItem('track_guest_expenses', JSON.stringify(expenses));
        localStorage.setItem('track_guest_budgets', JSON.stringify(monthBudgets));
      } else {
        expenses = JSON.parse(storedExp);
        monthBudgets = JSON.parse(localStorage.getItem('track_guest_budgets') || '{}');
      }
      setLoading(false);
      return;
    }

    const expSnap = await getDocs(collection(db, 'users', currentUser.uid, 'expenses'));
    expenses = expSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const budSnap = await getDocs(collection(db, 'users', currentUser.uid, 'budgets'));
    monthBudgets = {};
    budSnap.docs.forEach(d => { monthBudgets[d.id] = d.data().amount; });
  } catch (e) { console.error('[TRACK] Storage load failed:', e); }
  setLoading(false);
}

async function saveExpense(exp) {
  try {
    if (currentUser.uid === 'guest') {
      if (exp._isNew) {
        delete exp._isNew;
        delete exp._tmpId;
      }
      localStorage.setItem('track_guest_expenses', JSON.stringify(expenses));
      return;
    }

    if (exp._isNew) {
      const { _isNew, id: _id, ...data } = exp;
      const ref = await addDoc(collection(db, 'users', currentUser.uid, 'expenses'), data);
      const local = expenses.find(e => e._tmpId === exp._tmpId);
      if (local) { local.id = ref.id; delete local._isNew; delete local._tmpId; }
    } else {
      const { id, ...data } = exp;
      await setDoc(doc(db, 'users', currentUser.uid, 'expenses', id), data);
    }
  } catch (e) { console.error(e); }
}

async function deleteExpenseFromDB(id) {
  try {
    if (currentUser.uid === 'guest') {
      localStorage.setItem('track_guest_expenses', JSON.stringify(expenses.filter(e => e.id !== id)));
      return;
    }
    await deleteDoc(doc(db, 'users', currentUser.uid, 'expenses', id));
  } catch (e) { console.error(e); }
}

async function saveBudgetToDB(key, amount) {
  try {
    if (currentUser.uid === 'guest') {
      monthBudgets[key] = amount;
      localStorage.setItem('track_guest_budgets', JSON.stringify(monthBudgets));
      return;
    }
    await setDoc(doc(db, 'users', currentUser.uid, 'budgets', key), { amount });
  } catch (e) { console.error(e); }
}

// ── DOM refs ──────────────────────────────────────────────────
const form            = document.getElementById('expense-form');
const amountInput     = document.getElementById('expense-amount');
const dateInput       = document.getElementById('expense-date');
const categorySelect  = document.getElementById('expense-category');
const noteInput       = document.getElementById('expense-note');
const recurringCheck  = document.getElementById('expense-recurring');
const editIdInput     = document.getElementById('edit-id');
const expenseList     = document.getElementById('expense-list');
const emptyState      = document.getElementById('empty-state');
const toast           = document.getElementById('toast');
const formModule      = document.querySelector('.form-module');

const summaryTotal    = document.getElementById('summary-total');
const summaryCount    = document.getElementById('summary-count');
const summaryTop      = document.getElementById('summary-top');
const kpiBudgetLeft   = document.getElementById('kpi-budget-left');
const monthLabel      = document.getElementById('month-label');
const dateBadge       = document.getElementById('current-date-badge');

const btnPrev         = document.getElementById('btn-prev-month');
const btnNext         = document.getElementById('btn-next-month');
const searchInput     = document.getElementById('search-input');

const modalOverlay    = document.getElementById('modal-overlay');
const btnModalConfirm = document.getElementById('btn-modal-confirm');

const budgetInputRow      = document.getElementById('budget-input-row');
const budgetInput         = document.getElementById('budget-input');
const budgetBarTrack      = document.getElementById('budget-bar-track');
const budgetBarFill       = document.getElementById('budget-bar-fill');
const budgetUsedLabel     = document.getElementById('budget-used-label');

const magicInput          = document.getElementById('magic-input');
const btnMagicAdd         = document.getElementById('btn-magic-add');
const magicHint           = document.getElementById('magic-hint');

// ── Panels (3-Tab) ────────────────────────────────────────────
const panelDashboard   = document.getElementById('panel-dashboard');
const panelTransactions= document.getElementById('panel-transactions');
const panelAdd         = document.getElementById('panel-add');
const navDashboard     = document.getElementById('nav-dashboard');
const navTransactions  = document.getElementById('nav-transactions');
const navAdd           = document.getElementById('nav-add');
const pillIndicator    = document.getElementById('pill-indicator');

function switchPanel(target) {
  [panelDashboard, panelTransactions, panelAdd].forEach(p => p.classList.add('panel--hidden'));
  [navDashboard, navTransactions, navAdd].forEach(n => { n.classList.remove('active'); n.setAttribute('aria-selected', 'false'); });

  let activeNav, activePanel;
  if (target === 'dashboard') { activeNav = navDashboard; activePanel = panelDashboard; }
  else if (target === 'transactions') { activeNav = navTransactions; activePanel = panelTransactions; }
  else if (target === 'add') { activeNav = navAdd; activePanel = panelAdd; amountInput.focus(); }

  activePanel.classList.remove('panel--hidden');
  activeNav.classList.add('active');
  activeNav.setAttribute('aria-selected', 'true');
  
  const bR = activeNav.getBoundingClientRect();
  const nR = activeNav.closest('.pill-nav').getBoundingClientRect();
  pillIndicator.style.width     = bR.width + 'px';
  pillIndicator.style.transform = `translateX(${bR.left - nR.left - 4}px)`;
  
  if(target === 'dashboard') updateCharts(); // ensure canvas sizes correctly
}

navDashboard.addEventListener('click', () => switchPanel('dashboard'));
navTransactions.addEventListener('click', () => switchPanel('transactions'));
navAdd.addEventListener('click', () => switchPanel('add'));

// ── Skeleton Loader ───────────────────────────────────────────
function setLoading(loading) {
  const els = [summaryTotal, summaryCount, summaryTop, kpiBudgetLeft];
  els.forEach(el => el.classList.toggle('skeleton', loading));
  if(loading) expenseList.innerHTML = Array(3).fill(`<div class="expense-item skeleton" style="height:68px;margin-bottom:12px;"></div>`).join('');
}

// ── More Helpers (lower in file) ─────────────────────────────────

function getRelativeDateLabel(dateStr) {
  const today = new Date();
  const date = new Date(dateStr);
  const diffTime = Math.abs(today - date);
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
  
  const todayStr = today.toISOString().split('T')[0];
  const yestDate = new Date(today); yestDate.setDate(yestDate.getDate() - 1);
  const yestStr = yestDate.toISOString().split('T')[0];

  if (dateStr === todayStr) return 'Today';
  if (dateStr === yestStr) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' });
}

// ── Filter & Navigation ───────────────────────────────────────
function setFilter(year, month) {
  filterYear = year; filterMonth = month;
  monthLabel.textContent = `${MONTHS[month]} ${year}`;
  btnNext.disabled = (year === new Date().getFullYear() && month === new Date().getMonth());
}
btnPrev.addEventListener('click', () => { let m=filterMonth-1, y=filterYear; if(m<0){m=11;y--;} setFilter(y,m); renderList(); });
btnNext.addEventListener('click', () => { if(btnNext.disabled)return; let m=filterMonth+1,y=filterYear; if(m>11){m=0;y++;} setFilter(y,m); renderList(); });
searchInput.addEventListener('input', renderList);

function filteredExpenses() {
  const q = searchInput.value.trim().toLowerCase();
  return expenses.filter(e => {
    const [ey,em] = e.date.split('-').map(Number);
    if(ey!==filterYear||(em-1)!==filterMonth) return false;
    if(!q) return true;
    const cat = CATEGORIES[e.category]?.label.toLowerCase() ?? '';
    return e.note.toLowerCase().includes(q)||cat.includes(q);
  });
}

// ── Charts (Chart.js) ─────────────────────────────────────────
let donutChart, trendChart;

function getChartColors() {
  const isLight = document.body.classList.contains('light-mode');
  return {
    text: isLight ? '#3d4d6a' : '#8b9ab8',
    grid: isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)',
  };
}

function initCharts() {
  Chart.defaults.font.family = "'Outfit', sans-serif";
  Chart.defaults.color = getChartColors().text;
  
  const ctxD = document.getElementById('categoryChart').getContext('2d');
  donutChart = new Chart(ctxD, {
    type: 'doughnut',
    data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderWidth: 0, hoverOffset: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      cutout: '75%',
      plugins: { legend: { position: 'right', labels: { padding: 20, usePointStyle: true } } }
    }
  });

  const ctxT = document.getElementById('trendChart').getContext('2d');
  
  let gradient = ctxT.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, 'rgba(139,92,246, 0.5)');
  gradient.addColorStop(1, 'rgba(139,92,246, 0)');

  trendChart = new Chart(ctxT, {
    type: 'line',
    data: { labels: [], datasets: [{ label: 'Spent', data: [], borderColor: '#8b5cf6', backgroundColor: gradient, borderWidth: 3, tension: 0.4, fill: true, pointBackgroundColor: '#8b5cf6', pointBorderColor: '#fff', pointRadius: 4, pointHoverRadius: 6 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 7 } },
        y: { grid: { color: getChartColors().grid }, beginAtZero: true, ticks: { callback: v => '₹'+v } }
      }
    }
  });
}

function updateCharts() {
  if(!donutChart) initCharts();
  const items = filteredExpenses();
  const colors = getChartColors();
  
  Chart.defaults.color = colors.text;
  trendChart.options.scales.y.grid.color = colors.grid;

  // Donut logic
  const catData = {};
  items.forEach(e => catData[e.category] = (catData[e.category]||0) + e.amount);
  const labels = Object.keys(catData).map(k => CATEGORIES[k]?.label || k);
  const data = Object.values(catData);
  const bg = Object.keys(catData).map(k => CATEGORIES[k]?.color || '#94a3b8');
  
  donutChart.data.labels = labels;
  donutChart.data.datasets[0].data = data;
  donutChart.data.datasets[0].backgroundColor = bg;
  donutChart.update();

  // Line logic
  const daysInMonth = new Date(filterYear, filterMonth + 1, 0).getDate();
  const daily = Array(daysInMonth).fill(0);
  items.forEach(e => {
    const d = parseInt(e.date.split('-')[2], 10);
    daily[d-1] += e.amount;
  });
  
  // Cumulative sum
  let sum = 0;
  const trendData = daily.map(val => sum += val);
  const trendLabels = Array.from({length: daysInMonth}, (_,i) => i+1);

  trendChart.data.labels = trendLabels;
  trendChart.data.datasets[0].data = trendData;
  trendChart.update();
}

// ── Summary & Budget ──────────────────────────────────────────
function updateSummary() {
  const items=filteredExpenses();
  const total=items.reduce((s,e)=>s+e.amount,0);
  summaryTotal.textContent = formatINR(total);
  summaryCount.textContent = items.length;

  if(items.length===0){ summaryTop.textContent='—'; }
  else {
    const ct={}; items.forEach(e=>{ct[e.category]=(ct[e.category]||0)+e.amount;});
    const top=Object.entries(ct).sort((a,b)=>b[1]-a[1])[0][0];
    summaryTop.textContent=`${CATEGORIES[top]?.icon} ${CATEGORIES[top]?.label}`;
  }
  updateBudgetBar(total);
}

function updateBudgetBar(totalSpent) {
  const budget = monthBudgets[monthKey(filterYear,filterMonth)]||0;
  if(!budget){
    document.getElementById('budget-amount-display').textContent='Not set';
    budgetBarTrack.classList.remove('visible');
    budgetUsedLabel.textContent='';
    kpiBudgetLeft.textContent='Not set';
    return;
  }
  document.getElementById('budget-amount-display').textContent=formatINR(budget);
  budgetBarTrack.classList.add('visible');
  const pct=Math.min((totalSpent/budget)*100,100);
  budgetBarFill.style.width=pct+'%';
  budgetBarFill.className = `budget-progress-fill ${pct>=90?'danger':pct>=75?'warn':''}`;
  budgetUsedLabel.textContent=`${formatINR(totalSpent)} of ${formatINR(budget)} used · ${Math.round(pct)}%`;
  const left=Math.max(budget-totalSpent,0);
  kpiBudgetLeft.textContent=formatINR(left);
  kpiBudgetLeft.style.color=pct>=90?'var(--c-rose)':pct>=75?'var(--c-amber)':'';

  // Smart Burn Rate Prediction
  const burnWarning = document.getElementById('burn-rate-warning');
  const burnText = document.getElementById('burn-text');
  
  // Only calculate if we are looking at the current month
  const now = new Date();
  if (filterYear === now.getFullYear() && filterMonth === now.getMonth() && totalSpent > 0 && budget > 0) {
    const today = now.getDate();
    const daysInMonth = new Date(filterYear, filterMonth + 1, 0).getDate();
    const dailyAvg = totalSpent / today;
    const projectedTotal = dailyAvg * daysInMonth;
    const daysRemaining = Math.max(0, Math.floor((budget - totalSpent) / dailyAvg));

    burnWarning.hidden = false;
    burnWarning.className = 'burn-rate-warning';

    if (totalSpent >= budget) {
      burnWarning.classList.add('danger');
      burnText.innerHTML = `<strong>Budget Exhausted.</strong> You are currently over budget.`;
    } else if (projectedTotal > budget) {
      burnWarning.classList.add('danger');
      burnText.innerHTML = `<strong>High Burn Rate.</strong> At your current pace (${formatINR(dailyAvg)}/day), your budget will run out in <strong>${daysRemaining} days</strong>.`;
    } else if (pct > 75) {
      burnText.innerHTML = `<strong>Approaching Limit.</strong> You have ${formatINR(left)} left to spend this month.`;
    } else {
      burnWarning.classList.add('good');
      burnText.innerHTML = `<strong>On Track!</strong> At your current pace, you'll finish the month with <strong>${formatINR(budget - projectedTotal)}</strong> to spare.`;
    }
  } else {
    burnWarning.hidden = true;
  }
}

document.getElementById('btn-set-budget').addEventListener('click',()=>{
  budgetInputRow.hidden=false; budgetInput.value=monthBudgets[monthKey(filterYear,filterMonth)]||''; budgetInput.focus();
});
document.getElementById('btn-cancel-budget').addEventListener('click',()=>budgetInputRow.hidden=true);
document.getElementById('btn-save-budget').addEventListener('click', async () => {
  const val=parseFloat(budgetInput.value);
  if(!val||val<=0) return;
  const key=monthKey(filterYear,filterMonth);
  monthBudgets[key]=val;
  await saveBudgetToDB(key,val);
  budgetInputRow.hidden=true; updateSummary(); showToast(`Budget set ✓`);
});

// ── Magic Input Logic ─────────────────────────────────────────
function parseMagicInput(text) {
  const t = text.toLowerCase();
  // 1. Find amount (first number)
  const amtMatch = text.match(/\d+(\.\d+)?/);
  if (!amtMatch) return null;
  const amount = parseFloat(amtMatch[0]);

  // 2. Find category
  let category = 'other';
  const keywordMap = {
    groceries: ['grocery', 'groceries', 'supermarket', 'mart', 'dmart', 'milk', 'vegetables'],
    food: ['food', 'lunch', 'dinner', 'breakfast', 'coffee', 'starbucks', 'zomato', 'swiggy', 'restaurant', 'cafe', 'burger', 'pizza'],
    transport: ['uber', 'ola', 'cab', 'taxi', 'petrol', 'fuel', 'bus', 'train', 'metro', 'flight', 'transport'],
    bills: ['bill', 'electricity', 'water', 'internet', 'wifi', 'recharge', 'mobile', 'rent'],
    entertainment: ['movie', 'netflix', 'spotify', 'cinema', 'game', 'gaming', 'concert', 'party'],
    shopping: ['clothes', 'shoes', 'amazon', 'flipkart', 'myntra', 'shopping', 'mall'],
    health: ['doctor', 'medicine', 'pharmacy', 'hospital', 'clinic', 'health', 'medical']
  };

  for (const [cat, keywords] of Object.entries(keywordMap)) {
    if (keywords.some(kw => t.includes(kw))) {
      category = cat;
      break;
    }
  }

  // 3. Find date (default today)
  let date = todayString();
  if (t.includes('yesterday')) {
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    date = `${yest.getFullYear()}-${String(yest.getMonth()+1).padStart(2,'0')}-${String(yest.getDate()).padStart(2,'0')}`;
  }

  // 4. Clean note (remove amount and "yesterday")
  let note = text.replace(amtMatch[0], '').replace(/yesterday/i, '').replace(/spent|on|for/gi, '').trim();
  note = note.replace(/\s+/g, ' '); // remove extra spaces
  if (!note) note = 'Magic Input';

  return { amount, category, date, note };
}

async function handleMagicAdd() {
  const text = magicInput.value.trim();
  if (!text) return;
  
  const parsed = parseMagicInput(text);
  if (!parsed) {
    magicHint.textContent = "Could not find an amount. Try 'Spent 450 on Coffee'";
    magicHint.className = 'magic-hint error';
    return;
  }

  // Add the expense
  const tmpId = genId();
  const exp = { id: tmpId, _isNew: true, _tmpId: tmpId, amount: parsed.amount, date: parsed.date, category: parsed.category, note: parsed.note, recurring: false };
  expenses.unshift(exp);
  
  magicInput.value = '';
  magicHint.textContent = `Added ${formatINR(parsed.amount)} for ${CATEGORIES[parsed.category].label} ✓`;
  magicHint.className = 'magic-hint success';
  
  await saveExpense(exp);
  renderList();
  showToast(`Magic added ${formatINR(parsed.amount)} ✓`);
  
  // reset hint after 3s
  setTimeout(() => {
    magicHint.textContent = "Magic input: Automatically detects amount and category.";
    magicHint.className = 'magic-hint';
  }, 3000);
}

btnMagicAdd?.addEventListener('click', handleMagicAdd);
magicInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleMagicAdd();
});

// ── Render list ───────────────────────────────────────────────
function renderList() {
  updateSummary();
  updateCharts();
  
  const items=filteredExpenses(); items.sort((a,b)=>b.date.localeCompare(a.date));
  expenseList.innerHTML='';
  if(items.length===0){ emptyState.hidden=false; return; }
  emptyState.hidden=true;

  // Group by Date
  const grouped = {};
  items.forEach(e => {
    if(!grouped[e.date]) grouped[e.date] = [];
    grouped[e.date].push(e);
  });

  Object.keys(grouped).sort((a,b)=>b.localeCompare(a)).forEach(dateStr => {
    const header = document.createElement('div');
    header.className = 'date-group-header';
    header.textContent = getRelativeDateLabel(dateStr);
    expenseList.appendChild(header);

    grouped[dateStr].forEach(exp => {
      const cat=CATEGORIES[exp.category]||CATEGORIES.other;
      const div=document.createElement('div');
      div.className='expense-item'+(exp.id===editingId?' editing-highlight':'');
      div.dataset.id=exp.id; div.dataset.cat=exp.category; div.setAttribute('role','listitem');
      const recurBadge=exp.recurring?`<span class="item-recurring-chip">🔁</span>`:'';
      
      div.innerHTML=`
        <div class="item-icon-circle" style="color:${cat.color}; background:${cat.color}20">${cat.icon}</div>
        <div class="item-details">
          <div class="item-note">${exp.note.replace(/</g,'&lt;')||cat.label}</div>
          <div class="item-meta">
            <span class="item-cat-chip">${cat.label}</span>
            ${recurBadge}
          </div>
        </div>
        <span class="item-amount">${formatINR(exp.amount)}</span>
        <div class="item-actions">
          <button class="item-edit-btn" data-id="${exp.id}">✏️</button>
          <button class="item-del-btn" data-id="${exp.id}">✕</button>
        </div>
      `;
      expenseList.appendChild(div);
    });
  });

  expenseList.querySelectorAll('.item-del-btn').forEach(b=>b.addEventListener('click',e=>{ e.stopPropagation(); pendingDeleteId=b.dataset.id; document.getElementById('modal-overlay').hidden=false; }));
  expenseList.querySelectorAll('.item-edit-btn').forEach(b=>b.addEventListener('click',e=>{ e.stopPropagation(); startEdit(b.dataset.id); }));
}

// ── Edit & Submit ──────────────────────────────────────────────
function startEdit(id) {
  const exp=expenses.find(e=>e.id===id); if(!exp) return;
  editingId=id; amountInput.value=exp.amount; dateInput.value=exp.date;
  categorySelect.value=exp.category; noteInput.value=exp.note||'';
  recurringCheck.checked=!!exp.recurring; editIdInput.value=id;
  document.getElementById('form-title-text').textContent='Edit Expense';
  formModule.classList.add('editing-mode'); document.getElementById('btn-cancel-edit').hidden=false;
  switchPanel('add'); renderList();
}

function cancelEdit() {
  editingId=null; form.reset(); dateInput.value=todayString();
  document.getElementById('form-title-text').textContent='New Expense';
  formModule.classList.remove('editing-mode'); document.getElementById('btn-cancel-edit').hidden=true;
  renderList();
}
document.getElementById('btn-cancel-edit').addEventListener('click', cancelEdit);

form.addEventListener('submit', async e => {
  e.preventDefault();
  const amount=parseFloat(amountInput.value), date=dateInput.value, category=categorySelect.value, note=noteInput.value.trim(), recurring=recurringCheck.checked;
  if(!amount||!date||!category) return;

  if(editingId) {
    const idx=expenses.findIndex(e=>e.id===editingId);
    if(idx!==-1) expenses[idx]={...expenses[idx],amount,date,category,note,recurring};
    await saveExpense(expenses[idx!==-1?idx:0]);
    cancelEdit(); switchPanel('transactions'); showToast('Expense updated ✓');
  } else {
    const tmpId=genId();
    const exp={id:tmpId,_isNew:true,_tmpId:tmpId,amount,date,category,note,recurring};
    expenses.unshift(exp); await saveExpense(exp);
    form.reset(); dateInput.value=todayString(); amountInput.focus();
    renderList(); showToast(`Added ${formatINR(amount)} ✓`);
    setTimeout(()=>switchPanel('transactions'),500);
  }
  const [ey,em]=date.split('-').map(Number); setFilter(ey,em-1);
});

// ── Modals & Toast ────────────────────────────────────────────
function showToast(msg){ toast.textContent=msg; toast.classList.add('show'); setTimeout(()=>toast.classList.remove('show'),2600); }

document.getElementById('btn-modal-cancel').addEventListener('click', () => document.getElementById('modal-overlay').hidden=true);
btnModalConfirm.addEventListener('click', async ()=>{
  if(!pendingDeleteId) return;
  await deleteExpenseFromDB(pendingDeleteId);
  expenses=expenses.filter(e=>e.id!==pendingDeleteId);
  document.getElementById('modal-overlay').hidden=true; renderList(); showToast('Expense deleted');
});

// ── PDF Statement Export ───────────────────────────────────────────
const pdfModal = document.getElementById('pdf-modal');
const btnExport = document.getElementById('btn-export');
const pdfPills = document.querySelectorAll('.period-pill');
const pdfRangeRow = document.getElementById('pdf-range-row');
const pdfFrom = document.getElementById('pdf-from');
const pdfTo = document.getElementById('pdf-to');

function openPdfModal() {
  pdfModal.hidden = false;
  // Default to current month
  document.getElementById('period-current').click();
}

btnExport?.addEventListener('click', openPdfModal);
document.getElementById('btn-pdf-cancel')?.addEventListener('click', () => pdfModal.hidden = true);

pdfPills.forEach(pill => {
  pill.addEventListener('click', () => {
    pdfPills.forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    
    if (pill.dataset.period === 'custom') {
      pdfRangeRow.hidden = false;
    } else {
      pdfRangeRow.hidden = true;
    }
  });
});

document.getElementById('btn-pdf-download')?.addEventListener('click', () => {
  const period = document.querySelector('.period-pill.active').dataset.period;
  let startDate = new Date(0); // very early date
  let endDate = new Date(8640000000000000); // very late date
  
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  if (period === 'current') {
    startDate = new Date(year, month, 1);
    endDate = new Date(year, month + 1, 0);
  } else if (period === 'last') {
    startDate = new Date(year, month - 1, 1);
    endDate = new Date(year, month, 0);
  } else if (period === '3months') {
    startDate = new Date(year, month - 2, 1);
    endDate = new Date(year, month + 1, 0);
  } else if (period === 'custom') {
    if (!pdfFrom.value || !pdfTo.value) {
      alert("Please select both start and end dates.");
      return;
    }
    startDate = new Date(pdfFrom.value);
    endDate = new Date(pdfTo.value);
  }

  // Set times to cover full days
  startDate.setHours(0, 0, 0, 0);
  endDate.setHours(23, 59, 59, 999);

  // Filter expenses
  const items = expenses.filter(e => {
    const d = new Date(e.date);
    return d >= startDate && d <= endDate;
  }).sort((a,b) => b.date.localeCompare(a.date));

  if (!items.length) {
    alert("No transactions found in this period.");
    return;
  }

  generatePDF(items, startDate, endDate);
  pdfModal.hidden = true;
});

function generatePDF(items, startDate, endDate) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  
  const total = items.reduce((s, e) => s + e.amount, 0);
  
  const startStr = startDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const endStr = endDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  
  // Header
  doc.setFontSize(22);
  doc.setTextColor(139, 92, 246); // Brand color
  doc.text("TRACK", 14, 22);
  
  doc.setFontSize(14);
  doc.setTextColor(60, 60, 60);
  doc.text("House Expenses Report", 14, 32);
  
  const safeFormatINR = (amt) => formatINR(amt).replace('₹', 'Rs. ');

  doc.setFontSize(10);
  doc.setTextColor(100, 100, 100);
  doc.text(`Period: ${startStr} - ${endStr}`, 14, 40);
  doc.text(`Total Spent: ${safeFormatINR(total)}`, 14, 46);
  doc.text(`Generated: ${new Date().toLocaleDateString('en-IN')}`, 14, 52);

  // Table
  const tableData = items.map(e => [
    e.date,
    CATEGORIES[e.category]?.label || e.category,
    e.note || '-',
    safeFormatINR(e.amount)
  ]);

  doc.autoTable({
    startY: 60,
    head: [['Date', 'Category', 'Description', 'Amount']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [139, 92, 246] },
    alternateRowStyles: { fillColor: [248, 249, 250] },
    margin: { top: 60 }
  });

  doc.save(`TRACK_Statement_${startStr.replace(/ /g, '')}_to_${endStr.replace(/ /g, '')}.pdf`);
}

// ── Init ──────────────────────────────────────────────────────
function init() {
  const savedTheme=localStorage.getItem('track_theme'); applyTheme(savedTheme==='light');
  const now=new Date(); setFilter(now.getFullYear(),now.getMonth());
  dateInput.value=todayString(); dateBadge.textContent = now.toLocaleDateString('en-IN', { weekday:'short', day:'numeric', month:'long' });
  renderList(); switchPanel('dashboard');
}
