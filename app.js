'use strict';

/* Dukaan Diary - offline billing and udhaar notebook for small shops.
   Everything lives in the browser: localStorage for data, a service worker for
   offline loading. No backend, no account, no paid API. */

const KEY = 'dukaan-diary-v1';

const state = {
  items: [],
  customers: [],
  bills: [],
  payments: [],
  settings: { shopName: '', aiKey: '' },
  cart: [],
  customerId: '',
  payMode: 'paid',
  screen: 'bill'
};

/* ---------------- storage ---------------- */

// null means a new shop. undefined means reading the ledger failed.
let lastSaved;

function storageError(message) {
  $('#toast').hidden = true;
  $('#storage-error').textContent = message;
  $('#storage-error').hidden = false;
}

// Check records as well as containers before rendering, including dates
// used by todayTotals. A valid JSON document may still be an unreadable bill.
function validLedger(data) {
  const record = row => row && typeof row.id === 'string' && /^[a-z0-9]+$/i.test(row.id);
  const named = row => row && typeof row.name === 'string';
  const dated = row => record(row) && Number.isFinite(row.ts) && Number.isFinite(new Date(row.ts).getTime());
  return data && [data.items, data.customers, data.bills, data.payments].every(Array.isArray)
    && data.items.every(i => record(i) && named(i) && Number.isFinite(i.price) && Number.isFinite(i.stock))
    && data.customers.every(c => record(c) && named(c) && Number.isFinite(c.balance))
    && data.bills.every(b => dated(b) && Number.isFinite(b.total) && Array.isArray(b.lines)
      && b.lines.every(l => named(l) && Number.isFinite(l.qty) && Number.isFinite(l.price)))
    && data.payments.every(p => dated(p) && Number.isFinite(p.amount));
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) { lastSaved = null; return; }
    const data = JSON.parse(raw);
    if (!validLedger(data)) throw new Error('Invalid ledger');
    state.items = data.items;
    state.customers = data.customers;
    state.bills = data.bills;
    state.payments = data.payments;
    state.settings = Object.assign({ shopName: '', aiKey: '' }, data.settings || {});
    lastSaved = raw;
  } catch (err) {
    storageError('Could not read the saved ledger. Changes are blocked to protect your records.');
  }
}

// Only update the on-screen ledger once the complete change has been saved.
function save(changes) {
  if (lastSaved === undefined) return false;
  try {
    const { items, customers, bills, payments, settings } = state;
    const raw = JSON.stringify({ items, customers, bills, payments, settings, ...changes });
    if (localStorage.getItem(KEY) !== lastSaved) {
      storageError('Not saved. The ledger changed in another tab. Note your edits. Reload before trying again.');
      return false;
    }
    localStorage.setItem(KEY, raw);
    lastSaved = raw;
  } catch (err) {
    storageError('Not saved. Check browser storage and try again. Keep this tab open.');
    return false;
  }
  Object.assign(state, changes);
  $('#storage-error').hidden = true;
  return true;
}

/* ---------------- helpers ---------------- */

const $ = (sel) => document.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const inr = (n) => '\u20b9' + num(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

function dayKey(ts) {
  const d = new Date(ts);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
const today = () => dayKey(Date.now());

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function customerName(id) {
  const c = state.customers.find((x) => x.id === id);
  return c ? c.name : '';
}

/* ---------------- cart ---------------- */

function cartTotal() {
  return state.cart.reduce((sum, l) => sum + num(l.price) * num(l.qty), 0);
}

function addToCart(item, qty) {
  const q = num(qty) > 0 ? num(qty) : 1;
  const line = state.cart.find((l) => l.itemId === item.id);
  if (line) line.qty = num(line.qty) + q;
  else state.cart.push({ itemId: item.id, name: item.name, price: num(item.price), qty: q, unit: item.unit || 'pc' });
  render();
}

/* ---------------- views ---------------- */

function billView() {
  const rows = state.cart.map((l, i) => `
    <li class="line">
      <div class="line-main">
        <strong>${esc(l.name)}</strong>
        <span class="muted">${inr(l.price)} x ${l.qty}${l.unit && l.unit !== 'pc' ? ' ' + esc(l.unit) : ''} = ${inr(num(l.price) * num(l.qty))}</span>
      </div>
      <div class="qty">
        <button data-act="qty" data-i="${i}" data-d="-1" aria-label="less">-</button>
        <span>${l.qty}</span>
        <button data-act="qty" data-i="${i}" data-d="1" aria-label="more">+</button>
        <button class="danger" data-act="rm" data-i="${i}" aria-label="remove">x</button>
      </div>
    </li>`).join('');

  const options = ['<option value="">Walk-in customer</option>']
    .concat(state.customers.map((c) => `<option value="${c.id}"${c.id === state.customerId ? ' selected' : ''}>${esc(c.name)}${num(c.balance) ? ' (owes ' + inr(c.balance) + ')' : ''}</option>`))
    .join('');

  return `
  <section class="card">
    <div class="row">
      <input id="q" type="search" placeholder="Item name, then Add" autocomplete="off" />
      <button data-act="quick-add" class="primary">Add</button>
    </div>
    <div class="row ai">
      <input id="aiText" placeholder="Or write it out: 2 kg sugar, 1 milk" />
      <button data-act="ai" class="ghost">Ask AI</button>
    </div>
  </section>

  <section class="card">
    <h2>Bill</h2>
    ${state.cart.length
      ? `<ul class="lines">${rows}</ul>`
      : '<p class="muted">Nothing on the bill yet. Add an item above or tap one below.</p>'}
    <div class="total"><span>Total</span><strong>${inr(cartTotal())}</strong></div>
  </section>

  <section class="card">
    <label class="field" for="cust">Customer</label>
    <select id="cust" data-act="cust">${options}</select>
    <div class="row">
      <button data-act="mode" data-mode="paid" class="${state.payMode === 'paid' ? 'primary' : 'ghost'}">Paid now</button>
      <button data-act="mode" data-mode="udhaar" class="${state.payMode === 'udhaar' ? 'primary' : 'ghost'}">Udhaar</button>
    </div>
    <button data-act="save-bill" class="primary wide">Save bill - ${inr(cartTotal())}</button>
  </section>

  <section class="card">
    <h2>Quick items</h2>
    <div class="chips">
      ${state.items.slice(0, 24).map((i) => `<button class="chip" data-act="add-item" data-id="${i.id}">${esc(i.name)}<span>${inr(i.price)}</span></button>`).join('')
        || '<p class="muted">Add items in the Items tab.</p>'}
    </div>
  </section>`;
}

function itemsView() {
  const rows = state.items.map((i) => `
    <li class="line">
      <div class="line-main">
        <strong>${esc(i.name)}</strong>
        <span class="muted">${inr(i.price)} per ${esc(i.unit || 'pc')} - stock ${i.stock}</span>
      </div>
      <div class="qty">
        <button data-act="stock" data-id="${i.id}" data-d="-1">-</button>
        <button data-act="stock" data-id="${i.id}" data-d="1">+</button>
        <button class="danger" data-act="del-item" data-id="${i.id}">x</button>
      </div>
    </li>`).join('');

  return `
  <section class="card">
    <h2>Add item</h2>
    <div class="grid">
      <input id="itemName" placeholder="Item name" />
      <input id="itemPrice" type="number" inputmode="decimal" placeholder="Price" />
      <input id="itemStock" type="number" inputmode="decimal" placeholder="Stock" />
      <input id="itemUnit" placeholder="Unit (kg, pc, l)" />
    </div>
    <button data-act="add-new-item" class="primary wide">Add to catalogue</button>
  </section>
  <section class="card">
    <h2>Catalogue (${state.items.length})</h2>
    <ul class="lines">${rows || '<li class="muted">No items yet.</li>'}</ul>
  </section>`;
}

function khataView() {
  const rows = state.customers.map((c) => `
    <li class="line">
      <div class="line-main">
        <strong>${esc(c.name)}</strong>
        <span class="muted">${esc(c.phone || 'no phone')} - owes ${inr(c.balance)}</span>
      </div>
      <div class="qty">
        <button data-act="pay" data-id="${c.id}"${num(c.balance) <= 0 ? ' disabled' : ''}>Paid</button>
      </div>
    </li>`).join('');
  const outstanding = state.customers.reduce((s, c) => s + num(c.balance), 0);

  return `
  <section class="card">
    <h2>Udhaar outstanding: ${inr(outstanding)}</h2>
    <div class="grid">
      <input id="custName" placeholder="Customer name" />
      <input id="custPhone" placeholder="Phone (optional)" inputmode="tel" />
    </div>
    <button data-act="add-customer" class="primary wide">Add customer</button>
  </section>
  <section class="card">
    <h2>Khata (${state.customers.length})</h2>
    <ul class="lines">${rows || '<li class="muted">No customers yet.</li>'}</ul>
  </section>`;
}

function todayTotals() {
  const t = today();
  const bills = state.bills.filter((b) => dayKey(b.ts) === t);
  const sales = bills.reduce((s, b) => s + num(b.total), 0);
  const paid = bills.filter((b) => b.paid).reduce((s, b) => s + num(b.total), 0);
  const collected = state.payments.filter((p) => dayKey(p.ts) === t).reduce((s, p) => s + num(p.amount), 0);
  const udhaar = bills.filter((b) => !b.paid).reduce((s, b) => s + num(b.total), 0);
  return { bills: bills.length, sales, cash: paid + collected, udhaar, list: bills };
}

function todayView() {
  const t = todayTotals();
  const low = state.items.filter((i) => num(i.stock) <= 2);
  const recent = t.list.slice(0, 8).map((b) => `
    <li class="line">
      <div class="line-main">
        <strong>${inr(b.total)}</strong>
        <span class="muted">${esc(customerName(b.customerId) || 'Walk-in')} - ${b.paid ? 'paid' : 'udhaar'} - ${new Date(b.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div class="qty"><button data-act="share" data-id="${b.id}">Share</button></div>
    </li>`).join('');

  return `
  <section class="card">
    <h2>Today</h2>
    <div class="stats">
      <div><span>Sales</span><strong>${inr(t.sales)}</strong></div>
      <div><span>Cash collected</span><strong>${inr(t.cash)}</strong></div>
      <div><span>Udhaar given</span><strong>${inr(t.udhaar)}</strong></div>
      <div><span>Bills</span><strong>${t.bills}</strong></div>
    </div>
  </section>
  <section class="card">
    <h2>Low stock</h2>
    <ul class="lines">${low.length
      ? low.map((i) => `<li class="line"><div class="line-main"><strong>${esc(i.name)}</strong><span class="muted">${i.stock} left</span></div></li>`).join('')
      : '<li class="muted">Nothing running low.</li>'}</ul>
  </section>
  <section class="card">
    <h2>Recent bills</h2>
    <ul class="lines">${recent || '<li class="muted">No bills yet.</li>'}</ul>
  </section>
  <section class="card">
    <h2>Settings</h2>
    <div class="grid">
      <input id="shopNameInput" placeholder="Shop name" value="${esc(state.settings.shopName)}" />
      <input id="aiKeyInput" type="password" placeholder="Gemini API key (optional)" value="${esc(state.settings.aiKey)}" />
    </div>
    <button data-act="save-settings" class="primary wide">Save settings</button>
    <p class="muted small">Optional. This browser stores the key. Ask AI sends the key and order text to Google. Leave it empty on the shared demo.</p>
  </section>`;
}

function render() {
  const shop = state.settings.shopName || 'Dukaan Diary';
  $('#shopName').textContent = shop;
  document.title = shop;
  const t = todayTotals();
  $('#todayLine').textContent = 'Today ' + inr(t.sales) + ' - ' + t.bills + ' bills - ' + inr(t.udhaar) + ' udhaar';
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.screen === state.screen));
  const app = $('#app');
  if (state.screen === 'bill') app.innerHTML = billView();
  else if (state.screen === 'items') app.innerHTML = itemsView();
  else if (state.screen === 'khata') app.innerHTML = khataView();
  else app.innerHTML = todayView();
}

/* ---------------- actions ---------------- */

function quickAdd() {
  const input = $('#q');
  const text = (input.value || '').trim();
  if (!text) return;
  const lower = text.toLowerCase();
  const found = state.items.find((i) => i.name.toLowerCase() === lower)
    || state.items.find((i) => i.name.toLowerCase().includes(lower));
  if (found) {
    addToCart(found, 1);
    input.value = '';
    return;
  }
  const answer = prompt('New item "' + text + '". Price per unit?', '0');
  if (answer === null) return;
  const price = Number(answer);
  if (!answer.trim() || !Number.isFinite(price) || price < 0) { toast('Enter a valid price'); return; }
  const item = { id: uid(), name: text, price, stock: 0, unit: 'pc' };
  if (!save({ items: [...state.items, item] })) return;
  addToCart(item, 1);
  input.value = '';
}

function saveBill() {
  if (!state.cart.length) { toast('Add at least one item'); return; }
  if (state.payMode === 'udhaar' && !state.customerId) { toast('Pick a customer for udhaar'); return; }
  const total = cartTotal();
  const bill = {
    id: uid(),
    ts: Date.now(),
    customerId: state.customerId || '',
    lines: state.cart.map((l) => Object.assign({}, l)),
    total: total,
    paid: state.payMode === 'paid'
  };
  const sold = new Map(bill.lines.map(line => [line.itemId, num(line.qty)]));
  const items = state.items.map(item => {
    if (!sold.has(item.id)) return item;
    return { ...item, stock: Math.max(0, +(num(item.stock) - sold.get(item.id)).toFixed(2)) };
  });
  const customers = bill.paid ? state.customers : state.customers.map(c =>
    c.id === bill.customerId ? { ...c, balance: +(num(c.balance) + total).toFixed(2) } : c
  );
  if (!save({ items, customers, bills: [bill, ...state.bills] })) return;
  state.cart = [];
  state.payMode = 'paid';
  state.customerId = '';
  render();
  toast('Bill saved - ' + inr(total));
}

function billText(bill) {
  const lines = bill.lines
    .map((l) => l.name + ' ' + l.qty + (l.unit && l.unit !== 'pc' ? ' ' + l.unit : '') + ' x ' + inr(l.price) + ' = ' + inr(num(l.price) * num(l.qty)))
    .join('\n');
  const who = customerName(bill.customerId) || 'Walk-in';
  return (state.settings.shopName || 'Dukaan') + '\n' + who + '\n'
    + new Date(bill.ts).toLocaleString('en-IN') + '\n\n' + lines
    + '\n\nTotal: ' + inr(bill.total) + '\n' + (bill.paid ? 'Paid' : 'Udhaar');
}

async function shareBill(id) {
  const bill = state.bills.find((b) => b.id === id);
  if (!bill) return;
  const text = billText(bill);
  try {
    await navigator.clipboard.writeText(text);
    toast('Bill copied, paste it in WhatsApp');
  } catch (err) {
    prompt('Copy the bill:', text);
  }
}

async function aiParse(text) {
  const key = (state.settings.aiKey || '').trim();
  if (!key) throw new Error('no-key');
  const ask = 'Convert this shopkeeper sentence into bill lines. Reply with JSON only, shape {"lines":[{"name":"string","qty":number}]}. Sentence: ' + text;
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  let lastError = null;
  for (const model of models) {
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: ask }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      });
      if (!res.ok) { lastError = new Error('HTTP ' + res.status); continue; }
      const data = await res.json();
      const raw = (((data.candidates || [])[0] || {}).content || {}).parts || [];
      const textOut = raw.map((p) => p.text || '').join('').replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(textOut);
      if (parsed && Array.isArray(parsed.lines)) return parsed.lines;
      lastError = new Error('bad shape');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('ai-failed');
}

async function handleAi() {
  const input = $('#aiText');
  const text = (input.value || '').trim();
  if (!text) return;
  if (!(state.settings.aiKey || '').trim()) { toast('Add a Gemini key in Today > Settings'); return; }
  toast('Reading the order...');
  try {
    const lines = await aiParse(text);
    const items = state.items.slice();
    const cart = state.cart.map(line => ({ ...line }));
    let added = 0;
    lines.forEach((l) => {
      const name = String((l && l.name) || '').trim();
      if (!name) return;
      const qty = num(l.qty) > 0 ? num(l.qty) : 1;
      const lower = name.toLowerCase();
      let item = items.find((i) => i.name.toLowerCase() === lower)
        || items.find((i) => i.name.toLowerCase().includes(lower) || lower.includes(i.name.toLowerCase()));
      if (!item) {
        item = { id: uid(), name: name, price: 0, stock: 0, unit: 'pc' };
        items.push(item);
      }
      const line = cart.find((c) => c.itemId === item.id);
      if (line) line.qty = num(line.qty) + qty;
      else cart.push({ itemId: item.id, name: item.name, price: num(item.price), qty: qty, unit: item.unit || 'pc' });
      added += 1;
    });
    if (!save({ items })) return;
    state.cart = cart;
    input.value = '';
    render();
    toast(added ? 'Added ' + added + ' items' : 'Could not find items in that');
  } catch (err) {
    console.warn(err);
    toast('AI could not read that. Add the items by hand.');
  }
}

/* ---------------- events ---------------- */

document.addEventListener('click', async (event) => {
  const tab = event.target.closest('.tab');
  if (tab) {
    state.screen = tab.dataset.screen;
    render();
    return;
  }
  const btn = event.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;

  if (act === 'qty') {
    const i = Number(btn.dataset.i);
    const d = Number(btn.dataset.d);
    const line = state.cart[i];
    if (!line) return;
    line.qty = num(line.qty) + d;
    if (line.qty <= 0) state.cart.splice(i, 1);
    render();
    return;
  }
  if (act === 'rm') {
    state.cart.splice(Number(btn.dataset.i), 1);
    render();
    return;
  }
  if (act === 'add-item') {
    const item = state.items.find((i) => i.id === btn.dataset.id);
    if (item) addToCart(item, 1);
    return;
  }
  if (act === 'quick-add') { quickAdd(); return; }
  if (act === 'ai') { handleAi(); return; }
  if (act === 'mode') { state.payMode = btn.dataset.mode; render(); return; }
  if (act === 'save-bill') { saveBill(); return; }
  if (act === 'add-new-item') {
    const name = ($('#itemName').value || '').trim();
    if (!name) { toast('Give the item a name'); return; }
    const item = {
      id: uid(),
      name: name,
      price: num($('#itemPrice').value),
      stock: num($('#itemStock').value),
      unit: ($('#itemUnit').value || 'pc').trim() || 'pc'
    };
    if (!save({ items: [...state.items, item] })) return;
    render();
    toast('Added ' + name);
    return;
  }
  if (act === 'stock') {
    const item = state.items.find((i) => i.id === btn.dataset.id);
    if (!item) return;
    const stock = Math.max(0, +(num(item.stock) + Number(btn.dataset.d)).toFixed(2));
    if (!save({ items: state.items.map(i => i === item ? { ...i, stock } : i) })) return;
    render();
    return;
  }
  if (act === 'del-item') {
    const id = btn.dataset.id;
    const item = state.items.find((i) => i.id === id);
    if (!item || !confirm('Remove ' + item.name + ' from the catalogue?')) return;
    if (!save({ items: state.items.filter((i) => i.id !== id) })) return;
    state.cart = state.cart.filter((l) => l.itemId !== id);
    render();
    return;
  }
  if (act === 'add-customer') {
    const name = ($('#custName').value || '').trim();
    if (!name) { toast('Give the customer a name'); return; }
    const customer = { id: uid(), name, phone: ($('#custPhone').value || '').trim(), balance: 0 };
    if (!save({ customers: [...state.customers, customer] })) return;
    render();
    toast('Added ' + name);
    return;
  }
  if (act === 'pay') {
    const c = state.customers.find((x) => x.id === btn.dataset.id);
    if (!c) return;
    const answer = prompt('How much did ' + c.name + ' pay? (owes ' + inr(c.balance) + ')', String(c.balance));
    if (answer === null) return;
    const amount = Math.min(num(answer), num(c.balance));
    if (!(amount > 0)) { toast('Nothing recorded'); return; }
    const balance = +(num(c.balance) - amount).toFixed(2);
    const payment = { id: uid(), customerId: c.id, amount, ts: Date.now() };
    const customers = state.customers.map(x => x === c ? { ...x, balance } : x);
    if (!save({ customers, payments: [payment, ...state.payments] })) return;
    render();
    toast('Recorded ' + inr(amount) + ' from ' + c.name);
    return;
  }
  if (act === 'share') { shareBill(btn.dataset.id); return; }
  if (act === 'save-settings') {
    const shopName = ($('#shopNameInput').value || '').trim();
    const aiKey = ($('#aiKeyInput').value || '').trim();
    if (!save({ settings: { shopName, aiKey } })) return;
    render();
    toast('Settings saved');
  }
});

document.addEventListener('change', (event) => {
  const el = event.target.closest('[data-act="cust"]');
  if (el) state.customerId = el.value;
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  if (event.target.id === 'q') { event.preventDefault(); quickAdd(); }
  if (event.target.id === 'aiText') { event.preventDefault(); handleAi(); }
});

/* ---------------- boot ---------------- */

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  const btn = $('#installBtn');
  btn.hidden = false;
  btn.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    btn.hidden = true;
  });
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('No offline cache', err));
  });
}

load();
render();
