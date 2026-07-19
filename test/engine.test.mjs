import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addBill,
  addDaysKey,
  normalizeState,
  billDaily,
  payBill,
  removeBill,
  perItemDaily,
  dailyReserve,
  daysBetween,
  newState,
  rollover,
  addIncome,
  addSpend,
  markReserved,
  undoLast,
  addFixedCost,
  removeFixedCost,
  summarize,
} from '../apps/web/engine.mjs';

test('perItemDaily: 家賃34,000円は1日1,118円(切り上げ)', () => {
  assert.equal(perItemDaily(34000), Math.ceil((34000 * 12) / 365)); // 1118
  assert.equal(perItemDaily(34000), 1118);
});

test('perItemDaily: 不正値は0', () => {
  assert.equal(perItemDaily(0), 0);
  assert.equal(perItemDaily(-100), 0);
  assert.equal(perItemDaily(NaN), 0);
});

test('dailyReserve: 合計は各項目の切り上げ和', () => {
  const costs = [{ amount: 34000 }, { amount: 3000 }];
  assert.equal(dailyReserve(costs), 1118 + Math.ceil((3000 * 12) / 365));
});

test('daysBetween: 通常・月またぎ・年またぎ', () => {
  assert.equal(daysBetween('2026-07-19', '2026-07-20'), 1);
  assert.equal(daysBetween('2026-07-31', '2026-08-01'), 1);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(daysBetween('2026-07-19', '2026-07-19'), 0);
});

test('addFixedCost: 登録した当日から日割り分が差し引かれる', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  assert.equal(s.balance, -1118);
  assert.equal(s.chargedToday, 1118);
});

test('removeFixedCost: 当日中に消せば当日の日割り分は戻る', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  s = removeFixedCost(s, s.fixedCosts[0].id);
  assert.equal(s.balance, 0);
  assert.equal(s.chargedToday, 0);
});

test('rollover: 1日進むと翌日の退避額ぶん残高が減る', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);  // 当日分 -1118
  s = addIncome(s, 8000);              // 6882
  const rolled = rollover(s, '2026-07-20');
  assert.equal(rolled.balance, 8000 - 1118 * 2);
  assert.equal(rolled.lastDate, '2026-07-20');
});

test('rollover: 開かなかった日数ぶんまとめて引かれる', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);  // 当日分 -1118
  s = addIncome(s, 10000);
  const rolled = rollover(s, '2026-07-22'); // さらに3日分
  assert.equal(rolled.balance, 10000 - 1118 * 4);
});

test('rollover: 同じ日なら何も変わらない', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  assert.equal(rollover(s, '2026-07-19'), s);
});

test('rollover: 前日よけていればストリーク維持、サボると0', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  s = markReserved(s);
  assert.equal(s.streak, 1);
  s = rollover(s, '2026-07-20');
  assert.equal(s.streak, 1);
  assert.equal(s.reservedToday, false);
  s = rollover(s, '2026-07-21'); // 20日はよけなかった
  assert.equal(s.streak, 0);
});

test('rollover: 数日ぶりに開くとストリークは切れる', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  s = markReserved(s);
  s = rollover(s, '2026-07-22');
  assert.equal(s.streak, 0);
});

test('markReserved: 同じ日に2回押しても1回分', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  s = markReserved(s);
  s = markReserved(s);
  assert.equal(s.streak, 1);
});

test('入金・支出・取り消し', () => {
  let s = newState('2026-07-19');
  s = addIncome(s, 8000);
  s = addSpend(s, 650);
  assert.equal(s.balance, 7350);
  s = undoLast(s); // 支出650を取り消し
  assert.equal(s.balance, 8000);
  s = undoLast(s); // 入金8000を取り消し
  assert.equal(s.balance, 0);
  assert.equal(undoLast(s), s); // もう取り消すものがない
});

test('undoLast: reserveログは取り消し対象にしない', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000); // -1118
  s = addIncome(s, 5000);             // 3882
  s = markReserved(s);
  s = undoLast(s); // reserveではなくincomeが取り消される
  assert.equal(s.balance, -1118);
  assert.equal(s.reservedToday, true);
});

test('summarize: 残高マイナスは不足として出し、表示額は0', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000); // -1118
  s = rollover(s, '2026-07-20');      // -2236
  const sum = summarize(s);
  assert.equal(sum.allowance, 0);
  assert.equal(sum.deficit, 1118 * 2);
});

test('固定費の追加と削除', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  s = addFixedCost(s, 'スマホ', 3000);
  assert.equal(s.fixedCosts.length, 2);
  s = removeFixedCost(s, s.fixedCosts[0].id);
  assert.equal(s.fixedCosts.length, 1);
  assert.equal(s.fixedCosts[0].name, 'スマホ');
  assert.equal(addFixedCost(s, '', 100), s);
  assert.equal(addFixedCost(s, 'x', 0), s);
});

test('addDaysKey: 月またぎ・年またぎ', () => {
  assert.equal(addDaysKey('2026-07-31', 1), '2026-08-01');
  assert.equal(addDaysKey('2026-12-31', 1), '2027-01-01');
});

test('addBill: 登録当日から日割り(残額÷残り日数・今日を含む)', () => {
  let s = newState('2026-07-19');
  s = addBill(s, '国保', 10000, '2026-07-22'); // 残り4日
  assert.equal(s.bills[0].saved, 2500);
  assert.equal(s.balance, -2500);
});

test('addBill: 期日が過去なら登録されない', () => {
  let s = newState('2026-07-19');
  assert.equal(addBill(s, 'x', 1000, '2026-07-18'), s);
});

test('払込書: 期日ちょうどに端数含めて貯まりきる', () => {
  let s = newState('2026-07-19');
  s = addBill(s, '国保', 10001, '2026-07-22'); // 4日で 2501+2500+2500+2500
  s = rollover(s, '2026-07-20');
  s = rollover(s, '2026-07-21');
  s = rollover(s, '2026-07-22');
  assert.equal(s.bills[0].saved, 10001);
  assert.equal(s.balance, -10001);
  assert.equal(billDaily(s.bills[0], '2026-07-22'), 0); // もうよけない
  const sum = summarize(s);
  assert.equal(sum.dueBills.length, 1); // きょうが支払日
});

test('払込書: 数日開かなくても期日までに貯まる', () => {
  let s = newState('2026-07-19');
  s = addBill(s, '住民税', 12400, '2026-07-25');
  s = rollover(s, '2026-07-25'); // 6日ぶり
  assert.equal(s.bills[0].saved, 12400);
});

test('payBill: 貯まった分で払えば残高は変わらない', () => {
  let s = newState('2026-07-19');
  s = addIncome(s, 20000);
  s = addBill(s, '国保', 10000, '2026-07-22');
  s = rollover(s, '2026-07-22');
  const before = s.balance;
  s = payBill(s, s.bills[0].id);
  assert.equal(s.balance, before);
  assert.equal(s.bills.length, 0);
  assert.equal(s.log[0].type, 'bill');
});

test('payBill: 期日前に払うと不足分だけ残高から出る', () => {
  let s = newState('2026-07-19');
  s = addIncome(s, 20000);
  s = addBill(s, '国保', 10000, '2026-07-22'); // 当日分2500のみ退避済み
  s = payBill(s, s.bills[0].id);
  assert.equal(s.balance, 20000 - 10000); // 合計でちょうど満額が出ている
});

test('removeBill: よけてあった分は残高に戻る', () => {
  let s = newState('2026-07-19');
  s = addBill(s, '国保', 10000, '2026-07-22');
  s = removeBill(s, s.bills[0].id);
  assert.equal(s.balance, 0);
  assert.equal(s.bills.length, 0);
});

test('summarize: 今日のよけ額は固定費+払込書の合計', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);         // 1日1118
  s = addBill(s, '国保', 10000, '2026-07-22'); // 今日2500
  assert.equal(summarize(s).reserve, 1118 + 2500);
});

test('log: 最大50件に丸められる', () => {
  let s = newState('2026-07-19');
  for (let i = 0; i < 60; i++) s = addIncome(s, 100);
  assert.equal(s.log.length, 50);
});

test('normalizeState: 正常なデータはそのまま通る', () => {
  let s = newState('2026-07-19');
  s = addFixedCost(s, '家賃', 34000);
  s = addBill(s, '国保', 10000, '2026-07-22');
  const n = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(n, s);
});

test('normalizeState: 旧バージョン(billsなし)は補完される', () => {
  const old = { version: 1, fixedCosts: [], balance: 500, chargedToday: 0, lastDate: '2026-07-19', reservedToday: false, streak: 2, log: [] };
  const n = normalizeState(old);
  assert.deepEqual(n.bills, []);
  assert.equal(n.balance, 500);
  assert.equal(n.streak, 2);
});

test('normalizeState: 壊れたデータはnull', () => {
  assert.equal(normalizeState(null), null);
  assert.equal(normalizeState('文字列'), null);
  assert.equal(normalizeState({}), null);
  assert.equal(normalizeState({ fixedCosts: [], balance: 'abc', lastDate: '2026-07-19' }), null);
  assert.equal(normalizeState({ fixedCosts: [], balance: 0, lastDate: '7月19日' }), null);
});

test('normalizeState: 不正な明細だけ間引かれる', () => {
  const n = normalizeState({
    fixedCosts: [
      { id: 'a', name: '家賃', amount: 34000 },
      { id: 'b', name: '不正', amount: -5 },
      null,
    ],
    bills: [
      { id: 'c', name: '国保', amount: 10000, dueDate: '2026-07-22', saved: 2500 },
      { id: 'd', name: '期日なし', amount: 100, saved: 0 },
    ],
    balance: 0,
    lastDate: '2026-07-19',
  });
  assert.equal(n.fixedCosts.length, 1);
  assert.equal(n.bills.length, 1);
  assert.equal(n.bills[0].chargedToday, 0); // 欠けたフィールドは補完
});
