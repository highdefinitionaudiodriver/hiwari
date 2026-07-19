import {
  addBill,
  addFixedCost,
  addIncome,
  addSpend,
  dailyReserve,
  daysBetween,
  markReserved,
  payBill,
  perItemDaily,
  removeBill,
  removeFixedCost,
  summarize,
  undoLast,
  dateKey,
  rollover,
} from './engine.mjs';
import { load, save, reset, exportJson, importJson } from './store.mjs';

let state = load();

const $ = (sel) => document.querySelector(sel);
const yen = (n) => n.toLocaleString('ja-JP');

/* ---------- タブ ---------- */
document.querySelectorAll('.tabbar button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tabbar button').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-selected', String(b === btn));
    });
    document.querySelectorAll('main > section').forEach((sec) => {
      sec.hidden = sec.dataset.panel !== btn.dataset.tab;
    });
  });
});

/* ---------- 描画 ---------- */
function render() {
  const s = summarize(state);

  $('#allowance').innerHTML = `${yen(s.allowance)}<span class="yen">円</span>`;
  const deficitEl = $('#deficit');
  deficitEl.hidden = s.deficit === 0;
  if (s.deficit > 0) deficitEl.textContent = `⚠ よけるお金が ${yen(s.deficit)}円 たりていません`;

  $('#reserve-amount').textContent = `${yen(s.reserve)}円`;
  const reserveBtn = $('#reserve-btn');
  reserveBtn.disabled = s.reservedToday || s.reserve === 0;
  reserveBtn.textContent = s.reservedToday ? 'きょうは よけた ✓' : 'よけた ✓';
  $('#streak').textContent = s.streak > 0 ? `🔥 ${s.streak}日 つづいています` : '';
  $('#reserve-card').hidden = s.reserve === 0;

  const dueCard = $('#due-card');
  dueCard.hidden = s.dueBills.length === 0;
  const dueList = $('#due-list');
  dueList.innerHTML = '';
  for (const b of s.dueBills) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = `${b.name} ${yen(b.amount)}円(よけた分 ${yen(b.saved)}円)`;
    const pay = document.createElement('button');
    pay.className = 'btn btn--small';
    pay.textContent = '払った ✓';
    pay.addEventListener('click', () => {
      state = payBill(state, b.id);
      commit();
    });
    li.append(span, pay);
    dueList.appendChild(li);
  }

  const logEl = $('#log');
  logEl.innerHTML = '';
  for (const e of state.log.slice(0, 10)) {
    const li = document.createElement('li');
    const label = { income: '＋ 入った', spend: '− つかった', reserve: '📦 よけた', bill: '🧾 払った' }[e.type];
    li.textContent = `${e.date} ${label} ${yen(e.amount)}円`;
    logEl.appendChild(li);
  }

  const list = $('#fc-list');
  list.innerHTML = '';
  for (const c of state.fixedCosts) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = `${c.name} 月${yen(c.amount)}円 → 1日${yen(perItemDaily(c.amount))}円`;
    const del = document.createElement('button');
    del.className = 'btn btn--ghost btn--small';
    del.textContent = '削除';
    del.setAttribute('aria-label', `${c.name}を削除`);
    del.addEventListener('click', () => {
      state = removeFixedCost(state, c.id);
      commit();
    });
    li.append(span, del);
    list.appendChild(li);
  }
  $('#fc-total').textContent =
    state.fixedCosts.length === 0
      ? 'まだ登録がありません。まずは家賃から登録してみてください。'
      : `合計: 1日あたり ${yen(dailyReserve(state.fixedCosts))}円 よけます`;

  const billList = $('#bill-list');
  billList.innerHTML = '';
  for (const b of state.bills) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    const left = daysBetween(state.lastDate, b.dueDate);
    const status =
      left <= 0
        ? 'きょうが支払日'
        : `あと${left}日 → 1日${yen(b.chargedToday || 0)}円`;
    span.textContent = `${b.name} ${yen(b.amount)}円(${status}・よけた分 ${yen(b.saved)}円)`;
    const del = document.createElement('button');
    del.className = 'btn btn--ghost btn--small';
    del.textContent = '削除';
    del.setAttribute('aria-label', `${b.name}を削除`);
    del.addEventListener('click', () => {
      state = removeBill(state, b.id);
      commit();
    });
    li.append(span, del);
    billList.appendChild(li);
  }
}

function commit() {
  save(state);
  render();
}

/* ---------- 操作 ---------- */
function readAmount(sel) {
  const el = $(sel);
  const v = Math.floor(Number(el.value));
  el.value = '';
  return Number.isFinite(v) && v > 0 ? v : null;
}

$('#income-btn').addEventListener('click', () => {
  const v = readAmount('#income-amount');
  if (v) { state = addIncome(state, v); commit(); }
});
$('#spend-btn').addEventListener('click', () => {
  const v = readAmount('#spend-amount');
  if (v) { state = addSpend(state, v); commit(); }
});
$('#undo-btn').addEventListener('click', () => { state = undoLast(state); commit(); });
$('#reserve-btn').addEventListener('click', () => { state = markReserved(state); commit(); });

$('#fc-add').addEventListener('click', () => {
  const name = $('#fc-name').value.trim();
  const amount = Math.floor(Number($('#fc-amount').value));
  if (!name || !(amount > 0)) return;
  state = addFixedCost(state, name, amount);
  $('#fc-name').value = '';
  $('#fc-amount').value = '';
  commit();
});

$('#bill-add').addEventListener('click', () => {
  const name = $('#bill-name').value.trim();
  const amount = Math.floor(Number($('#bill-amount').value));
  const due = $('#bill-due').value; // YYYY-MM-DD
  if (!name || !(amount > 0) || !due) return;
  state = addBill(state, name, amount, due);
  $('#bill-name').value = '';
  $('#bill-amount').value = '';
  $('#bill-due').value = '';
  commit();
});

$('#export-btn').addEventListener('click', () => {
  const blob = new Blob([exportJson(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hiwari-backup-${state.lastDate}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('#import-file').addEventListener('change', async (ev) => {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  if (!confirm('いまのデータを、ファイルの内容で置きかえます。よろしいですか?')) return;
  const imported = importJson(await file.text());
  const msg = $('#import-msg');
  if (imported) {
    state = imported;
    msg.textContent = '✅ よみこみました';
    commit();
  } else {
    msg.textContent = '⚠ このファイルはよみこめませんでした(データは変わっていません)';
  }
});

$('#reset-btn').addEventListener('click', () => {
  if (confirm('ヒワリのデータをすべて消します。よろしいですか?')) {
    state = reset();
    commit();
  }
});

/* タブを開きっぱなしで日付が変わった場合に追随 */
setInterval(() => {
  const rolled = rollover(state, dateKey());
  if (rolled !== state) { state = rolled; commit(); }
}, 60_000);

/* ---------- PWA ---------- */
if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

render();
