// localStorage 永続化。データは端末内のみ・外部送信なし。
import { newState, dateKey, rollover } from './engine.mjs';

const KEY = 'hiwari:v1';

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return newState(dateKey());
    const state = JSON.parse(raw);
    if (!state.bills) state.bills = []; // 旧バージョンの保存データを補完
    return rollover(state, dateKey());
  } catch {
    return newState(dateKey());
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* プライベートブラウズ等では保存できないが表示は継続 */
  }
}

export function reset() {
  localStorage.removeItem(KEY);
  return newState(dateKey());
}
