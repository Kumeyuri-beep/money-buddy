import { useEffect, useRef, useState, type RefObject } from 'react';
import { periodTotals } from '../domain/ledger/balance';
import { crossedGoal, isSavingsReached } from '../domain/ledger/spaceFigures';
import type { Account, Entry } from '../domain/ledger/types';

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
  accounts: readonly Account[];
  /** เป้าออมต่อเดือน (สตางค์) · ไม่ตั้ง/0 = ไม่มีเป้า ไม่ฉลอง (R33.1) */
  goal: number | undefined;
  /** วันนี้ตามเวลาไทย 'YYYY-MM-DD' */
  today: string;
  /** สัญญาณ "เพิ่งบันทึก/แก้ทีละรายการจากหน้าต่าง" (R33.1 ก) · ไม่มีสัญญาณ = นำเข้า บิลประจำ หรือทางอื่น ไม่ฉลอง */
  lastSave?: SaveSignal | null;
}

export interface SaveSignal {
  id: string;
  seq: number;
  at: number;
}

/**
 * R33.1 (ก): การเปลี่ยนของรายการครั้งนี้นับเป็น "บันทึกหรือแก้ทีละรายการจากหน้าต่าง" ไหม
 * ต้องมีสัญญาณจากหน้าต่าง (ยังไม่ใช้ และไม่เก่าเกิน 10 วินาที) · ไม่มีรายการหาย (ลบ) · รายการใหม่มีได้แค่รายการที่บันทึก
 * นำเข้าไฟล์ บิลประจำ ฯลฯ ไม่มีสัญญาณ จึงไม่ฉลอง แม้จะเข้ามาแค่ 1 รายการ
 */
export function isSingleSave(before: readonly Entry[], after: readonly Entry[], sig: SaveSignal | null, consumedSeq: number, now: number): boolean {
  if (!sig || sig.seq === consumedSeq) return false;
  if (now - sig.at > 10_000) return false;
  const beforeIds = new Set(before.map((e) => e.id));
  const afterIds = new Set(after.map((e) => e.id));
  if ([...beforeIds].some((id) => !afterIds.has(id))) return false;
  return !after.some((e) => !beforeIds.has(e.id) && e.id !== sig.id);
}

const CELEBRATED_KEY = 'mb-ledger-celebrated-day';

/** net ของเดือนที่ระบุ (ตัวเดียวกับการ์ด "คงเหลือ" · R33.1) · ยอดเกินช่วงปลอดภัย = null */
function monthNet(accounts: readonly Account[], entries: readonly Entry[], month: string): number | null {
  try {
    return periodTotals(accounts, entries, { from: `${month}-01`, to: `${month}-31` }).net;
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}

function celebratedToday(today: string): boolean {
  try {
    return localStorage.getItem(CELEBRATED_KEY) === today;
  } catch {
    return false;
  }
}

function markCelebrated(today: string): void {
  try {
    localStorage.setItem(CELEBRATED_KEY, today); // เก็บแค่วันที่ ไม่มีจำนวนเงิน ไม่ขึ้นเซิร์ฟเวอร์ (R33.1)
  } catch {
    /* เบราว์เซอร์ปิด storage: ฉลองซ้ำได้ ไม่เสียหาย */
  }
}

interface Burn {
  id: string;
  rect: DOMRect;
  text: string;
  at: number;
}

export function useLedgerFx({ enabled, page, entries, month, kindOf, accounts, goal, today, lastSave }: Options) {
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const [warp, setWarp] = useState(0);
  const prevIds = useRef<Set<string> | null>(null);
  const prevMonth = useRef(month);
  const pendingBurn = useRef<Burn | null>(null);
  const clearTimer = useRef(0);
  const [shower, setShower] = useState(0);
  const prevEntries = useRef<readonly Entry[] | null>(null);
  const latest = useRef({ accounts, goal, today, entries });
  latest.current = { accounts, goal, today, entries };
  const saveRef = useRef<SaveSignal | null>(lastSave ?? null);
  saveRef.current = lastSave ?? null;
  const consumedSeq = useRef(0);
  const curMonth = today.slice(0, 7);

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

  // ฉลองถึงเป้าออม (R33.1 ข): เปิดหน้าครั้งแรกของวัน ขณะที่เดือนปัจจุบันถึงเป้าอยู่แล้ว
  useEffect(() => {
    if (!enabled) return;
    const { accounts: a, goal: g, today: t, entries: es } = latest.current;
    const net = monthNet(a, es, t.slice(0, 7));
    if (net !== null && isSavingsReached(net, g) && !celebratedToday(t)) {
      markCelebrated(t);
      setShower((n) => n + 1);
    }
  }, [enabled]);

  // ฉลองถึงเป้าออม (R33.1 ก): หลังบันทึกหรือแก้รายการ net ของเดือนปัจจุบันข้ามจาก < เป้า เป็น ≥ เป้า · ไม่ฉลองตอนลบ ตอนนำเข้าหลายรายการ หรือเมื่อดูเดือนอื่น
  useEffect(() => {
    const before = prevEntries.current;
    prevEntries.current = entries;
    if (!enabled || !before || before.length === 0 || before === entries) return; // ข้อมูลเพิ่งโหลดเข้ามา ไม่นับเป็นการบันทึก
    // ฉลองเฉพาะการบันทึก/แก้ทีละรายการจากหน้าต่าง (R33.1 ก)
    const sig = saveRef.current;
    const single = isSingleSave(before, entries, sig, consumedSeq.current, Date.now());
    if (sig) consumedSeq.current = sig.seq; // ใช้ครั้งเดียว
    if (!single) return;
    const netBefore = monthNet(accounts, before, curMonth);
    const netAfter = monthNet(accounts, entries, curMonth);
    if (netBefore === null || netAfter === null || !crossedGoal(netBefore, netAfter, goal)) return;
    markCelebrated(today);
    setShower((n) => n + 1);
  }, [entries, enabled, accounts, goal, curMonth, today]);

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

  return { newIds, warp, rememberBurn, shower, celebrate: () => setShower((n) => n + 1) };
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
