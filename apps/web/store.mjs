// localStorage 永続化。データは端末内のみ・外部送信なし。
import { newState, dateKey, rollover, normalizeState } from './engine.mjs';

const KEY = 'hiwari:v1';

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return newState(dateKey());
    const state = normalizeState(JSON.parse(raw));
    if (!state) return newState(dateKey());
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

/** バックアップ用JSON文字列 */
export function exportJson(state) {
  return JSON.stringify({ app: 'hiwari', exportedAt: dateKey(), state }, null, 2);
}

/** バックアップJSONの取り込み。壊れていればnull(既存データは触らない)。 */
export function importJson(raw) {
  try {
    const parsed = JSON.parse(raw);
    const state = normalizeState(parsed && parsed.state ? parsed.state : parsed);
    if (!state) return null;
    const rolled = rollover(state, dateKey());
    save(rolled);
    return rolled;
  } catch {
    return null;
  }
}
