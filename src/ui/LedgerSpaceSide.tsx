import { useEffect, useRef, useState } from 'react';
import { monthSpendRange, budgetUsage, categoryStars, goalProgressBps, isSavingsReached, type CategoryStar } from '../domain/ledger/spaceFigures';
import { periodTotals } from '../domain/ledger/balance';
import type { Account, Entry } from '../domain/ledger/types';
import { formatBaht, satang } from '../domain/money/satang';
import { thaiMonthKeyLabel } from '../app/dates';

interface Props {
  accounts: readonly Account[];
  entries: readonly Entry[];
  /** 'YYYY-MM' ที่ดูอยู่ หรือ 'all' */
  month: string;
  today: string;
  budget: number | undefined;
  goal: number | undefined;
  /** รหัสบัญชีที่กรองอยู่ด้วยดาว (ไว้ทำเครื่องหมายดาวที่เลือก) */
  pickedIds: readonly string[] | undefined;
  onPick: (star: CategoryStar) => void;
  onSetBudget: () => void;
  onCelebrateAgain: () => void;
  canCelebrate: boolean;
}

/** ร้อยละจาก bps แบบจำนวนเต็มล้วน (7235 → "72.35") ไม่ผ่าน float */
function bpsText(bps: number): string {
  return `${Math.floor(bps / 100)}.${String(bps % 100).padStart(2, '0')}`;
}

/** 8 ตำแหน่งดาว (เปอร์เซ็นต์ของกรอบ) คงที่ตามลำดับยอด · เป็นหน้าตา ไม่ใช่ข้อมูล */
const SLOTS: [number, number][] = [
  [46, 42], [22, 24], [72, 26], [30, 66], [66, 66], [84, 48], [12, 48], [50, 82],
];

/** แถบข้างของหน้ารายรับ-รายจ่ายธีมอวกาศ: เป้าออม · หลุมดำงบประมาณ · กลุ่มดาวรายจ่าย (R33.1, R33.2, R33.4) */
export function LedgerSpaceSide({ accounts, entries, month, today, budget, goal, pickedIds, onPick, onSetBudget, onCelebrateAgain, canCelebrate }: Props) {
  const viewMonth = month === 'all' ? today.slice(0, 7) : month;
  const range = monthSpendRange(viewMonth, today);
  const isCurrent = viewMonth === today.slice(0, 7);

  let spent: number | null = null;
  let net: number | null = null;
  let stars: CategoryStar[] = [];
  let failed = false;
  try {
    spent = periodTotals(accounts, entries, range).expense;
    net = periodTotals(accounts, entries, { from: `${viewMonth}-01`, to: `${viewMonth}-31` }).net;
    stars = categoryStars(accounts, entries, range);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    failed = true;
  }
  const usage = spent === null ? null : budgetUsage(spent, budget);
  const reached = net !== null && isSavingsReached(net, goal);
  const goalBps = net === null ? 0 : goalProgressBps(net, goal);

  // ดาวหยุดขยับเมื่อแท็บซ่อนหรือการ์ดพ้นจอ (ประหยัดแรง)
  const starsRef = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const el = starsRef.current;
    if (!el) return;
    let hidden = document.hidden;
    let offscreen = false;
    const apply = () => setPaused(hidden || offscreen);
    const onVis = () => {
      hidden = document.hidden;
      apply();
    };
    document.addEventListener('visibilitychange', onVis);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((list) => {
        offscreen = !(list[list.length - 1]?.isIntersecting ?? true);
        apply();
      });
      io.observe(el);
    }
    apply();
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      io?.disconnect();
    };
  }, [failed, stars.length]);

  const monthLabel = month === 'all' ? 'เดือนนี้' : thaiMonthKeyLabel(viewMonth); // R33: ทุกเดือน = เดือนปัจจุบัน หัวแถบเขียนว่า "เดือนนี้"
  const radius = usage === null ? 68 : 68 - (42 * Math.min(usage.bps, 10_000)) / 10_000; // หน้าตาเท่านั้น (R33.2)

  return (
    <aside className="ls-side" aria-label="เป้าหมายและสัดส่วนของเดือน">
      <section className="ls-card ls-goal" aria-labelledby="ls-goal-title">
        <h3 id="ls-goal-title">เป้าออมของ{monthLabel}</h3>
        {goal === undefined || goal <= 0 ? (
          <p className="muted">ยังไม่ได้ตั้งเป้าออม ตั้งได้ที่หน้า บิลและเป้า</p>
        ) : net === null ? (
          <p className="muted">รวมยอดไม่ได้ เพราะมียอดใหญ่ผิดปกติ</p>
        ) : (
          <>
            <p className="ls-goal-line">
              <span className="muted">คงเหลือของเดือน (รายรับ − รายจ่าย) </span>
              <strong className="num">{formatBaht(satang(net))}</strong>
              <span className="muted"> จากเป้า </span>
              <strong className="num">{formatBaht(satang(goal))}</strong>
            </p>
            <div className="ls-meter" role="img" aria-label={`ถึงเป้า ${bpsText(goalBps)} เปอร์เซ็นต์`}>
              <span style={{ width: `${goalBps / 100}%` }} />
            </div>
            <p className={reached ? 'ls-goal-state is-reached' : 'ls-goal-state'}>
              {reached ? '✓ ถึงเป้าออมแล้ว' : `ถึงเป้า ${bpsText(goalBps)}%`}
            </p>
            {reached && isCurrent && canCelebrate && (
              <button type="button" className="btn btn-small ls-celebrate" onClick={onCelebrateAgain}>
                ฉลองอีกครั้ง
              </button>
            )}
          </>
        )}
      </section>

      <section className={usage?.over90 ? 'ls-card ls-hole is-hot' : 'ls-card ls-hole'} aria-labelledby="ls-hole-title">
        <h3 id="ls-hole-title">งบประมาณของ{monthLabel}</h3>
        {usage === null ? (
          <div className="ls-hole-empty">
            <p className="muted">{failed ? 'รวมยอดไม่ได้ เพราะมียอดใหญ่ผิดปกติ' : 'ยังไม่ได้ตั้งเป้างบ'}</p>
            {!failed && (
              <button type="button" className="btn btn-small" onClick={onSetBudget}>
                ตั้งเป้างบ
              </button>
            )}
          </div>
        ) : (
          <>
            <svg className="ls-hole-art" viewBox="-80 -80 160 160" role="img" aria-label={`ใช้ไป ${bpsText(usage.bps)} เปอร์เซ็นต์ของงบ`}>
              <defs>
                <radialGradient id="ls-core" r="1">
                  <stop offset="0" style={{ stopColor: 'var(--hole-core)' }} />
                  <stop offset="0.8" style={{ stopColor: 'var(--hole-core)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--hole-rim)' }} />
                </radialGradient>
                <linearGradient id="ls-milky" x1="0" x2="1">
                  <stop offset="0" style={{ stopColor: 'var(--hole-glow)', stopOpacity: 0 }} />
                  <stop offset="0.5" style={{ stopColor: 'var(--hole-glow)', stopOpacity: 0.35 }} />
                  <stop offset="1" style={{ stopColor: 'var(--hole-glow)', stopOpacity: 0 }} />
                </linearGradient>
                <clipPath id="ls-hole-clip"><circle r="78" /></clipPath>
              </defs>
              <g clipPath="url(#ls-hole-clip)">
                <rect className="ls-milky" x="-160" y="-14" width="320" height="28" fill="url(#ls-milky)" />
              </g>
              {[30, 40, 52, 66].map((r, i) => (
                <circle key={r} className={`ls-orbit ls-orbit-${i}`} r={r} fill="none" strokeOpacity="0.55" strokeWidth="0.8" />
              ))}
              <circle r="22" fill="url(#ls-core)" />
              <g className="ls-asteroid-orbit">
                <circle r="68" fill="none" stroke="none" />
                <circle className="ls-asteroid" cx={radius} cy="0" r="3.2" />
              </g>
            </svg>
            <p className="ls-hole-main">
              <strong className="num">{bpsText(usage.bps)}%</strong> <span className="muted">ของงบ</span>
            </p>
            <p className="ls-hole-sub">
              ใช้ไป <span className="num">{formatBaht(satang(usage.spent))}</span> จากงบ <span className="num">{formatBaht(satang(usage.budget))}</span>
            </p>
            {usage.overBy > 0 && (
              <p className="ls-hole-over">
                เกินงบ <span className="num">{formatBaht(satang(usage.overBy))}</span>
              </p>
            )}
            {!usage.overBy && usage.over90 && (
              <p className="ls-hole-over">ใกล้เต็มงบแล้ว (เกิน 90%)</p>
            )}
            {!isCurrent && <p className="muted small">เทียบกับงบที่ตั้งไว้ตอนนี้ (แอปไม่เก็บงบย้อนหลัง)</p>}
          </>
        )}
      </section>

      <section className="ls-card ls-const" aria-labelledby="ls-const-title">
        <h3 id="ls-const-title">กลุ่มดาวรายจ่าย</h3>
        {stars.length === 0 ? (
          <p className="muted">{failed ? 'รวมยอดไม่ได้ เพราะมียอดใหญ่ผิดปกติ' : `ยังไม่มีรายจ่ายใน${monthLabel}`}</p>
        ) : (
          <div ref={starsRef} className={paused ? 'ls-sky-stars is-paused' : 'ls-sky-stars'}>
            <ul className="ls-star-list">
              {stars.map((s, i) => {
                const [x, y] = SLOTS[i] ?? [50, 50];
                const picked = pickedIds !== undefined && s.accountIds.length === pickedIds.length && s.accountIds.every((id) => pickedIds.includes(id));
                const size = 22 + Math.round(26 * Math.sqrt(s.shareBps / 10_000)); // หน้าตา
                return (
                  <li key={s.key} style={{ left: `${x}%`, top: `${y}%` }}>
                    <button
                      type="button"
                      className={picked ? 'ls-star is-on' : 'ls-star'}
                      style={{ ['--s' as string]: `${size}px`, ['--d' as string]: `${(i % 4) * 0.7}s` }}
                      aria-pressed={picked}
                      aria-label={`${s.name} ${bpsText(s.shareBps)}% ${formatBaht(satang(s.amount))}${s.other ? ` (รวม ${s.accountIds.length} หมวด)` : ''}`}
                      onClick={() => onPick(s)}
                    >
                      <span className="ls-star-core" aria-hidden="true" />
                      <span className="ls-star-name" aria-hidden="true">
                        {s.name} {bpsText(s.shareBps)}%
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </aside>
  );
}
