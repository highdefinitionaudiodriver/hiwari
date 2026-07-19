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

/** 初期状態 */
export function newState(todayKey) {
  return {
    version: 1,
    fixedCosts: [],   // [{id, name, amount}]
    balance: 0,       // 自由に使えるお金(今日の退避分は差し引き済み)。負なら退避不足
    chargedToday: 0,  // 今日の分としてすでに残高から差し引いた退避額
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
  const next = { ...state };
  next.balance = state.balance - reserve * days;
  next.chargedToday = reserve;
  if (!state.reservedToday || days > 1) next.streak = 0;
  next.reservedToday = false;
  next.lastDate = todayKey;
  return next;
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

/** 画面表示用のまとめ */
export function summarize(state) {
  const reserve = dailyReserve(state.fixedCosts);
  return {
    reserve,                                   // 今日よけておく額
    allowance: Math.max(0, state.balance),     // 今日つかえるお金(大きく出す数字)
    deficit: state.balance < 0 ? -state.balance : 0, // 退避不足額
    streak: state.streak,
    reservedToday: state.reservedToday,
  };
}

function pushLog(state, entry) {
  return [{ date: state.lastDate, ...entry }].concat(state.log).slice(0, 50);
}
