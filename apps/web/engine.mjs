// ヒワリ コアロジック(純粋関数のみ・DOM/localStorage禁止)
// お金は一切動かさない。ユーザー本人の口座内のお金を「計算・表示」するだけ。

/** 月額固定費1件の1日あたり退避額(円)。年額を365日で割り、切り上げで不足を防ぐ。 */
export function perItemDaily(monthlyAmount) {
  if (!Number.isFinite(monthlyAmount) || monthlyAmount <= 0) return 0;
  return Math.ceil((monthlyAmount * 12) / 365);
}

/** 固定費リスト全体の1日あたり退避額(円)。 */
export function dailyReserve(fixedCosts) {
  return (fixedCosts || []).reduce((sum, c) => sum + perItemDaily(c.amount), 0);
}

/** ローカル日付キー YYYY-MM-DD */
export function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 2つの日付キーの日数差(b - a)。DSTの影響を受けないようUTC正午で比較。 */
export function daysBetween(aKey, bKey) {
  const [ay, am, ad] = aKey.split('-').map(Number);
  const [by, bm, bd] = bKey.split('-').map(Number);
  const a = Date.UTC(ay, am - 1, ad, 12);
  const b = Date.UTC(by, bm - 1, bd, 12);
  return Math.round((b - a) / 86400000);
}

/** 日付キーにn日足す */
export function addDaysKey(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n, 12));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

/**
 * 払込書(期日型)の今日よける額。残額を期日までの残り日数(今日を含む)で割る。
 * 期日を過ぎていれば残額全部。貯まりきっていれば0。
 */
export function billDaily(bill, todayKey) {
  const remaining = bill.amount - bill.saved;
  if (remaining <= 0) return 0;
  const daysLeft = Math.max(1, daysBetween(todayKey, bill.dueDate) + 1);
  return Math.ceil(remaining / daysLeft);
}

/** 初期状態 */
export function newState(todayKey) {
  return {
    version: 1,
    fixedCosts: [],   // [{id, name, amount}]
    bills: [],        // 払込書 [{id, name, amount, dueDate, saved, chargedToday}]
    balance: 0,       // 自由に使えるお金(今日の退避分は差し引き済み)。負なら退避不足
    chargedToday: 0,  // 今日の分としてすでに残高から差し引いた退避額(固定費分)
    lastDate: todayKey,
    reservedToday: false, // 今日の「よけた」チェック
    streak: 0,        // よけた連続日数
    log: [],          // [{date, type: 'income'|'spend'|'reserve', amount}] 新しい順・最大50件
  };
}

/**
 * 「今日の退避分はつねに残高から差し引き済み」という不変条件を保つ。
 * 固定費の追加・削除の当日から日割りが効き、削除すれば当日分は戻る。
 */
function syncCharge(state) {
  const reserve = dailyReserve(state.fixedCosts);
  const charged = state.chargedToday ?? 0;
  return { ...state, balance: state.balance - (reserve - charged), chargedToday: reserve };
}

/**
 * 日またぎ処理。開かなかった日数分も含め、1日ごとに退避額を差し引く。
 * 前日に「よけた」をしていなければストリークは切れる。
 */
export function rollover(state, todayKey) {
  const days = daysBetween(state.lastDate, todayKey);
  if (days <= 0) return state;
  const reserve = dailyReserve(state.fixedCosts);
  let balance = state.balance;
  const bills = (state.bills || []).map((b) => ({ ...b }));
  let dayKey = state.lastDate;
  for (let i = 0; i < days; i++) {
    dayKey = addDaysKey(dayKey, 1);
    balance -= reserve;
    for (const b of bills) {
      const share = billDaily(b, dayKey);
      b.saved += share;
      b.chargedToday = share;
      balance -= share;
    }
  }
  return {
    ...state,
    balance,
    bills,
    chargedToday: reserve,
    streak: !state.reservedToday || days > 1 ? 0 : state.streak,
    reservedToday: false,
    lastDate: todayKey,
  };
}

/** 入金(スキマバイトの日給など) */
export function addIncome(state, amount) {
  if (!Number.isFinite(amount) || amount <= 0) return state;
  return {
    ...state,
    balance: state.balance + amount,
    log: pushLog(state, { type: 'income', amount }),
  };
}

/** 支出 */
export function addSpend(state, amount) {
  if (!Number.isFinite(amount) || amount <= 0) return state;
  return {
    ...state,
    balance: state.balance - amount,
    log: pushLog(state, { type: 'spend', amount }),
  };
}

/** 「よけた」チェック(実際の振替は本人が自分の銀行アプリで行う) */
export function markReserved(state) {
  if (state.reservedToday) return state;
  return {
    ...state,
    reservedToday: true,
    streak: state.streak + 1,
    log: pushLog(state, { type: 'reserve', amount: dailyReserve(state.fixedCosts) }),
  };
}

/** 直近の入金/支出を1件取り消す */
export function undoLast(state) {
  const idx = state.log.findIndex((e) => e.type === 'income' || e.type === 'spend');
  if (idx === -1) return state;
  const entry = state.log[idx];
  const log = state.log.slice(0, idx).concat(state.log.slice(idx + 1));
  const balance =
    entry.type === 'income' ? state.balance - entry.amount : state.balance + entry.amount;
  return { ...state, balance, log };
}

export function addFixedCost(state, name, amount) {
  if (!name || !Number.isFinite(amount) || amount <= 0) return state;
  const id = `fc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return syncCharge({ ...state, fixedCosts: state.fixedCosts.concat({ id, name, amount }) });
}

export function removeFixedCost(state, id) {
  return syncCharge({ ...state, fixedCosts: state.fixedCosts.filter((c) => c.id !== id) });
}

/** 払込書を登録。登録した当日から日割りが始まる。期日が過去なら登録しない。 */
export function addBill(state, name, amount, dueDate) {
  if (!name || !Number.isFinite(amount) || amount <= 0) return state;
  if (typeof dueDate !== 'string' || daysBetween(state.lastDate, dueDate) < 0) return state;
  const id = `bill-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const bill = { id, name, amount, dueDate, saved: 0, chargedToday: 0 };
  const share = billDaily(bill, state.lastDate);
  bill.saved = share;
  bill.chargedToday = share;
  return {
    ...state,
    balance: state.balance - share,
    bills: (state.bills || []).concat(bill),
  };
}

/** 払込書の取り消し。よけてあった分は残高に戻る。 */
export function removeBill(state, id) {
  const bill = (state.bills || []).find((b) => b.id === id);
  if (!bill) return state;
  return {
    ...state,
    balance: state.balance + bill.saved,
    bills: state.bills.filter((b) => b.id !== id),
  };
}

/**
 * 「払った ✓」。よけてあった分はそのまま支払いに消える。
 * 期日前に払う場合、まだよけていない残額は今日の残高から出る。
 */
export function payBill(state, id) {
  const bill = (state.bills || []).find((b) => b.id === id);
  if (!bill) return state;
  const shortfall = Math.max(0, bill.amount - bill.saved);
  return {
    ...state,
    balance: state.balance - shortfall,
    bills: state.bills.filter((b) => b.id !== id),
    log: pushLog(state, { type: 'bill', amount: bill.amount }),
  };
}

/** 画面表示用のまとめ */
export function summarize(state) {
  const bills = state.bills || [];
  const billsToday = bills.reduce((sum, b) => sum + (b.chargedToday || 0), 0);
  return {
    reserve: dailyReserve(state.fixedCosts) + billsToday, // 今日よけておく額(固定費+払込書)
    allowance: Math.max(0, state.balance),     // 今日つかえるお金(大きく出す数字)
    deficit: state.balance < 0 ? -state.balance : 0, // 退避不足額
    dueBills: bills.filter((b) => daysBetween(state.lastDate, b.dueDate) <= 0), // 支払日が来た払込書
    streak: state.streak,
    reservedToday: state.reservedToday,
  };
}

function pushLog(state, entry) {
  return [{ date: state.lastDate, ...entry }].concat(state.log).slice(0, 50);
}

/**
 * 保存データ・インポートデータの検証と補完。壊れていればnull。
 * 旧バージョン(billsなし)の保存データもここで補完する。
 */
export function normalizeState(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (!Array.isArray(obj.fixedCosts)) return null;
  if (!Number.isFinite(obj.balance)) return null;
  if (typeof obj.lastDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.lastDate)) return null;
  return {
    version: 1,
    fixedCosts: obj.fixedCosts.filter(
      (c) => c && typeof c.id === 'string' && typeof c.name === 'string' && Number.isFinite(c.amount) && c.amount > 0
    ),
    bills: (Array.isArray(obj.bills) ? obj.bills : [])
      .filter(
        (b) =>
          b &&
          typeof b.id === 'string' &&
          typeof b.name === 'string' &&
          Number.isFinite(b.amount) &&
          b.amount > 0 &&
          typeof b.dueDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(b.dueDate) &&
          Number.isFinite(b.saved)
      )
      .map((b) => ({ ...b, chargedToday: Number.isFinite(b.chargedToday) ? b.chargedToday : 0 })),
    balance: obj.balance,
    chargedToday: Number.isFinite(obj.chargedToday) ? obj.chargedToday : 0,
    lastDate: obj.lastDate,
    reservedToday: !!obj.reservedToday,
    streak: Number.isFinite(obj.streak) ? obj.streak : 0,
    log: Array.isArray(obj.log) ? obj.log.slice(0, 50) : [],
  };
}
