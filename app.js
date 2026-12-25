/* ==========================================================================
   نظام إدارة مكتب طفايات الحريق
   تطبيق صفحة واحدة، البيانات محفوظة في localStorage على الجهاز.
   ========================================================================== */
'use strict';

const STORAGE_KEY = 'fireOffice.v1';
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EXTINGUISHER_TYPES = ['بودرة جافة ABC', 'ثاني أكسيد الكربون CO2', 'رغوة', 'مياه', 'هالون بديل'];
const SIZES = ['1 كجم', '2 كجم', '4 كجم', '6 كجم', '9 كجم', '12 كجم', '25 كجم', '50 كجم'];
const ORDER_STATUSES = ['جديد', 'جاري التنفيذ', 'تم التسليم'];
const EXPENSE_CATEGORIES = ['شراء بضاعة', 'شحن ونقل', 'إيجار', 'كهرباء ومياه', 'مرتبات', 'صيانة معدات', 'مصاريف إدارية', 'أخرى'];
const INCOME_CATEGORIES = ['بيع طفايات', 'دفعات عملاء', 'مبيعات نقدية', 'تحصيل مستحقات', 'أخرى'];
const UNIT_STATUSES = [
  { value: 'in', label: 'في المخزن', badge: 'in' },
  { value: 'service', label: 'في الصيانة', badge: 'soon' },
  { value: 'out', label: 'خرجت', badge: 'out' },
];
const unitStatusLabel = (status) => (UNIT_STATUSES.find((x) => x.value === status) || UNIT_STATUSES[0]);

/* ---------------------------- أدوات مساعدة ---------------------------- */

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

/** 1250 -> "1,250.00 ج.م" — والسالب بيتقفل في عزل LTR عشان تظهر الإشارة في مكانها */
function money(value) {
  const v = round2(value);
  const text = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
  return v < 0 ? '\u2066\u2212' + text + '\u2069' : text;
}

/** "2026-12-25" -> "25 ديسمبر 2026" */
function formatDate(iso) {
  if (!iso) return '—';
  const d = parseISO(iso);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
}

function parseISO(iso) {
  if (!iso) return null;
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** يضيف شهور على تاريخ ISO ويرجع ISO */
function addMonths(iso, months) {
  const d = parseISO(iso) || new Date();
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
}

function daysBetween(fromISO, toISO) {
  const a = parseISO(fromISO);
  const b = parseISO(toISO);
  if (!a || !b) return 0;
  return Math.round((b - a) / 86400000);
}

const escapeHtml = (str) => String(str == null ? '' : str)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const isThisMonth = (iso) => {
  const d = parseISO(iso);
  const now = new Date();
  return !!d && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
};

/* ---------------------------- البيانات ---------------------------- */

function emptyState() {
  return {
    version: 3,
    customers: [],
    orders: [],
    maintenance: [],
    expenses: [],
    ledger: [],
    units: [],
    isSample: false,
  };
}

/**
 * بيظبط أي بيانات قديمة أو مستوردة على الشكل الجديد:
 * دفعات الطلبات، حركات الداخل والخارج اليدوية، وطفايات المخزن.
 */
function normalizeState(s) {
  if (!Array.isArray(s.ledger)) s.ledger = [];
  if (!Array.isArray(s.units)) s.units = [];
  s.units.forEach((u) => {
    if (!Array.isArray(u.expenses)) u.expenses = [];
    if (!u.status) u.status = 'in';
    u.cost = round2(u.cost);
    u.salePrice = round2(u.salePrice);
  });
  (s.orders || []).forEach((o) => {
    if (!Array.isArray(o.payments)) o.payments = [];
    if (!o.payments.length && num(o.paid) > 0) {
      o.payments.push({ id: uid(), amount: round2(o.paid), date: o.date || todayISO(), note: 'دفعة قديمة' });
    }
    o.paid = round2(o.payments.reduce((t, p) => t + num(p.amount), 0));
  });
  return s;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeState(Object.assign(emptyState(), parsed));
  } catch (err) {
    console.error('تعذر قراءة البيانات المحفوظة', err);
    return null;
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('تعذر حفظ البيانات', err);
    toast('مش قادر أحفظ البيانات على الجهاز', true);
  }
}

/** بيانات تجريبية عشان النظام ميبقاش فاضي */
function sampleState() {
  const s = emptyState();
  s.isSample = true;
  const c = (name, phone, address, notes) => {
    const row = { id: uid(), name, phone, address, notes };
    s.customers.push(row);
    return row.id;
  };
  const c1 = c('شركة النيل للمقاولات', '01001234567', 'مدينة نصر - القاهرة', 'بتاخد صيانة دورية كل سنة للفرع الرئيسي');
  const c2 = c('مطعم البركة', '01122334455', 'المعادي - القاهرة', 'الطلب دايمًا مستعجل');
  const c3 = c('مصنع الأمل للبلاستيك', '01233445566', 'العاشر من رمضان', 'مسؤول السلامة: أ. سامي');
  const c4 = c('عمارة ١٢ - شارع الجلاء', '01555667788', 'الزقازيق - الشرقية', '');

  const order = (customerId, item, qty, unitPrice, paid, date, status) => {
    const row = { id: uid(), customerId, item, qty, unitPrice, paid: round2(paid), date, status, payments: [] };
    if (num(paid) > 0) row.payments.push({ id: uid(), amount: round2(paid), date, note: 'دفعة مقدمة' });
    s.orders.push(row);
    return row;
  };
  order(c1, 'بودرة جافة ABC — 6 كجم', 12, 320, 2500, addMonths(todayISO(), 0), 'جاري التنفيذ');
  order(c2, 'ثاني أكسيد الكربون CO2 — 5 كجم', 3, 750, 2250, addMonths(todayISO(), 0), 'تم التسليم');
  order(c3, 'بودرة جافة ABC — 25 كجم', 6, 1100, 3000, addMonths(todayISO(), -1), 'تم التسليم');
  order(c4, 'رغوة — 9 لتر', 4, 480, 0, todayISO(), 'جديد');

  const maintenance = (customerId, serial, type, lastService, nextDue) => {
    s.maintenance.push({ id: uid(), customerId, serial, type, lastService, nextDue });
  };
  maintenance(c1, 'FE-2021-0457', 'بودرة جافة ABC — 6 كجم', addMonths(todayISO(), -11), addMonths(todayISO(), 1));
  maintenance(c2, 'FE-2020-0912', 'ثاني أكسيد الكربون CO2 — 5 كجم', addMonths(todayISO(), -14), addMonths(todayISO(), -2));
  maintenance(c3, 'FE-2019-1180', 'بودرة جافة ABC — 25 كجم', addMonths(todayISO(), -6), addMonths(todayISO(), 6));
  maintenance(c4, 'FE-2022-0043', 'رغوة — 9 لتر', addMonths(todayISO(), -13), addMonths(todayISO(), -1));

  const expense = (date, description, amount, category) => {
    s.expenses.push({ id: uid(), date, description, amount, category });
  };
  expense(addMonths(todayISO(), 0), 'شراء عدد ومهمات من المورد', 4200, 'شراء بضاعة');
  expense(addMonths(todayISO(), 0), 'نقل الطلبيات للعملاء', 350, 'شحن ونقل');
  expense(addMonths(todayISO(), -1), 'إيجار المخزن', 3000, 'إيجار');
  expense(addMonths(todayISO(), -1), 'فاتورة كهرباء', 480, 'كهرباء ومياه');

  const entry = (type, date, description, amount, category) => {
    s.ledger.push({ id: uid(), type, date, description, amount: round2(amount), category });
  };
  entry('in', todayISO(), 'تحصيل نقدي من عميل (مش مرتبط بطلب)', 500, 'تحصيل مستحقات');
  entry('out', todayISO(), 'بنزين ومواصلات للورشة', 120, 'أخرى');
  entry('out', addMonths(todayISO(), -1), 'صيانة ماكينة التعبئة', 250, 'صيانة معدات');

  const unit = (serial, type, supplier, cost, inDate, status, extra) => {
    s.units.push(Object.assign({
      id: uid(), serial, type, supplier, cost: round2(cost), inDate, status,
      expenses: [], customerId: '', outDate: '', salePrice: 0, orderId: '',
    }, extra || {}));
  };
  unit('FE-2024-0112', 'بودرة جافة ABC — 6 كجم', 'مصنع السلام للطفايات', 820, addMonths(todayISO(), -3), 'in', {
    expenses: [{ id: uid(), date: addMonths(todayISO(), -1), description: 'تعبئة', amount: 60 }],
  });
  unit('FE-2023-0788', 'ثاني أكسيد الكربون CO2 — 5 كجم', 'الشركة المصرية لمعدات الأمان', 1450, addMonths(todayISO(), -6), 'out', {
    customerId: c2,
    outDate: addMonths(todayISO(), -1),
    salePrice: 2100,
    expenses: [
      { id: uid(), date: addMonths(todayISO(), -2), description: 'تعبئة', amount: 80 },
      { id: uid(), date: addMonths(todayISO(), -2), description: 'صمام', amount: 150 },
    ],
  });
  unit('FE-2024-0205', 'بودرة جافة ABC — 25 كجم', 'مصنع السلام للطفايات', 2600, addMonths(todayISO(), -2), 'in');
  unit('FE-2022-0561', 'رغوة — 9 لتر', 'الشركة المصرية لمعدات الأمان', 900, addMonths(todayISO(), -10), 'service', {
    expenses: [{ id: uid(), date: addMonths(todayISO(), -1), description: 'قطع غيار', amount: 120 }],
  });

  return s;
}

let state = normalizeState(loadState() || sampleState());

/* ---------------------------- حسابات ---------------------------- */

const customerById = (id) => state.customers.find((c) => c.id === id);
const customerName = (id) => (customerById(id) || {}).name || 'عميل محذوف';

const orderTotal = (o) => round2(num(o.qty) * num(o.unitPrice));
/** المدفوع بيتحسب من الدفعات نفسها عشان ميتعارضش مع الداخل والخارج */
const orderPaid = (o) => round2((o.payments || []).reduce((t, p) => t + num(p.amount), 0));
const orderRemaining = (o) => round2(orderTotal(o) - orderPaid(o));

function maintenanceStatus(m) {
  const days = daysBetween(todayISO(), m.nextDue);
  if (days < 0) return { key: 'overdue', label: `متأخرة ${Math.abs(days)} يوم` };
  if (days <= 30) return { key: 'soon', label: days === 0 ? 'مستحقة النهاردة' : `بعد ${days} يوم` };
  return { key: 'ok', label: 'مجدولة' };
}

function stats() {
  const rows = ledgerEntries();
  // مبيعات الطلبات + بيع الطفايات بره الطلبات (اللي جوه طلب بتتحسب في الطلب نفسه)
  const orderSales = round2(state.orders.reduce((sum, o) => sum + orderTotal(o), 0));
  const unitRevenue = round2(rows.filter((e) => e.kind === 'unit-sale').reduce((t, e) => t + e.amount, 0));
  const unitCost = round2(rows
    .filter((e) => e.kind === 'unit-purchase' || e.kind === 'unit-expense')
    .reduce((t, e) => t + e.amount, 0));
  const sales = round2(orderSales + unitRevenue);
  const collected = state.orders.reduce((sum, o) => sum + orderPaid(o), 0);
  const unpaid = state.orders.reduce((sum, o) => sum + Math.max(0, orderRemaining(o)), 0);
  const expenses = round2(state.expenses.reduce((sum, e) => sum + num(e.amount), 0) + unitCost);
  const monthOrders = state.orders.filter((o) => isThisMonth(o.date)).length;
  const monthSales = state.orders.filter((o) => isThisMonth(o.date)).reduce((sum, o) => sum + orderTotal(o), 0);
  const dueSoon = state.maintenance.filter((m) => daysBetween(todayISO(), m.nextDue) <= 30).length;
  const cashIn = round2(rows.filter((e) => e.type === 'in').reduce((t, e) => t + e.amount, 0));
  const cashOut = round2(rows.filter((e) => e.type === 'out').reduce((t, e) => t + e.amount, 0));
  return {
    cashIn,
    cashOut,
    cashNet: round2(cashIn - cashOut),
    customers: state.customers.length,
    monthOrders,
    sales,
    orderSales,
    unitRevenue,
    unitCost,
    monthSales,
    collected,
    unpaid,
    expenses,
    net: round2(sales - expenses),
    dueSoon,
  };
}

/* ---------------------------- واجهة: لوحة التحكم ---------------------------- */

function renderDashboard() {
  const s = stats();
  const kpis = [
    { label: 'عدد العملاء', value: s.customers, cls: '' },
    { label: 'طلبات الشهر', value: s.monthOrders, cls: '', hint: `مبيعات الشهر ${money(s.monthSales)}` },
    { label: 'إجمالي المبيعات', value: money(s.sales), cls: 'accent', hint: `طلبات ${money(s.orderSales)} · طفايات ${money(s.unitRevenue)}` },
    { label: 'مستحقات غير مدفوعة', value: money(s.unpaid), cls: s.unpaid > 0 ? 'bad' : 'good' },
    { label: 'إجمالي المصروفات', value: money(s.expenses), cls: '', hint: `منها ${money(s.unitCost)} على الطفايات` },
    { label: 'صافي الربح (مبيعات − مصروفات)', value: money(s.net), cls: s.net >= 0 ? 'good' : 'bad' },
    { label: 'صافي الكاش (داخل − خارج)', value: money(s.cashNet), cls: s.cashNet >= 0 ? 'good' : 'bad', hint: `داخل ${money(s.cashIn)} · خارج ${money(s.cashOut)}` },
    { label: 'صيانة خلال ٣٠ يوم', value: s.dueSoon, cls: s.dueSoon > 0 ? 'bad' : 'good' },
  ];
  $('#kpis').innerHTML = kpis.map((k) => `
    <div class="kpi ${k.cls}">
      <div class="label">${k.label}</div>
      <div class="value">${typeof k.value === 'number' ? k.value : escapeHtml(k.value)}</div>
      ${k.hint ? `<div class="label" style="margin-top:2px">${escapeHtml(k.hint)}</div>` : ''}
    </div>`).join('');

  const due = state.maintenance
    .slice()
    .sort((a, b) => String(a.nextDue).localeCompare(String(b.nextDue)))
    .slice(0, 5);
  $('#dash-maintenance').innerHTML = due.length ? due.map((m) => {
    const st = maintenanceStatus(m);
    return `<div class="list-item">
      <div>
        <div class="title">${escapeHtml(customerName(m.customerId))}</div>
        <div class="sub">${escapeHtml(m.serial)} · ${formatDate(m.nextDue)}</div>
      </div>
      <span class="badge ${st.key}">${escapeHtml(st.label)}</span>
    </div>`;
  }).join('') : '<p class="empty">مفيش صيانة مسجلة.</p>';

  const recent = state.orders.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
  $('#dash-orders').innerHTML = recent.length ? recent.map((o) => `
    <div class="list-item">
      <div>
        <div class="title">${escapeHtml(customerName(o.customerId))}</div>
        <div class="sub">${escapeHtml(o.item)} · ${formatDate(o.date)}</div>
      </div>
      <div class="num strong">${money(orderTotal(o))}</div>
    </div>`).join('') : '<p class="empty">مفيش طلبات.</p>';

  $('#sample-banner').hidden = !state.isSample;
}

/* ---------------------------- واجهة: العملاء ---------------------------- */

function renderCustomers() {
  const term = $('#customer-search').value.trim().toLowerCase();
  const rows = state.customers.filter((c) => !term ||
    [c.name, c.phone, c.address, c.notes].some((v) => String(v || '').toLowerCase().includes(term)));

  const tbody = $('#customers-table tbody');
  tbody.innerHTML = rows.map((c) => `
    <tr>
      <td data-label="الاسم" class="strong">${escapeHtml(c.name)}</td>
      <td data-label="التليفون" class="num"><a href="tel:${escapeHtml(c.phone)}" dir="ltr">${escapeHtml(c.phone || '—')}</a></td>
      <td data-label="العنوان">${escapeHtml(c.address || '—')}</td>
      <td data-label="ملاحظات" class="dim">${escapeHtml(c.notes || '—')}</td>
      <td data-label="">
        <div class="row-actions">
          <button class="btn small" data-action="edit-customer" data-id="${c.id}" type="button">تعديل</button>
          <button class="btn small danger" data-action="delete-customer" data-id="${c.id}" type="button">حذف</button>
        </div>
      </td>
    </tr>`).join('');

  $('#view-customers .empty').hidden = rows.length > 0;
  $('#customers-table').hidden = rows.length === 0;
}

/* ---------------------------- واجهة: الطلبات ---------------------------- */

const statusClass = (s) => (s === 'تم التسليم' ? 'done' : s === 'جاري التنفيذ' ? 'progress' : 'new');

function renderOrders() {
  const filter = $('#order-filter').value;
  const rows = state.orders
    .filter((o) => !filter || o.status === filter)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const tbody = $('#orders-table tbody');
  tbody.innerHTML = rows.map((o) => {
    const total = orderTotal(o);
    const paid = orderPaid(o);
    const remaining = orderRemaining(o);
    return `
    <tr>
      <td data-label="التاريخ" class="num">${formatDate(o.date)}</td>
      <td data-label="العميل" class="strong">${escapeHtml(customerName(o.customerId))}</td>
      <td data-label="الصنف">${escapeHtml(o.item)}</td>
      <td data-label="الكمية" class="num">${num(o.qty)}</td>
      <td data-label="سعر الوحدة" class="num">${money(o.unitPrice)}</td>
      <td data-label="الإجمالي" class="num strong">${money(total)}</td>
      <td data-label="المدفوع" class="num">${money(paid)}</td>
      <td data-label="المتبقي" class="num ${remaining > 0 ? 'strong' : 'dim'}">${money(remaining)}</td>
      <td data-label="الحالة"><span class="badge ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
      <td data-label="">
        <div class="row-actions">
          <button class="btn small" data-action="add-payment" data-id="${o.id}" type="button">دفعة</button>
          <button class="btn small" data-action="edit-order" data-id="${o.id}" type="button">تعديل</button>
          <button class="btn small danger" data-action="delete-order" data-id="${o.id}" type="button">حذف</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  $('#view-orders .empty').hidden = rows.length > 0;
  $('#orders-table').hidden = rows.length === 0;
}

/* ---------------------------- واجهة: الصيانة ---------------------------- */

function renderMaintenance() {
  // الأقرب والأكثر تأخرًا الأول
  const rows = state.maintenance.slice().sort((a, b) => String(a.nextDue).localeCompare(String(b.nextDue)));
  const tbody = $('#maintenance-table tbody');
  tbody.innerHTML = rows.map((m) => {
    const st = maintenanceStatus(m);
    return `
    <tr>
      <td data-label="العميل" class="strong">${escapeHtml(customerName(m.customerId))}</td>
      <td data-label="السيريال" class="num" dir="ltr">${escapeHtml(m.serial)}</td>
      <td data-label="النوع">${escapeHtml(m.type)}</td>
      <td data-label="آخر صيانة" class="num">${formatDate(m.lastService)}</td>
      <td data-label="الصيانة الجاية" class="num strong">${formatDate(m.nextDue)}</td>
      <td data-label="الحالة"><span class="badge ${st.key}">${escapeHtml(st.label)}</span></td>
      <td data-label="">
        <div class="row-actions">
          <button class="btn small" data-action="service-done" data-id="${m.id}" type="button">تمت الصيانة</button>
          <button class="btn small" data-action="edit-maintenance" data-id="${m.id}" type="button">تعديل</button>
          <button class="btn small danger" data-action="delete-maintenance" data-id="${m.id}" type="button">حذف</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  const overdue = rows.filter((m) => maintenanceStatus(m).key === 'overdue').length;
  const soon = rows.filter((m) => maintenanceStatus(m).key === 'soon').length;
  $('#maintenance-hint').textContent = rows.length
    ? `مرتبة بالأقرب أولًا · متأخرة: ${overdue} · خلال ٣٠ يوم: ${soon}`
    : '';

  $('#view-maintenance .empty').hidden = rows.length > 0;
  $('#maintenance-table').hidden = rows.length === 0;
}

/* ---------------------------- واجهة: المصروفات ---------------------------- */

function renderExpenses() {
  const rows = state.expenses.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const tbody = $('#expenses-table tbody');
  tbody.innerHTML = rows.map((e) => `
    <tr>
      <td data-label="التاريخ" class="num">${formatDate(e.date)}</td>
      <td data-label="الوصف">${escapeHtml(e.description)}</td>
      <td data-label="النوع"><span class="badge new">${escapeHtml(e.category)}</span></td>
      <td data-label="المبلغ" class="num strong">${money(e.amount)}</td>
      <td data-label="">
        <div class="row-actions">
          <button class="btn small" data-action="edit-expense" data-id="${e.id}" type="button">تعديل</button>
          <button class="btn small danger" data-action="delete-expense" data-id="${e.id}" type="button">حذف</button>
        </div>
      </td>
    </tr>`).join('');

  const total = state.expenses.reduce((sum, e) => sum + num(e.amount), 0);
  const monthTotal = state.expenses.filter((e) => isThisMonth(e.date)).reduce((sum, e) => sum + num(e.amount), 0);
  $('#expenses-total').textContent = rows.length ? `إجمالي ${money(total)} · الشهر ده ${money(monthTotal)}` : '';

  $('#view-expenses .empty').hidden = rows.length > 0;
  $('#expenses-table').hidden = rows.length === 0;
}

/* ---------------------------- الداخل والخارج ---------------------------- */

const SOURCE_LABEL = {
  'order-payment': 'من الطلبات',
  expense: 'من المصروفات',
  manual: 'حركة يدوية',
  'unit-purchase': 'من الطفايات',
  'unit-expense': 'من الطفايات',
  'unit-sale': 'من الطفايات',
};

/** كل حركة فلوس في النظام من مصدرها الأصلي، من غير أي تكرار */
function ledgerEntries() {
  const rows = [];
  state.orders.forEach((o) => {
    (o.payments || []).forEach((p) => {
      if (num(p.amount) <= 0) return;
      rows.push({
        id: p.id,
        kind: 'order-payment',
        type: 'in',
        date: p.date || o.date,
        amount: round2(p.amount),
        description: `دفعة على طلب — ${customerName(o.customerId)}`,
        detail: o.item,
        category: 'دفعات طلبات',
        orderId: o.id,
      });
    });
  });
  state.expenses.forEach((e) => {
    if (num(e.amount) <= 0) return;
    rows.push({
      id: e.id, kind: 'expense', type: 'out', date: e.date,
      amount: round2(e.amount), description: e.description, category: e.category, expenseId: e.id,
    });
  });
  state.units.forEach((u) => {
    const label = `${u.type} — ${u.serial}`;
    if (num(u.cost) > 0 && u.inDate) {
      rows.push({
        id: `${u.id}:cost`, kind: 'unit-purchase', type: 'out', date: u.inDate,
        amount: round2(u.cost), description: `شراء طفاية — ${label}`,
        detail: u.supplier || '', category: 'شراء بضاعة', unitId: u.id,
      });
    }
    (u.expenses || []).forEach((e) => {
      if (num(e.amount) <= 0) return;
      rows.push({
        id: `${u.id}:${e.id}`, kind: 'unit-expense', type: 'out', date: e.date,
        amount: round2(e.amount), description: `${e.description} — ${label}`,
        category: 'صيانة طفايات', unitId: u.id, unitExpenseId: e.id,
      });
    });
    if (u.status === 'out' && num(u.salePrice) > 0 && !u.orderId) {
      rows.push({
        id: `${u.id}:sale`, kind: 'unit-sale', type: 'in', date: u.outDate || u.inDate,
        amount: round2(u.salePrice), description: `بيع طفاية — ${label}`,
        detail: customerName(u.customerId), category: 'بيع طفايات', unitId: u.id,
      });
    }
  });
  (state.ledger || []).forEach((m) => {
    if (num(m.amount) <= 0) return;
    rows.push({
      id: m.id, kind: 'manual', type: m.type === 'out' ? 'out' : 'in', date: m.date,
      amount: round2(m.amount), description: m.description, category: m.category || '', entryId: m.id,
    });
  });
  return rows;
}

let ledgerRange = 'month';

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function currentRange() {
  const today = parseISO(todayISO());
  if (ledgerRange === 'week') {
    // الأسبوع بيبدأ السبت
    const start = new Date(today);
    start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
    return { from: isoOf(start), to: todayISO() };
  }
  if (ledgerRange === 'custom') {
    const defFrom = isoOf(new Date(today.getFullYear(), today.getMonth(), 1));
    const fromEl = $('#ledger-from');
    const toEl = $('#ledger-to');
    const from = (fromEl && fromEl.value) || defFrom;
    const to = (toEl && toEl.value) || todayISO();
    return from <= to ? { from, to } : { from: to, to: from };
  }
  return {
    from: isoOf(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: isoOf(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
  };
}

const sumType = (rows, type) => round2(rows.filter((r) => r.type === type).reduce((t, r) => t + r.amount, 0));

function entryHtml(e) {
  const isIn = e.type === 'in';
  return `<div class="entry">
    <div class="entry-main">
      <div class="entry-desc">${escapeHtml(e.description)}</div>
      <div class="entry-meta">
        <span class="badge ${isIn ? 'in' : 'out'}">${isIn ? 'داخل' : 'خارج'}</span>
        ${e.category ? `<span class="badge new">${escapeHtml(e.category)}</span>` : ''}
        ${e.detail ? `<span class="muted small">${escapeHtml(e.detail)}</span>` : ''}
        <span class="muted small">· ${SOURCE_LABEL[e.kind] || ''}</span>
      </div>
    </div>
    <div class="entry-amount ${e.type}">${isIn ? '+' : '−'}${money(e.amount)}</div>
    <div class="row-actions">
      <button class="btn small" data-action="edit-entry" data-kind="${e.kind}" data-id="${e.id}" type="button">تعديل</button>
      <button class="btn small danger" data-action="delete-entry" data-kind="${e.kind}" data-id="${e.id}" type="button">حذف</button>
    </div>
  </div>`;
}

function renderLedger() {
  const rows = ledgerEntries();
  const today = todayISO();
  const todays = rows.filter((e) => e.date === today);
  const tIn = sumType(todays, 'in');
  const tOut = sumType(todays, 'out');
  const tNet = round2(tIn - tOut);

  const card = (label, value, cls, note) => `<div class="kpi ${cls}">
      <div class="label">${label}</div>
      <div class="value">${money(value)}</div>
      ${note ? `<div class="label">${note}</div>` : ''}
    </div>`;
  $('#ledger-today').innerHTML = card('الداخل النهاردة', tIn, 'good', `${todays.filter((e) => e.type === 'in').length} حركة`)
    + card('الخارج النهاردة', tOut, 'bad', `${todays.filter((e) => e.type === 'out').length} حركة`)
    + card('الصافي النهاردة', tNet, tNet >= 0 ? 'good' : 'bad', tNet >= 0 ? 'كسبان' : 'خسران');

  const range = currentRange();
  const inRange = rows.filter((e) => e.date >= range.from && e.date <= range.to);
  const rIn = sumType(inRange, 'in');
  const rOut = sumType(inRange, 'out');
  const rNet = round2(rIn - rOut);
  const dayCount = new Set(inRange.map((e) => e.date)).size;
  $('#ledger-summary').innerHTML = `
    <div class="sum-item"><span class="label">داخل الفترة</span><span class="val in">${money(rIn)}</span></div>
    <div class="sum-item"><span class="label">خارج الفترة</span><span class="val out">${money(rOut)}</span></div>
    <div class="sum-item"><span class="label">الصافي</span><span class="val ${rNet >= 0 ? 'good' : 'bad'}">${money(rNet)}</span></div>
    <div class="sum-note muted small">${formatDate(range.from)} — ${formatDate(range.to)} · ${inRange.length} حركة في ${dayCount} يوم</div>`;

  const byDate = new Map();
  inRange.forEach((e) => {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  });
  const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
  $('#ledger-days').innerHTML = dates.length ? dates.map((date) => {
    const dayRows = byDate.get(date).slice().sort((a, b) => a.type.localeCompare(b.type));
    const dIn = sumType(dayRows, 'in');
    const dOut = sumType(dayRows, 'out');
    const dNet = round2(dIn - dOut);
    return `<details class="day"${date === today ? ' open' : ''}>
      <summary>
        <div class="day-head">
          <div class="day-date">${formatDate(date)}${date === today ? ' <span class="badge new">النهاردة</span>' : ''}</div>
          <div class="muted small">${dayRows.length} حركة · داخل ${money(dIn)} · خارج ${money(dOut)}</div>
        </div>
        <div class="day-net ${dNet >= 0 ? 'good' : 'bad'}">${money(dNet)}</div>
      </summary>
      <div class="day-body">${dayRows.map(entryHtml).join('')}</div>
    </details>`;
  }).join('') : '<p class="empty card">مفيش حركات في الفترة دي.</p>';
}

/* ---------------------------- الطفايات ---------------------------- */

const unitExpensesTotal = (u) => round2((u.expenses || []).reduce((t, e) => t + num(e.amount), 0));
const unitCostTotal = (u) => round2(num(u.cost) + unitExpensesTotal(u));
const unitProfit = (u) => (u.status === 'out' ? round2(num(u.salePrice) - unitCostTotal(u)) : null);

let unitFilter = 'all';

function unitCard(u) {
  const st = unitStatusLabel(u.status);
  const exp = u.expenses || [];
  const profit = unitProfit(u);
  const rows = [
    ['المورد', u.supplier || '—'],
    ['تاريخ الدخول', formatDate(u.inDate)],
    ['سعر الشراء', money(u.cost)],
    ['مصروفاتها', exp.length ? money(unitExpensesTotal(u)) : '—'],
  ];
  if (u.status === 'out') {
    rows.push(['العميل', customerName(u.customerId)]);
    rows.push(['تاريخ الخروج', formatDate(u.outDate)]);
    rows.push(['سعر البيع', money(u.salePrice)]);
    rows.push(['الفلوس بتتسجل', u.orderId ? 'من دفعات الطلب' : 'حركة «داخل»']);
  }

  return `<div class="unit-card">
    <div class="unit-head">
      <div class="unit-id">
        <div class="unit-serial" dir="ltr">${escapeHtml(u.serial)}</div>
        <div class="unit-type">${escapeHtml(u.type)}</div>
      </div>
      <div class="unit-money">
        <span class="badge ${st.badge}">${st.label}</span>
        ${profit == null
          ? `<div class="muted small">التكلفة ${money(unitCostTotal(u))}</div>`
          : `<div class="unit-profit ${profit >= 0 ? 'good' : 'bad'}">${profit >= 0 ? '+' : '−'}${money(Math.abs(profit))}</div><div class="muted small">الربح</div>`}
      </div>
    </div>
    <dl class="unit-grid">${rows.map((r) => `<div><dt>${escapeHtml(r[0])}</dt><dd>${escapeHtml(r[1])}</dd></div>`).join('')}</dl>
    ${exp.length ? `<details class="unit-exp">
      <summary>مصروفاتها (${exp.length}) — ${money(unitExpensesTotal(u))}</summary>
      <div class="unit-exp-body">${exp.map((e) => `<div class="entry">
        <div class="entry-main">
          <div class="entry-desc">${escapeHtml(e.description)}</div>
          <div class="entry-meta muted small">${formatDate(e.date)}</div>
        </div>
        <div class="entry-amount out">−${money(e.amount)}</div>
        <div class="row-actions">
          <button class="btn small" data-action="edit-unit-expense" data-id="${e.id}" data-unit="${u.id}" type="button">تعديل</button>
          <button class="btn small danger" data-action="delete-unit-expense" data-id="${e.id}" data-unit="${u.id}" type="button">حذف</button>
        </div>
      </div>`).join('')}</div>
    </details>` : ''}
    <div class="unit-actions">
      <button class="btn small" data-action="add-unit-expense" data-id="${u.id}" type="button">+ مصروف</button>
      ${u.status === 'out'
        ? `<button class="btn small" data-action="unit-return" data-id="${u.id}" type="button">رجوع للمخزن</button>`
        : `<button class="btn small primary" data-action="unit-out" data-id="${u.id}" type="button">تسجيل خروج</button>`}
      ${u.status === 'in' ? `<button class="btn small" data-action="unit-service" data-id="${u.id}" type="button">للصيانة</button>` : ''}
      ${u.status === 'service' ? `<button class="btn small" data-action="unit-stock" data-id="${u.id}" type="button">خلصت الصيانة</button>` : ''}
      <button class="btn small" data-action="edit-unit" data-id="${u.id}" type="button">تعديل</button>
      <button class="btn small danger" data-action="delete-unit" data-id="${u.id}" type="button">حذف</button>
    </div>
  </div>`;
}

function renderUnits() {
  const term = ($('#unit-search').value || '').trim().toLowerCase();
  const rows = state.units
    .filter((u) => unitFilter === 'all' || u.status === unitFilter)
    .filter((u) => !term || [
      u.serial,
      u.type,
      u.supplier,
      u.status === 'out' ? customerName(u.customerId) : '',
      (u.expenses || []).map((e) => e.description).join(' '),
    ].some((v) => String(v || '').toLowerCase().includes(term)))
    .slice()
    .sort((a, b) => {
      const rank = (u) => (u.status === 'out' ? 2 : u.status === 'service' ? 1 : 0);
      return rank(a) - rank(b) || String(b.inDate || '').localeCompare(String(a.inDate || ''));
    });

  const inStock = state.units.filter((u) => u.status === 'in');
  const inService = state.units.filter((u) => u.status === 'service');
  const sold = state.units.filter((u) => u.status === 'out');
  const stockValue = round2(inStock.concat(inService).reduce((t, u) => t + unitCostTotal(u), 0));
  const soldValue = round2(sold.reduce((t, u) => t + num(u.salePrice), 0));
  const soldProfit = round2(sold.reduce((t, u) => t + (unitProfit(u) || 0), 0));
  const expTotal = round2(state.units.reduce((t, u) => t + unitExpensesTotal(u), 0));

  $('#units-totals').innerHTML = `
    <div class="kpi"><div class="label">في المخزن</div><div class="value">${inStock.length}</div><div class="label">تكلفتها ${money(stockValue)}</div></div>
    <div class="kpi"><div class="label">في الصيانة</div><div class="value">${inService.length}</div></div>
    <div class="kpi"><div class="label">خرجت (اتباعت)</div><div class="value">${sold.length}</div><div class="label">بقيمة ${money(soldValue)}</div></div>
    <div class="kpi ${soldProfit >= 0 ? 'good' : 'bad'}"><div class="label">أرباح المباع</div><div class="value">${money(soldProfit)}</div><div class="label">بعد الشراء والمصروفات</div></div>`;

  $('#units-list').innerHTML = rows.length
    ? rows.map(unitCard).join('')
    : '<p class="empty card">مفيش طفايات مطابقة.</p>';

  $('#units-hint').textContent = `إجمالي ${state.units.length} طفاية · مصروفاتها ${money(expTotal)}`;
}

/* ---------------------------- النوافذ والنماذج ---------------------------- */

let toastTimer = null;
function toast(message, isError) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('error', !!isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function openModal(selector) {
  $(selector).hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeModal(selector) {
  $(selector).hidden = true;
  document.body.style.overflow = '';
}

function fieldHtml(f, values) {
  const id = 'f-' + f.name;
  const val = values && values[f.name] != null ? values[f.name] : (f.value != null ? f.value : '');
  let control;

  if (f.type === 'select') {
    const opts = (f.options || []).map((o) => {
      const value = typeof o === 'object' ? o.value : o;
      const label = typeof o === 'object' ? o.label : o;
      return `<option value="${escapeHtml(value)}"${String(value) === String(val) ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');
    control = `<select id="${id}" name="${f.name}">${f.placeholder ? `<option value="">${escapeHtml(f.placeholder)}</option>` : ''}${opts}</select>`;
  } else if (f.type === 'textarea') {
    control = `<textarea id="${id}" name="${f.name}" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(val)}</textarea>`;
  } else {
    const inputType = f.type || 'text';
    const attrs = [
      `type="${inputType}"`,
      `id="${id}"`,
      `name="${f.name}"`,
      `value="${escapeHtml(val)}"`,
      f.placeholder ? `placeholder="${escapeHtml(f.placeholder)}"` : '',
      f.step ? `step="${f.step}"` : '',
      f.min != null ? `min="${f.min}"` : '',
      f.list ? `list="${f.list}"` : '',
      f.dir ? `dir="${f.dir}"` : '',
    ].filter(Boolean).join(' ');
    control = `<input ${attrs} />`;
  }

  return `<div class="field">
    <label for="${id}">${escapeHtml(f.label)}${f.required ? ' *' : ''}</label>
    ${control}
    ${f.hint ? `<span class="hint">${escapeHtml(f.hint)}</span>` : ''}
  </div>`;
}

/**
 * يفتح نافذة فيها فورم.
 * onSubmit(values) لو رجّع نص، يظهر كخطأ والفورم يفضل مفتوح.
 */
function openForm({ title, fields, values, submitLabel, onSubmit, afterRender }) {
  $('#modal-title').textContent = title;
  $('#modal-submit').textContent = submitLabel || 'حفظ';
  $('#form-error').hidden = true;

  const datalists = fields.filter((f) => f.datalist).map((f) =>
    `<datalist id="${f.list}">${f.datalist.map((v) => `<option value="${escapeHtml(v)}"></option>`).join('')}</datalist>`).join('');

  $('#form-body').innerHTML = datalists + fields.map((f) => fieldHtml(f, values)).join('');
  openModal('#modal');
  if (typeof afterRender === 'function') afterRender($('#modal-form'));

  const first = $('#form-body input, #form-body select, #form-body textarea');
  if (first && window.innerWidth > 720) first.focus();

  $('#modal-form').onsubmit = (event) => {
    event.preventDefault();
    const data = {};
    fields.forEach((f) => {
      const el = $(`[name="${f.name}"]`, $('#modal-form'));
      data[f.name] = el ? el.value.trim() : '';
    });
    const missing = fields.find((f) => f.required && !data[f.name]);
    if (missing) {
      showFormError(`لازم تدخل: ${missing.label}`);
      return;
    }
    const problem = onSubmit(data);
    if (typeof problem === 'string' && problem) {
      showFormError(problem);
      return;
    }
    closeModal('#modal');
    saveState();
    renderAll();
  };
}

function showFormError(message) {
  const el = $('#form-error');
  el.textContent = message;
  el.hidden = false;
}

/* ---------------------------- نماذج: العملاء ---------------------------- */

function customerFields() {
  return [
    { name: 'name', label: 'اسم العميل', type: 'text', required: true, placeholder: 'مثال: شركة النيل للمقاولات' },
    { name: 'phone', label: 'التليفون', type: 'tel', dir: 'ltr', placeholder: '01xxxxxxxxx' },
    { name: 'address', label: 'العنوان', type: 'text', placeholder: 'المدينة - الشارع' },
    { name: 'notes', label: 'ملاحظات', type: 'textarea', placeholder: 'أي تفاصيل تفيدك بعدين' },
  ];
}

function customerForm(customer) {
  openForm({
    title: customer ? 'تعديل عميل' : 'عميل جديد',
    fields: customerFields(),
    values: customer || {},
    onSubmit: (data) => {
      if (customer) {
        Object.assign(customer, data);
        toast('تم تحديث بيانات العميل');
      } else {
        state.customers.push(Object.assign({ id: uid() }, data));
        toast('تم إضافة العميل');
      }
    },
  });
}

/* ---------------------------- نماذج: الطلبات ---------------------------- */

function customerOptions() {
  return state.customers.map((c) => ({ value: c.id, label: c.name + (c.phone ? ` — ${c.phone}` : '') }));
}

const itemSuggestions = () => EXTINGUISHER_TYPES.flatMap((t) => SIZES.map((s) => `${t} — ${s}`));

function orderForm(order) {
  if (!state.customers.length) {
    toast('ضيف عميل الأول', true);
    setView('customers');
    return;
  }
  const fields = [
    { name: 'customerId', label: 'العميل', type: 'select', required: true, placeholder: 'اختار العميل', options: customerOptions() },
    { name: 'item', label: 'الصنف (النوع والمقاس)', type: 'text', required: true, list: 'items-list', datalist: itemSuggestions(), placeholder: 'بودرة جافة ABC — 6 كجم' },
    { name: 'qty', label: 'الكمية', type: 'number', required: true, min: 1, step: '1', value: 1 },
    { name: 'unitPrice', label: 'سعر الوحدة (ج.م)', type: 'number', required: true, min: 0, step: '0.01' },
  ];
  if (!order) {
    fields.push({
      name: 'paid', label: 'دفعة مقدمة (اختياري)', type: 'number', min: 0, step: '0.01', value: 0,
      hint: 'بتتسجل تلقائي كـ«داخل» في قسم الداخل والخارج بتاريخ الطلب',
    });
  }
  fields.push(
    { name: 'date', label: 'التاريخ', type: 'date', required: true, value: todayISO() },
    { name: 'status', label: 'الحالة', type: 'select', options: ORDER_STATUSES, value: 'جديد' },
  );

  openForm({
    title: order ? 'تعديل طلب' : 'طلب جديد',
    fields,
    values: order || {},
    onSubmit: (data) => {
      const total = round2(num(data.qty) * num(data.unitPrice));
      if (order) {
        if (orderPaid(order) > total + 0.009) {
          return `الطلب عليه دفعات بقيمة ${money(orderPaid(order))} أكبر من الإجمالي الجديد ${money(total)}. عدّل الدفعات الأول.`;
        }
        Object.assign(order, {
          customerId: data.customerId,
          item: data.item,
          qty: num(data.qty),
          unitPrice: round2(data.unitPrice),
          date: data.date,
          status: data.status,
        });
        toast('تم تحديث الطلب');
        return;
      }
      const paid = round2(data.paid);
      if (paid > total) return 'الدفعة المقدمة أكبر من إجمالي الطلب. راجع الأرقام.';
      const row = {
        id: uid(),
        customerId: data.customerId,
        item: data.item,
        qty: num(data.qty),
        unitPrice: round2(data.unitPrice),
        date: data.date,
        status: data.status,
        payments: [],
        paid: 0,
      };
      if (paid > 0) row.payments.push({ id: uid(), amount: paid, date: data.date, note: 'دفعة مقدمة' });
      row.paid = round2(paid);
      state.orders.push(row);
      toast('تم إضافة الطلب');
    },
    afterRender: () => {
      const form = $('#modal-form');
      const summary = document.createElement('div');
      summary.className = 'field';
      summary.innerHTML = '<label>الإجمالي والمتبقي</label><div class="muted small" id="order-summary"></div>';
      form.querySelector('.form-body').appendChild(summary);

      const update = () => {
        const qty = num(form.querySelector('[name="qty"]').value);
        const price = num(form.querySelector('[name="unitPrice"]').value);
        const total = round2(qty * price);
        const paidEl = form.querySelector('[name="paid"]');
        const paid = paidEl ? num(paidEl.value) : (order ? orderPaid(order) : 0);
        $('#order-summary', form).textContent = `الإجمالي ${money(total)} · المدفوع ${money(paid)} · المتبقي ${money(total - paid)}`;
      };
      ['qty', 'unitPrice', 'paid'].forEach((name) => {
        const el = form.querySelector(`[name="${name}"]`);
        if (el) el.addEventListener('input', update);
      });
      if (order) {
        const note = document.createElement('p');
        note.className = 'muted small';
        note.textContent = 'المدفوع بيتسجل من زر «دفعة» في جدول الطلبات، وبيظهر تلقائي في الداخل والخارج.';
        form.querySelector('.form-body').appendChild(note);
      }
      update();
    },
  });
}

/* ---------------------------- دفعات الطلبات ---------------------------- */

function paymentForm(order, payment) {
  const remaining = orderRemaining(order);
  const fields = [
    {
      name: 'amount', label: 'قيمة الدفعة (ج.م)', type: 'number', required: true, min: 0, step: '0.01',
      value: payment ? payment.amount : (remaining > 0 ? remaining : ''),
      hint: `إجمالي الطلب ${money(orderTotal(order))} · المدفوع ${money(orderPaid(order))} · المتبقي ${money(remaining)}`,
    },
    { name: 'date', label: 'تاريخ الدفعة', type: 'date', required: true, value: todayISO() },
    { name: 'note', label: 'ملاحظة (اختياري)', type: 'text', placeholder: 'مثال: دفعة تحت الحساب' },
  ];

  openForm({
    title: payment ? 'تعديل دفعة' : `دفعة على طلب — ${customerName(order.customerId)}`,
    submitLabel: 'حفظ الدفعة',
    fields,
    values: payment || {},
    onSubmit: (data) => {
      const amount = round2(data.amount);
      if (amount <= 0) return 'قيمة الدفعة لازم تكون أكبر من صفر.';
      const others = round2(orderPaid(order) - (payment ? round2(payment.amount) : 0));
      if (others + amount > orderTotal(order) + 0.009) {
        return `مجموع الدفعات هيزيد عن إجمالي الطلب (${money(orderTotal(order))}). راجع الرقم.`;
      }
      if (payment) {
        payment.amount = amount;
        payment.date = data.date;
        payment.note = data.note;
        toast('تم تعديل الدفعة');
      } else {
        order.payments = order.payments || [];
        order.payments.push({ id: uid(), amount, date: data.date, note: data.note });
        toast('اتسجلت الدفعة في الداخل والخارج');
      }
      order.paid = orderPaid(order);
    },
  });
}

/* ---------------------------- نماذج: الصيانة ---------------------------- */

function maintenanceForm(record) {
  if (!state.customers.length) {
    toast('ضيف عميل الأول', true);
    setView('customers');
    return;
  }
  const fields = [
    { name: 'customerId', label: 'العميل', type: 'select', required: true, placeholder: 'اختار العميل', options: customerOptions() },
    { name: 'serial', label: 'سيريال الطفاية', type: 'text', required: true, dir: 'ltr', placeholder: 'FE-2024-0001' },
    { name: 'type', label: 'النوع والمقاس', type: 'text', required: true, list: 'items-list', datalist: itemSuggestions(), placeholder: 'بودرة جافة ABC — 6 كجم' },
    { name: 'lastService', label: 'تاريخ آخر صيانة', type: 'date', required: true, value: todayISO() },
    { name: 'nextDue', label: 'الصيانة الجاية', type: 'date', required: true, hint: 'بتتحسب تلقائي ١٢ شهر من آخر صيانة، وتقدر تغيّرها' },
  ];

  openForm({
    title: record ? 'تعديل صيانة' : 'صيانة جديدة',
    fields,
    values: record || {},
    onSubmit: (data) => {
      if (data.nextDue < data.lastService) return 'تاريخ الصيانة الجاية قبل آخر صيانة. راجع التواريخ.';
      const payload = { customerId: data.customerId, serial: data.serial, type: data.type, lastService: data.lastService, nextDue: data.nextDue };
      if (record) {
        Object.assign(record, payload);
        toast('تم تحديث سجل الصيانة');
      } else {
        state.maintenance.push(Object.assign({ id: uid() }, payload));
        toast('تم إضافة سجل الصيانة');
      }
    },
    afterRender: () => {
      const form = $('#modal-form');
      const last = form.querySelector('[name="lastService"]');
      const next = form.querySelector('[name="nextDue"]');
      let touched = !!record;
      next.addEventListener('input', () => { touched = true; });
      last.addEventListener('change', () => {
        if (!touched && last.value) next.value = addMonths(last.value, 12);
      });
      if (!record && last.value) next.value = addMonths(last.value, 12);
    },
  });
}

/* ---------------------------- نماذج: المصروفات ---------------------------- */

function expenseForm(expense) {
  const fields = [
    { name: 'date', label: 'التاريخ', type: 'date', required: true, value: todayISO() },
    { name: 'description', label: 'الوصف', type: 'text', required: true, placeholder: 'مثال: شراء 20 طفاية من المورد' },
    { name: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true, min: 0, step: '0.01' },
    { name: 'category', label: 'النوع', type: 'select', options: EXPENSE_CATEGORIES, value: EXPENSE_CATEGORIES[0] },
  ];

  openForm({
    title: expense ? 'تعديل مصروف' : 'مصروف جديد',
    fields,
    values: expense || {},
    onSubmit: (data) => {
      const payload = { date: data.date, description: data.description, amount: round2(data.amount), category: data.category };
      if (expense) {
        Object.assign(expense, payload);
        toast('تم تحديث المصروف');
      } else {
        state.expenses.push(Object.assign({ id: uid() }, payload));
        toast('تم إضافة المصروف');
      }
    },
  });
}

/* ---------------------------- نماذج: الداخل والخارج ---------------------------- */

function customerOrdersOptions() {
  return state.orders
    .filter((o) => orderRemaining(o) > 0)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((o) => ({
      value: o.id,
      label: `${customerName(o.customerId)} — ${o.item} — متبقي ${money(orderRemaining(o))}`,
    }));
}

function orderOptions() {
  return state.orders
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((o) => ({
      value: o.id,
      label: `${formatDate(o.date)} — ${customerName(o.customerId)} — ${o.item} — ${money(orderTotal(o))}`,
    }));
}

function ledgerForm(entry) {
  const fields = [
    {
      name: 'type',
      label: 'النوع',
      type: 'select',
      required: true,
      options: [{ value: 'in', label: 'داخل (فلوس دخلت)' }, { value: 'out', label: 'خارج (فلوس خرجت)' }],
      value: 'in',
    },
  ];
  if (!entry) {
    const pending = customerOrdersOptions();
    if (pending.length) {
      fields.push({
        name: 'orderId',
        label: 'مرتبط بطلب (اختياري)',
        type: 'select',
        placeholder: 'بدون ربط — حركة مستقلة',
        options: pending,
        hint: 'لو ربطتها بطلب هتتسجل دفعة على الطلب، والمتبقي عليه هيقل',
      });
    }
  }
  fields.push(
    { name: 'date', label: 'التاريخ', type: 'date', required: true, value: todayISO() },
    { name: 'description', label: 'الوصف', type: 'text', required: true, placeholder: 'مثال: تحصيل من عميل / بنزين' },
    { name: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true, min: 0, step: '0.01' },
    {
      name: 'category', label: 'التصنيف (اختياري)', type: 'text', list: 'cat-list',
      datalist: INCOME_CATEGORIES.concat(EXPENSE_CATEGORIES), placeholder: 'مثال: دفعات عملاء',
    },
  );

  openForm({
    title: entry ? 'تعديل حركة' : 'حركة جديدة',
    fields,
    values: entry || {},
    onSubmit: (data) => {
      const amount = round2(data.amount);
      if (amount <= 0) return 'المبلغ لازم يكون أكبر من صفر.';
      const type = data.type === 'out' ? 'out' : 'in';

      if (!entry && type === 'in' && data.orderId) {
        const order = state.orders.find((o) => o.id === data.orderId);
        if (!order) return 'الطلب مش موجود.';
        if (orderPaid(order) + amount > orderTotal(order) + 0.009) {
          return `مجموع الدفعات هيزيد عن إجمالي الطلب (${money(orderTotal(order))}).`;
        }
        order.payments = order.payments || [];
        order.payments.push({ id: uid(), amount, date: data.date, note: data.description });
        order.paid = orderPaid(order);
        toast('اتسجلت دفعة على الطلب والمتبقي اتحدّث');
        return;
      }

      const payload = {
        type,
        date: data.date,
        description: data.description,
        amount,
        category: data.category,
      };
      if (entry) {
        Object.assign(entry, payload);
        toast('تم تعديل الحركة');
      } else {
        state.ledger.push(Object.assign({ id: uid() }, payload));
        toast('تم تسجيل الحركة');
      }
    },
  });
}

/* ---------------------------- نماذج: الطفايات ---------------------------- */

function unitForm(unit) {
  const fields = [
    { name: 'serial', label: 'سيريال الطفاية', type: 'text', required: true, dir: 'ltr', placeholder: 'FE-2024-0001' },
    { name: 'type', label: 'النوع والمقاس', type: 'text', required: true, list: 'items-list', datalist: itemSuggestions(), placeholder: 'بودرة جافة ABC — 6 كجم' },
    { name: 'supplier', label: 'المورد', type: 'text', placeholder: 'مثال: مصنع السلام للطفايات' },
    { name: 'cost', label: 'سعر الشراء (ج.م)', type: 'number', min: 0, step: '0.01', value: 0, hint: 'بيتسجل تلقائي كـ«خارج» في يوم الدخول' },
    { name: 'inDate', label: 'تاريخ الدخول', type: 'date', required: true, value: todayISO() },
  ];

  openForm({
    title: unit ? 'تعديل طفاية' : 'طفاية جديدة',
    fields,
    values: unit || {},
    onSubmit: (data) => {
      const dup = state.units.find((u) => u.serial === data.serial && u !== unit);
      if (dup) return 'فيه طفاية تانية بنفس السيريال. راجع الرقم.';
      const payload = {
        serial: data.serial,
        type: data.type,
        supplier: data.supplier,
        cost: round2(data.cost),
        inDate: data.inDate,
      };
      if (unit) {
        Object.assign(unit, payload);
        toast('تم تحديث الطفاية');
      } else {
        state.units.push(Object.assign({
          id: uid(),
          status: 'in',
          expenses: [],
          customerId: '',
          outDate: '',
          salePrice: 0,
          orderId: '',
        }, payload));
        toast('تمت إضافة الطفاية للمخزن');
      }
    },
  });
}

function unitExpenseForm(unit, expense) {
  const fields = [
    { name: 'date', label: 'التاريخ', type: 'date', required: true, value: todayISO() },
    { name: 'description', label: 'الوصف', type: 'text', required: true, placeholder: 'تعبئة / صمام / قطع غيار' },
    { name: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true, min: 0, step: '0.01' },
  ];

  openForm({
    title: `${expense ? 'تعديل مصروف' : 'مصروف'} — ${unit.serial}`,
    fields,
    values: expense || {},
    onSubmit: (data) => {
      const amount = round2(data.amount);
      if (amount <= 0) return 'المبلغ لازم يكون أكبر من صفر.';
      const payload = { date: data.date, description: data.description, amount };
      if (expense) {
        Object.assign(expense, payload);
        toast('تم تعديل المصروف');
      } else {
        unit.expenses = unit.expenses || [];
        unit.expenses.push(Object.assign({ id: uid() }, payload));
        toast('اتسجل المصروف على الطفاية وفي الخارج');
      }
    },
  });
}

function unitOutForm(unit) {
  if (!state.customers.length) {
    toast('ضيف عميل الأول', true);
    setView('customers');
    return;
  }
  const fields = [
    { name: 'customerId', label: 'العميل', type: 'select', required: true, placeholder: 'اختار العميل', options: customerOptions() },
    { name: 'outDate', label: 'تاريخ الخروج', type: 'date', required: true, value: unit.outDate || todayISO() },
    {
      name: 'salePrice', label: 'سعر البيع (ج.م)', type: 'number', required: true, min: 0, step: '0.01',
      hint: 'بيتسجل تلقائي كـ«داخل» في يوم الخروج',
    },
  ];
  const orders = orderOptions();
  if (orders.length) {
    fields.push({
      name: 'orderId', label: 'ضمن طلب (اختياري)', type: 'select',
      placeholder: 'بيع مستقل — مش داخل طلب', options: orders,
      hint: 'لو الطفاية جوه طلب، الفلوس بتتسجل من دفعات الطلب ومش بتتحسب مرتين',
    });
  }

  // بنمرر القيم اللي فيها حاجة بس، عشان التاريخ وسعر البيع ياخدوا القيمة الافتراضية لو فاضيين
  const values = {};
  if (unit.customerId) values.customerId = unit.customerId;
  if (unit.outDate) values.outDate = unit.outDate;
  if (num(unit.salePrice) > 0) values.salePrice = unit.salePrice;
  if (unit.orderId) values.orderId = unit.orderId;

  openForm({
    title: `خروج طفاية — ${unit.serial}`,
    submitLabel: 'تسجيل الخروج',
    fields,
    values,
    onSubmit: (data) => {
      const price = round2(data.salePrice);
      if (price <= 0) return 'سعر البيع لازم يكون أكبر من صفر.';
      unit.status = 'out';
      unit.customerId = data.customerId;
      unit.outDate = data.outDate;
      unit.salePrice = price;
      unit.orderId = data.orderId || '';
      toast(unit.orderId ? 'خرجت الطفاية، والفلوس بتتسجل من دفعات الطلب' : 'خرجت الطفاية واتسجل البيع في الداخل');
    },
  });
}

/* ---------------------------- نسخة احتياطية ---------------------------- */

function exportData() {
  const payload = {
    app: 'fire-extinguishers-manager',
    version: 3,
    exportedAt: new Date().toISOString(),
    data: {
      customers: state.customers,
      orders: state.orders,
      maintenance: state.maintenance,
      expenses: state.expenses,
      ledger: state.ledger,
      units: state.units,
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fire-office-backup-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('تم تنزيل النسخة');
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try {
      parsed = JSON.parse(String(reader.result));
    } catch (err) {
      toast('الملف مش JSON صالح', true);
      return;
    }
    const data = parsed && parsed.data ? parsed.data : parsed;
    const ok = data && ['customers', 'orders', 'maintenance', 'expenses'].every((k) => Array.isArray(data[k]));
    const extra = data ? (Array.isArray(data.ledger) ? data.ledger.length : 0) + (Array.isArray(data.units) ? data.units.length : 0) : 0;
    if (!ok) {
      toast('الملف مش نسخة من النظام ده', true);
      return;
    }
    const count = data.customers.length + data.orders.length + data.maintenance.length + data.expenses.length + extra;
    if (!confirm(`هيتم استبدال كل البيانات الحالية بـ ${count} سجل من الملف. تكمل؟`)) return;

    state = normalizeState({
      version: 3,
      isSample: false,
      customers: data.customers,
      orders: data.orders,
      maintenance: data.maintenance,
      expenses: data.expenses,
      ledger: Array.isArray(data.ledger) ? data.ledger : [],
      units: Array.isArray(data.units) ? data.units : [],
    });
    saveState();
    renderAll();
    closeModal('#backup-modal');
    toast('تم استيراد البيانات');
  };
  reader.onerror = () => toast('مش قادر أقرأ الملف', true);
  reader.readAsText(file);
}

/* ---------------------------- التنقل والعرض ---------------------------- */

const VIEWS = ['dashboard', 'ledger', 'customers', 'orders', 'units', 'maintenance', 'expenses'];

function setView(name) {
  if (!VIEWS.includes(name)) return;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  if (name !== 'dashboard') window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAll() {
  renderDashboard();
  renderLedger();
  renderCustomers();
  renderOrders();
  renderUnits();
  renderMaintenance();
  renderExpenses();
}

/* ---------------------------- الأحداث ---------------------------- */

function handleAction(action, id, kind, unitId) {
  switch (action) {
    case 'edit-customer': {
      const row = state.customers.find((c) => c.id === id);
      if (row) customerForm(row);
      break;
    }
    case 'delete-customer': {
      const row = state.customers.find((c) => c.id === id);
      if (!row) break;
      const linked = state.orders.filter((o) => o.customerId === id).length
        + state.maintenance.filter((m) => m.customerId === id).length;
      const msg = linked
        ? `العميل "${row.name}" عليه ${linked} طلب/صيانة. لو مسحته هيفضلوا في النظام باسم "عميل محذوف". تكمل؟`
        : `تمسح العميل "${row.name}"؟`;
      if (!confirm(msg)) break;
      state.customers = state.customers.filter((c) => c.id !== id);
      saveState();
      renderAll();
      toast('تم حذف العميل');
      break;
    }
    case 'edit-order': {
      const row = state.orders.find((o) => o.id === id);
      if (row) orderForm(row);
      break;
    }
    case 'delete-order': {
      if (!confirm('تمسح الطلب ده؟ دفعاته هتتشال من الداخل والخارج كمان.')) break;
      state.orders = state.orders.filter((o) => o.id !== id);
      saveState();
      renderAll();
      toast('تم حذف الطلب');
      break;
    }
    case 'edit-maintenance': {
      const row = state.maintenance.find((m) => m.id === id);
      if (row) maintenanceForm(row);
      break;
    }
    case 'service-done': {
      const row = state.maintenance.find((m) => m.id === id);
      if (!row) break;
      if (!confirm(`تمت صيانة ${row.serial}؟ هيتسجل بتاريخ النهاردة والجاية بعد ١٢ شهر.`)) break;
      row.lastService = todayISO();
      row.nextDue = addMonths(todayISO(), 12);
      saveState();
      renderAll();
      toast('تم تسجيل الصيانة');
      break;
    }
    case 'delete-maintenance': {
      if (!confirm('تمسح سجل الصيانة ده؟')) break;
      state.maintenance = state.maintenance.filter((m) => m.id !== id);
      saveState();
      renderAll();
      toast('تم حذف سجل الصيانة');
      break;
    }
    case 'edit-expense': {
      const row = state.expenses.find((e) => e.id === id);
      if (row) expenseForm(row);
      break;
    }
    case 'delete-expense': {
      if (!confirm('تمسح المصروف ده؟')) break;
      state.expenses = state.expenses.filter((e) => e.id !== id);
      saveState();
      renderAll();
      toast('تم حذف المصروف');
      break;
    }
    case 'add-payment': {
      const order = state.orders.find((o) => o.id === id);
      if (order) paymentForm(order);
      break;
    }
    case 'edit-entry': {
      if (kind === 'expense') {
        const row = state.expenses.find((e) => e.id === id);
        if (row) expenseForm(row);
        break;
      }
      if (kind === 'order-payment') {
        const order = state.orders.find((o) => (o.payments || []).some((p) => p.id === id));
        const payment = order && order.payments.find((p) => p.id === id);
        if (order && payment) paymentForm(order, payment);
        break;
      }
      if (kind === 'manual') {
        const row = state.ledger.find((m) => m.id === id);
        if (row) ledgerForm(row);
        break;
      }
      {
        const parts = String(id).split(':');
        const unit = state.units.find((u) => u.id === parts[0]);
        if (!unit) break;
        if (parts[1] === 'cost') unitForm(unit);
        else if (parts[1] === 'sale') unitOutForm(unit);
        else {
          const exp = (unit.expenses || []).find((e) => e.id === parts[1]);
          if (exp) unitExpenseForm(unit, exp);
        }
      }
      break;
    }
    case 'delete-entry': {
      if (kind === 'expense') {
        const row = state.expenses.find((e) => e.id === id);
        if (!row) break;
        if (!confirm('المصروف ده مسجل في قسم المصروفات كمان. لو مسحته هيتمسح من هناك. تكمل؟')) break;
        state.expenses = state.expenses.filter((e) => e.id !== id);
      } else if (kind === 'order-payment') {
        const order = state.orders.find((o) => (o.payments || []).some((p) => p.id === id));
        if (!order) break;
        if (!confirm(`الدفعة دي على طلب ${customerName(order.customerId)}. لو مسحتها المدفوع والمتبقي في الطلب هيتغيروا. تكمل؟`)) break;
        order.payments = order.payments.filter((p) => p.id !== id);
        order.paid = orderPaid(order);
      } else if (kind === 'manual') {
        if (!confirm('تمسح الحركة دي؟')) break;
        state.ledger = state.ledger.filter((m) => m.id !== id);
      } else {
        const parts = String(id).split(':');
        const unit = state.units.find((u) => u.id === parts[0]);
        if (!unit) break;
        if (parts[1] === 'cost') {
          if (!confirm(`الحركة دي تكلفة شراء الطفاية ${unit.serial}. لو مسحتها هيتمسح الطفاية نفسها من قسم الطفايات. تكمل؟`)) break;
          state.units = state.units.filter((u) => u.id !== unit.id);
        } else if (parts[1] === 'sale') {
          if (!confirm(`الحركة دي بيع الطفاية ${unit.serial}. لو مسحتها الطفاية هترجع للمخزن. تكمل؟`)) break;
          unit.status = 'in';
          unit.customerId = '';
          unit.outDate = '';
          unit.salePrice = 0;
          unit.orderId = '';
        } else {
          if (!confirm(`المصروف ده على الطفاية ${unit.serial}. لو مسحته هيتمسح من الطفاية كمان. تكمل؟`)) break;
          unit.expenses = (unit.expenses || []).filter((e) => e.id !== parts[1]);
        }
      }
      saveState();
      renderAll();
      toast('تم الحذف');
      break;
    }
    case 'edit-unit': {
      const unit = state.units.find((u) => u.id === id);
      if (unit) unitForm(unit);
      break;
    }
    case 'delete-unit': {
      const unit = state.units.find((u) => u.id === id);
      if (!unit) break;
      if (!confirm(`تمسح الطفاية ${unit.serial}؟ شرائها ومصروفاتها وبيعها هيتشالوا من الداخل والخارج كمان.`)) break;
      state.units = state.units.filter((u) => u.id !== id);
      saveState();
      renderAll();
      toast('تم حذف الطفاية');
      break;
    }
    case 'unit-out': {
      const unit = state.units.find((u) => u.id === id);
      if (unit) unitOutForm(unit);
      break;
    }
    case 'unit-return': {
      const unit = state.units.find((u) => u.id === id);
      if (!unit) break;
      if (!confirm(`ترجع الطفاية ${unit.serial} للمخزن؟ بيعها هيتشال من الداخل والخارج.`)) break;
      unit.status = 'in';
      unit.customerId = '';
      unit.outDate = '';
      unit.salePrice = 0;
      unit.orderId = '';
      saveState();
      renderAll();
      toast('رجعت للمخزن');
      break;
    }
    case 'unit-service': {
      const unit = state.units.find((u) => u.id === id);
      if (!unit) break;
      unit.status = 'service';
      saveState();
      renderAll();
      toast('الطفاية اتسجلت في الصيانة');
      break;
    }
    case 'unit-stock': {
      const unit = state.units.find((u) => u.id === id);
      if (!unit) break;
      unit.status = 'in';
      saveState();
      renderAll();
      toast('الطفاية رجعت المخزن');
      break;
    }
    case 'add-unit-expense': {
      const unit = state.units.find((u) => u.id === id);
      if (unit) unitExpenseForm(unit, null);
      break;
    }
    case 'edit-unit-expense': {
      const unit = state.units.find((u) => u.id === unitId);
      const exp = unit && (unit.expenses || []).find((e) => e.id === id);
      if (unit && exp) unitExpenseForm(unit, exp);
      break;
    }
    case 'delete-unit-expense': {
      const unit = state.units.find((u) => u.id === unitId);
      if (!unit) break;
      if (!confirm('تمسح المصروف ده من الطفاية؟ هيتشال من الخارج كمان.')) break;
      unit.expenses = (unit.expenses || []).filter((e) => e.id !== id);
      saveState();
      renderAll();
      toast('تم حذف المصروف');
      break;
    }
    default:
      break;
  }
}

function wireEvents() {
  $('#tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('.tab');
    if (tab) setView(tab.dataset.view);
  });

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]');
    if (trigger) handleAction(trigger.dataset.action, trigger.dataset.id, trigger.dataset.kind, trigger.dataset.unit);
  });

  $('#customer-search').addEventListener('input', renderCustomers);
  $('#order-filter').addEventListener('change', renderOrders);

  $('#btn-add-customer').addEventListener('click', () => customerForm(null));
  $('#btn-add-order').addEventListener('click', () => orderForm(null));
  $('#btn-add-maintenance').addEventListener('click', () => maintenanceForm(null));
  $('#btn-add-expense').addEventListener('click', () => expenseForm(null));

  // نوافذ
  ['#modal-close', '#modal-cancel'].forEach((sel) => $(sel).addEventListener('click', () => closeModal('#modal')));
  ['#backup-close'].forEach((sel) => $(sel).addEventListener('click', () => closeModal('#backup-modal')));
  $('#modal').addEventListener('click', (event) => { if (event.target.id === 'modal') closeModal('#modal'); });
  $('#backup-modal').addEventListener('click', (event) => { if (event.target.id === 'backup-modal') closeModal('#backup-modal'); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closeModal('#modal');
    closeModal('#backup-modal');
  });

  // الداخل والخارج
  $('#ledger-range').addEventListener('click', (event) => {
    const btn = event.target.closest('.seg-btn');
    if (!btn) return;
    ledgerRange = btn.dataset.range;
    $$('#ledger-range .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    $('#ledger-custom').hidden = ledgerRange !== 'custom';
    if (ledgerRange === 'custom') {
      const range = currentRange();
      if (!$('#ledger-from').value) $('#ledger-from').value = range.from;
      if (!$('#ledger-to').value) $('#ledger-to').value = range.to;
    }
    renderLedger();
  });
  $('#ledger-from').addEventListener('change', renderLedger);
  $('#ledger-to').addEventListener('change', renderLedger);
  $('#btn-add-entry').addEventListener('click', () => ledgerForm(null));

  // الطفايات
  $('#unit-search').addEventListener('input', renderUnits);
  $('#unit-filter').addEventListener('click', (event) => {
    const btn = event.target.closest('.seg-btn');
    if (!btn) return;
    unitFilter = btn.dataset.status;
    $$('#unit-filter .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderUnits();
  });
  $('#btn-add-unit').addEventListener('click', () => unitForm(null));

  // نسخة احتياطية
  $('#btn-backup').addEventListener('click', () => openModal('#backup-modal'));
  $('#btn-export').addEventListener('click', exportData);
  $('#import-file').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) importData(file);
    event.target.value = '';
  });
  $('#btn-reset-all').addEventListener('click', () => {
    if (!confirm('هيتم مسح كل العملاء والطلبات والصيانة والمصروفات من الجهاز ده. متأكد؟')) return;
    state = emptyState();
    saveState();
    renderAll();
    closeModal('#backup-modal');
    toast('تم مسح كل البيانات');
  });

  // مسح البيانات التجريبية
  $('#btn-clear-sample').addEventListener('click', () => {
    if (!confirm('هيتم مسح البيانات التجريبية وتبدأ من الأول. تكمل؟')) return;
    state = emptyState();
    saveState();
    renderAll();
    toast('تم مسح البيانات التجريبية، ابدأ ببياناتك');
  });
}

/* ---------------------------- التشغيل ---------------------------- */

function init() {
  wireEvents();
  renderAll();
  saveState();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
