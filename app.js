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

/* ---------------------------- أدوات مساعدة ---------------------------- */

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => Number(n) || 0;

/** 1250 -> "1,250.00 ج.م" */
function money(value) {
  const v = round2(value);
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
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
  return { version: 1, customers: [], orders: [], maintenance: [], expenses: [], isSample: false };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return Object.assign(emptyState(), parsed);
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
    s.orders.push({ id: uid(), customerId, item, qty, unitPrice, paid, date, status });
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
  expense(addMonths(todayISO(), 0), 'شراء 20 طفاية بودرة 6 كجم من المورد', 4200, 'شراء بضاعة');
  expense(addMonths(todayISO(), 0), 'نقل الطلبيات للعملاء', 350, 'شحن ونقل');
  expense(addMonths(todayISO(), -1), 'إيجار المخزن', 3000, 'إيجار');
  expense(addMonths(todayISO(), -1), 'فاتورة كهرباء', 480, 'كهرباء ومياه');

  return s;
}

let state = loadState() || sampleState();

/* ---------------------------- حسابات ---------------------------- */

const customerById = (id) => state.customers.find((c) => c.id === id);
const customerName = (id) => (customerById(id) || {}).name || 'عميل محذوف';

const orderTotal = (o) => round2(num(o.qty) * num(o.unitPrice));
const orderRemaining = (o) => round2(orderTotal(o) - num(o.paid));

function maintenanceStatus(m) {
  const days = daysBetween(todayISO(), m.nextDue);
  if (days < 0) return { key: 'overdue', label: `متأخرة ${Math.abs(days)} يوم` };
  if (days <= 30) return { key: 'soon', label: days === 0 ? 'مستحقة النهاردة' : `بعد ${days} يوم` };
  return { key: 'ok', label: 'مجدولة' };
}

function stats() {
  const sales = state.orders.reduce((sum, o) => sum + orderTotal(o), 0);
  const collected = state.orders.reduce((sum, o) => sum + num(o.paid), 0);
  const unpaid = state.orders.reduce((sum, o) => sum + Math.max(0, orderRemaining(o)), 0);
  const expenses = state.expenses.reduce((sum, e) => sum + num(e.amount), 0);
  const monthOrders = state.orders.filter((o) => isThisMonth(o.date)).length;
  const monthSales = state.orders.filter((o) => isThisMonth(o.date)).reduce((sum, o) => sum + orderTotal(o), 0);
  const dueSoon = state.maintenance.filter((m) => daysBetween(todayISO(), m.nextDue) <= 30).length;
  return {
    customers: state.customers.length,
    monthOrders,
    sales,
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
    { label: 'إجمالي المبيعات', value: money(s.sales), cls: 'accent', hint: `محصّل ${money(s.collected)}` },
    { label: 'مستحقات غير مدفوعة', value: money(s.unpaid), cls: s.unpaid > 0 ? 'bad' : 'good' },
    { label: 'إجمالي المصروفات', value: money(s.expenses), cls: '' },
    { label: 'صافي الربح', value: money(s.net), cls: s.net >= 0 ? 'good' : 'bad' },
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
    const remaining = orderRemaining(o);
    return `
    <tr>
      <td data-label="التاريخ" class="num">${formatDate(o.date)}</td>
      <td data-label="العميل" class="strong">${escapeHtml(customerName(o.customerId))}</td>
      <td data-label="الصنف">${escapeHtml(o.item)}</td>
      <td data-label="الكمية" class="num">${num(o.qty)}</td>
      <td data-label="سعر الوحدة" class="num">${money(o.unitPrice)}</td>
      <td data-label="الإجمالي" class="num strong">${money(total)}</td>
      <td data-label="المدفوع" class="num">${money(o.paid)}</td>
      <td data-label="المتبقي" class="num ${remaining > 0 ? 'strong' : 'dim'}">${money(remaining)}</td>
      <td data-label="الحالة"><span class="badge ${statusClass(o.status)}">${escapeHtml(o.status)}</span></td>
      <td data-label="">
        <div class="row-actions">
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
    { name: 'paid', label: 'المدفوع (ج.م)', type: 'number', min: 0, step: '0.01', value: 0 },
    { name: 'date', label: 'التاريخ', type: 'date', required: true, value: todayISO() },
    { name: 'status', label: 'الحالة', type: 'select', options: ORDER_STATUSES, value: 'جديد' },
  ];

  openForm({
    title: order ? 'تعديل طلب' : 'طلب جديد',
    fields,
    values: order || {},
    onSubmit: (data) => {
      const total = round2(num(data.qty) * num(data.unitPrice));
      if (num(data.paid) > total) return 'المدفوع أكبر من إجمالي الطلب. راجع الأرقام.';
      const payload = {
        customerId: data.customerId,
        item: data.item,
        qty: num(data.qty),
        unitPrice: round2(data.unitPrice),
        paid: round2(data.paid),
        date: data.date,
        status: data.status,
      };
      if (order) {
        Object.assign(order, payload);
        toast('تم تحديث الطلب');
      } else {
        state.orders.push(Object.assign({ id: uid() }, payload));
        toast('تم إضافة الطلب');
      }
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
        const paid = num(form.querySelector('[name="paid"]').value);
        const total = round2(qty * price);
        $('#order-summary', form).textContent = `الإجمالي ${money(total)} · المتبقي ${money(total - paid)}`;
      };
      ['qty', 'unitPrice', 'paid'].forEach((name) => {
        const el = form.querySelector(`[name="${name}"]`);
        if (el) el.addEventListener('input', update);
      });
      update();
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

/* ---------------------------- نسخة احتياطية ---------------------------- */

function exportData() {
  const payload = {
    app: 'fire-extinguishers-manager',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { customers: state.customers, orders: state.orders, maintenance: state.maintenance, expenses: state.expenses },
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
    if (!ok) {
      toast('الملف مش نسخة من النظام ده', true);
      return;
    }
    const count = data.customers.length + data.orders.length + data.maintenance.length + data.expenses.length;
    if (!confirm(`هيتم استبدال كل البيانات الحالية بـ ${count} سجل من الملف. تكمل؟`)) return;

    state = {
      version: 1,
      isSample: false,
      customers: data.customers,
      orders: data.orders,
      maintenance: data.maintenance,
      expenses: data.expenses,
    };
    saveState();
    renderAll();
    closeModal('#backup-modal');
    toast('تم استيراد البيانات');
  };
  reader.onerror = () => toast('مش قادر أقرأ الملف', true);
  reader.readAsText(file);
}

/* ---------------------------- التنقل والعرض ---------------------------- */

const VIEWS = ['dashboard', 'customers', 'orders', 'maintenance', 'expenses'];

function setView(name) {
  if (!VIEWS.includes(name)) return;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  if (name !== 'dashboard') window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAll() {
  renderDashboard();
  renderCustomers();
  renderOrders();
  renderMaintenance();
  renderExpenses();
}

/* ---------------------------- الأحداث ---------------------------- */

function handleAction(action, id) {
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
      if (!confirm('تمسح الطلب ده؟')) break;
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
    if (trigger) handleAction(trigger.dataset.action, trigger.dataset.id);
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
