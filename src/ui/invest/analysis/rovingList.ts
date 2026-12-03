import type { KeyboardEvent } from 'react';

/**
 * รายการข้างโดนัท (Diversification/Dividends): Tab หยุดที่แถวแรกครั้งเดียว ลูกศรเลื่อนระหว่างแถว
 * (เดิม Tab ผ่านทุกแถว ถ้าถือหุ้นมากต้องกดหลายสิบครั้งกว่าจะออกจากการ์ด)
 */
export function nextRovingIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return Math.min(current + 1, count - 1);
    case 'ArrowUp':
    case 'ArrowLeft':
      return Math.max(current - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** ใส่ที่ <ul>: ย้ายโฟกัสไปยัง <li> ที่ลูกศรชี้ */
export function onRovingKeyDown(e: KeyboardEvent<HTMLUListElement>): void {
  const items = [...e.currentTarget.children].filter((el): el is HTMLLIElement => el instanceof HTMLLIElement);
  const current = items.indexOf(document.activeElement as HTMLLIElement);
  if (current < 0) return;
  const next = nextRovingIndex(e.key, current, items.length);
  if (next === null) return;
  e.preventDefault();
  items[next]?.focus();
}

/** ต่อท้ายชื่อรายการ (aria-label ของ <ul>) ให้ผู้ใช้ screen reader รู้ว่าใช้ลูกศรได้ */
export const ROVING_HINT = 'Use arrow keys to move between rows.';

/** tabIndex ของแถว: แถวแรกเท่านั้นที่ Tab ถึง */
export const rovingTabIndex = (i: number): 0 | -1 => (i === 0 ? 0 : -1);
