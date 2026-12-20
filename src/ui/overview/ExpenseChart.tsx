import { useMemo, useState } from 'react';
import { expenseChartView } from '../../app/expenseChartView';
import { expenseSixMonths } from '../../domain/ledger/expenseSixMonths';
import type { Account, Entry } from '../../domain/ledger/types';

interface ExpenseChartProps {
  accounts: readonly Account[];
  entries: readonly Entry[];
  /** เดือนที่กำลังดู 'YYYY-MM' */
  month: string;
  /** วันนี้ตามเวลาไทย 'YYYY-MM-DD' */
  today: string;
}

/**
 * กราฟรายจ่าย 6 เดือนล่าสุดในการ์ดคงเหลือ (home v2 PR 3 · กฎ R31 เจ้าของอนุมัติ 5 ธ.ค. 2569)
 * ตัวเลขทุกตัวจาก domain/ledger/expenseSixMonths + app/expenseChartView (ไม่มีสูตรเงินในคอมโพเนนต์)
 * แต่ละแท่งเป็นปุ่ม: ชี้/โฟกัส = tooltip · กด = ปักหมุด tooltip (จอสัมผัส) · ชื่อปุ่มอ่านข้อมูลเต็ม (โปรแกรมอ่านจอ)
 * ตัวเลขบนแท่งซ่อนจนชี้แท่ง หรือเปิดสวิตช์ "แสดงตัวเลข"
 */
export function ExpenseChart({ accounts, entries, month, today }: ExpenseChartProps) {
  const view = useMemo(() => {
    try {
      return expenseChartView(expenseSixMonths(accounts, entries, month, today));
    } catch (e) {
      if (e instanceof RangeError) return null; // ยอดเกินช่วงปลอดภัย (R1): ไม่แสดงกราฟ
      throw e;
    }
  }, [accounts, entries, month, today]);
  const [showNumbers, setShowNumbers] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null);
  // Esc ซ่อน tooltip ของแท่งนั้นได้แม้ไม่ได้ปักหมุด (WCAG 1.4.13) · ล้างเมื่อออกจากแท่ง
  const [dismissed, setDismissed] = useState<string | null>(null);

  const pickedBar = view?.bars.find((b) => b.month === pinned) ?? null;

  if (view === null) return <p className="hv-note">ยอดสูงเกินกว่าจะแสดงกราฟได้</p>;

  return (
    <div className="hv-chart">
      <div className="hv-chart-head">
        <h4 id="hv-chart-title" className="hv-chart-title">
          รายจ่าย 6 เดือนล่าสุด
        </h4>
        <button type="button" role="switch" aria-checked={showNumbers} className="sankey-switch hv-chart-switch" aria-label="แสดงตัวเลขบนกราฟรายจ่าย" onClick={() => setShowNumbers(!showNumbers)}>
          <span className="sankey-switch-track" aria-hidden="true" />
          แสดงตัวเลข
        </button>
      </div>
      <ul className="hv-bars" aria-labelledby="hv-chart-title" data-numbers={showNumbers ? '' : undefined}>
        {view.bars.map((bar) => {
          const full = `${bar.monthLabel}${bar.label ? ` · ${bar.label}` : ''} · ${bar.lines.join(' · ')}`;
          return (
            <li key={bar.month} className="hv-bar-col" data-current={bar.isUnfinished ? '' : undefined} data-pinned={pinned === bar.month ? '' : undefined} data-dismissed={dismissed === bar.month ? '' : undefined} onMouseLeave={(e) => dismissed === bar.month && !e.currentTarget.contains(document.activeElement) && setDismissed(null)}>
              <button
                type="button"
                className="hv-bar-btn"
                aria-label={full}
                aria-pressed={pinned === bar.month}
                onClick={() => {
                  setDismissed(null);
                  setPinned(pinned === bar.month ? null : bar.month);
                }}
                onBlur={() => dismissed === bar.month && setDismissed(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && (pinned === bar.month || dismissed !== bar.month)) {
                    e.stopPropagation();
                    if (pinned === bar.month) setPinned(null);
                    setDismissed(bar.month);
                  }
                }}
              >
                <span className="hv-bar-area" aria-hidden="true">
                  {bar.hasBar ? (
                    // ความสูง/ความทึบจาก domain (R31.8 ค่าหน้าตา 0–1) แปลงเป็น CSS
                    <span className="hv-bar-track" style={{ ['--bar-h' as string]: `${bar.heightRatio * 100}%`, ['--bar-o' as string]: `${bar.opacity * 100}%` }}>
                      <span className="hv-bar-stack">
                        {bar.label ? <span className={bar.label === 'ใช้มากสุด' ? 'hv-chip hv-chip-max' : 'hv-chip hv-chip-min'}>{bar.label === 'ใช้มากสุด' ? <><span className="hv-chip-pre">ใช้</span>มากสุด</> : <><span className="hv-chip-pre">ใช้</span>น้อยสุด</>}</span> : null}
                        <span className="hv-bar-num num">{bar.amountText}</span>
                      </span>
                      <span className="hv-bar" />
                    </span>
                  ) : (
                    <span className="hv-bar-empty">ไม่มีข้อมูล</span>
                  )}
                </span>
                <span className="hv-bar-month" aria-hidden="true">
                  {bar.monthLabel}
                </span>
              </button>
              <span className="hv-bar-tip" role="presentation" aria-hidden="true">
                <b>{bar.monthLabel}</b>
                {bar.lines.map((line) => (
                  <span key={line}>{line}</span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {/* มือถือ (<1024px): แตะแท่ง = ข้อความสรุปใต้กราฟ (แทน tooltip ลอย · ซ่อนบนคอมด้วย CSS) */}
      <p className="hv-pick num" aria-live="polite">
        {pickedBar ? (
          <>
            <b>{pickedBar.monthLabel}</b> · {pickedBar.lines.join(' · ')}
          </>
        ) : view.bars.some((b) => b.isUnfinished) ? (
          'เดือนนี้ยังไม่จบ จึงไม่นับในค่าเฉลี่ยและป้ายมาก/น้อยสุด'
        ) : (
          'แตะแท่งเพื่อดูรายละเอียดของเดือนนั้น'
        )}
      </p>
      {view.averageText ? <p className="hv-note num">{view.averageText}</p> : null}
    </div>
  );
}
