import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Entry } from '../domain/ledger/types';

/**
 * เอฟเฟกต์ของหน้ารายรับ-รายจ่ายธีมอวกาศ (PR 3 · docs/design/ledger-space/README.md หัวข้อ "ลูกเล่น")
 * เป็นแค่ภาพ: ไม่คำนวณเงิน ไม่แตะข้อมูล · ไม่ใช้ไลบรารีแอนิเมชัน (CSS + Web Animations API)
 * ปิดทั้งหมดเมื่อผู้ใช้ตั้ง prefers-reduced-motion · เล่นหลังข้อมูลจากเซิร์ฟเวอร์เปลี่ยนแล้วเท่านั้น (ไม่หน่วงการบันทึก)
 */
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Options {
  enabled: boolean;
  page: RefObject<HTMLElement | null>;
  entries: readonly Entry[];
  month: string;
  /** ประเภทของรายการ (รายรับ/รายจ่าย/โอน) เพื่อเลือกการ์ดที่ดาวตกไปลง · ใช้ classifyEntry ของโดเมน */
  kindOf: (entry: Entry) => 'income' | 'expense' | 'transfer';
}

interface Burn {
  id: string;
  rect: DOMRect;
  text: string;
  at: number;
}

export function useLedgerFx({ enabled, page, entries, month, kindOf }: Options) {
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const [warp, setWarp] = useState(0);
  const prevIds = useRef<Set<string> | null>(null);
  const prevMonth = useRef(month);
  const pendingBurn = useRef<Burn | null>(null);
  const clearTimer = useRef(0);

  // เดือนเปลี่ยน = warp (ไม่ใช่ครั้งแรกที่เปิดหน้า)
  useEffect(() => {
    if (prevMonth.current === month) return;
    prevMonth.current = month;
    if (enabled && !reduced()) setWarp((n) => n + 1);
  }, [month, enabled]);

  // รายการใหม่ = ดาวตก · รายการที่เพิ่งกดลบหายไป = อุกกาบาตเผาไหม้
  useEffect(() => {
    const ids = new Set(entries.map((e) => e.id));
    const before = prevIds.current;
    prevIds.current = ids;
    if (!before || before.size === 0 || !enabled || reduced()) return;
    const added = entries.filter((e) => !before.has(e.id));
    if (added.length > 0 && added.length <= 3) {
      setNewIds(new Set(added.map((e) => e.id)));
      window.clearTimeout(clearTimer.current);
      clearTimer.current = window.setTimeout(() => setNewIds(new Set()), 1800);
      const root = page.current;
      const last = added[added.length - 1];
      if (root && last) shootingStar(root, kindOf(last));
    }
    const burn = pendingBurn.current;
    pendingBurn.current = null; // ใช้ครั้งเดียว: ลบล้มเหลวหรือหายด้วยทางอื่นทีหลังต้องไม่เล่น
    if (burn && performance.now() - burn.at < 3000 && before.has(burn.id) && !ids.has(burn.id)) burnGhost(burn);
  }, [entries, enabled, page, kindOf]);

  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  // parallax: ขยับเมาส์ (เฉพาะเมาส์จริง ไม่ใช่จอสัมผัส) · รวมเฟรมด้วย rAF
  useEffect(() => {
    const root = page.current?.querySelector<HTMLElement>('.ls-sky') ?? null; // ตั้งตัวแปรที่ชั้นพื้นหลังเท่านั้น ไม่ให้ทั้งหน้าคำนวณ style ใหม่
    if (!enabled || !root || reduced() || !window.matchMedia('(pointer: fine)').matches) return;
    let raf = 0;
    let x = 0;
    let y = 0;
    const onMove = (e: MouseEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        root.style.setProperty('--px', String((x / window.innerWidth - 0.5) * 2));
        root.style.setProperty('--py', String((y / window.innerHeight - 0.5) * 2));
      });
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (raf) cancelAnimationFrame(raf);
      root.style.removeProperty('--px');
      root.style.removeProperty('--py');
    };
  }, [enabled, page]);

  /** เรียกก่อนสั่งลบ: จำตำแหน่งแถวไว้ เพื่อเล่นเผาไหม้ตอนที่แถวหายไปจริง */
  const rememberBurn = (id: string, row: HTMLElement | null) => {
    if (!enabled || reduced() || !row) return;
    pendingBurn.current = { id, rect: row.getBoundingClientRect(), text: row.querySelector('.tx-main')?.textContent ?? '', at: performance.now() };
  };

  return { newIds, warp, rememberBurn };
}

function shootingStar(root: HTMLElement, kind: 'income' | 'expense' | 'transfer'): void {
  const plus = root.querySelector<HTMLElement>('.ls-plus');
  const cards = root.querySelectorAll<HTMLElement>('.ls-stat');
  const target = kind === 'income' ? cards[0] : kind === 'expense' ? cards[1] : cards[3];
  if (!plus || !target || typeof plus.animate !== 'function') return;
  const a = plus.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const x0 = a.left + a.width / 2;
  const y0 = a.top + a.height / 2;
  const dx = b.left + b.width / 2 - x0;
  const dy = b.top + b.height / 2 - y0;
  const star = document.createElement('span');
  star.className = 'ls-fx-star';
  star.setAttribute('aria-hidden', 'true');
  star.style.left = `${x0}px`;
  star.style.top = `${y0}px`;
  star.style.setProperty('--angle', `${Math.atan2(dy, dx)}rad`);
  document.body.appendChild(star);
  const anim = star.animate(
    [
      { transform: 'translate(0,0) rotate(var(--angle)) scale(0.6)', opacity: 0 },
      { opacity: 1, offset: 0.15 },
      { transform: `translate(${dx}px,${dy}px) rotate(var(--angle)) scale(1)`, opacity: 0.9, offset: 0.9 },
      { transform: `translate(${dx}px,${dy}px) rotate(var(--angle)) scale(0.4)`, opacity: 0 },
    ],
    { duration: 1000, easing: 'cubic-bezier(.4,0,.2,1)' },
  );
  anim.onfinish = () => {
    star.remove();
    target.classList.add('ls-fx-glow');
    window.setTimeout(() => target.classList.remove('ls-fx-glow'), 1200);
  };
  anim.oncancel = () => star.remove();
}

function burnGhost(burn: Burn): void {
  const ghost = document.createElement('div');
  ghost.className = 'ls-fx-burn';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.textContent = burn.text;
  Object.assign(ghost.style, {
    left: `${burn.rect.left}px`,
    top: `${burn.rect.top}px`,
    width: `${burn.rect.width}px`,
    height: `${burn.rect.height}px`,
  });
  document.body.appendChild(ghost);
  window.setTimeout(() => ghost.remove(), 600);
}
