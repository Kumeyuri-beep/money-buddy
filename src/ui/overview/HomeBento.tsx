import { useMemo, useState, type ReactNode } from 'react';
import type { CashFlowView } from '../../app/cashFlowView';
import { thaiMonthKeyLabel } from '../../app/dates';
import { homeMonthBounds, shiftHomeMonth, tryBuildHomeBento } from '../../app/homeBento';
import { formatPercentBps } from '../../app/overviewFormat';
import type { FinanceSettings } from '../../domain/bills/settings';
import type { Account, Entry } from '../../domain/ledger/types';
import { formatBaht, satang } from '../../domain/money/satang';
import { cardGlowHandlers } from '../useCardGlow';
import { useDesktop } from '../useDesktop';
import { CashFlowSankey } from './CashFlowSankey';
import { ExpenseChart } from './ExpenseChart';
import { RecentEntries } from './RecentEntries';

interface HomeBentoProps {
  accounts: readonly Account[];
  entries: readonly Entry[];
  settings: FinanceSettings;
  /** "วันนี้" ตามเวลาไทย (YYYY-MM-DD) */
  today: string;
  onAdd: () => void;
  onOpenLedger: () => void;
  /** ตั้งเป้างบ (หน้า "บิลและเป้า") */
  onOpenBills: () => void;
  cashFlowView?: CashFlowView;
  onCashFlowView?: (view: CashFlowView) => Promise<void>;
}

/** ดาวลอยในการ์ดคงเหลือเดือนนี้ (ตกแต่ง · ตำแหน่งคงที่ ไม่สุ่ม เพื่อให้ภาพหน้าจอเหมือนเดิมทุกครั้ง) */
const STARS: { left: string; top: string; dx: string; dy: string }[] = [
  { left: '12%', top: '22%', dx: '6px', dy: '-8px' },
  { left: '28%', top: '70%', dx: '-5px', dy: '7px' },
  { left: '46%', top: '18%', dx: '8px', dy: '5px' },
  { left: '64%', top: '58%', dx: '-7px', dy: '-6px' },
  { left: '78%', top: '28%', dx: '5px', dy: '8px' },
  { left: '88%', top: '76%', dx: '-6px', dy: '-5px' },
];

/** การ์ด Bento พื้นทึบ + เอฟเฟกต์ตามเมาส์ (tilt = เอียงได้ เฉพาะการ์ดสรุป) · หัวการ์ดเป็น h3 (ใต้ h2 ของหน้า) และเป็นชื่อของ section */
function Card({ id, className, label, tilt, stars, children }: { id: string; className?: string; label: string; tilt: boolean; stars?: boolean; children: ReactNode }) {
  return (
    <section className={`hv-card${className ? ` ${className}` : ''}`} aria-labelledby={id} data-tilt={tilt ? '' : undefined} {...cardGlowHandlers(tilt)}>
      <span className="hv-spot" aria-hidden="true" />
      <span className="hv-rim" aria-hidden="true" />
      {stars ? (
        <span className="hv-stars" aria-hidden="true">
          {STARS.map((s, i) => (
            <span key={i} style={{ left: s.left, top: s.top, ['--dx' as string]: s.dx, ['--dy' as string]: s.dy }} />
          ))}
        </span>
      ) : null}
      <h3 id={id} className="hv-label">
        {label}
      </h3>
      {children}
    </section>
  );
}

const ARROW_IN = 'M17 7 7 17M7 9v8h8';
const ARROW_OUT = 'M7 17 17 7M9 7h8v8';

/**
 * หน้าภาพรวม v2 บนคอม (home v2 PR 2 · docs/design/home-v2/README.md): หัวหน้า + เลือกเดือน · การ์ด Bento · Cash flow กลางหน้า · หมวดที่ใช้มากสุด | รายการล่าสุด
 * ตัวเลขทุกตัวมาจาก src/app/homeBento.ts (เรียก domain เท่านั้น ไม่มีสูตรเงินในคอมโพเนนต์) · กราฟรายจ่าย 6 เดือนตามกฎ R31 (ExpenseChart)
 */
export function HomeBento({ accounts, entries, settings, today, onAdd, onOpenLedger, onOpenBills, cashFlowView, onCashFlowView }: HomeBentoProps) {
  const desktop = useDesktop();
  const bounds = useMemo(() => homeMonthBounds(entries, today), [entries, today]);
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked !== null && picked >= bounds.min && picked <= bounds.max ? picked : bounds.max;
  const result = useMemo(() => tryBuildHomeBento(accounts, entries, settings, month, today), [accounts, entries, settings, month, today]);

  const canPrev = month > bounds.min;
  const canNext = month < bounds.max;
  const isCurrent = month === today.slice(0, 7);
  const monthLabel = thaiMonthKeyLabel(month);

  return (
    <section className="hv-home" aria-labelledby="hv-title">
      <div className="hv-head">
        <div className="hv-titles">
          <span className="hv-eyebrow">Money Buddy · รายรับรายจ่าย</span>
          <h2 id="hv-title" className="page-title hv-title">
            {isCurrent ? 'ภาพรวมเดือนนี้' : `ภาพรวม${monthLabel}`}
          </h2>
        </div>
        <div className="hv-monthnav" role="group" aria-label="เลือกเดือน">
          <button type="button" className="hv-iconbtn" aria-label="เดือนก่อน" aria-disabled={!canPrev} onClick={() => canPrev && setPicked(shiftHomeMonth(month, -1))}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <span className="hv-month" aria-live="polite">
            {monthLabel}
          </span>
          <button type="button" className="hv-iconbtn" aria-label="เดือนถัดไป" aria-disabled={!canNext} onClick={() => canNext && setPicked(shiftHomeMonth(month, 1))}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </div>
      </div>

      {!result.ok ? (
        <div className="hv-card hv-wide">
          <p className="summary-empty">ยอดสูงเกินกว่าจะแสดงได้</p>
          <p className="muted small">ยอดรวมของเดือนนี้ใหญ่เกินช่วงที่คำนวณได้อย่างแม่นยำ</p>
        </div>
      ) : (
        <>
          <div className="hv-grid">
            <Card id="hv-balance-title" className="hv-balance" label={isCurrent ? 'คงเหลือเดือนนี้' : `คงเหลือ${monthLabel}`} tilt stars>
              <div className="hv-in">
                <span className="hv-big num">{formatBaht(satang(result.bento.net))}</span>
                <span className="hv-sub num">
                  รายรับ <b className="hv-inc">{formatBaht(satang(result.bento.income.total))}</b> − รายจ่าย <b className="hv-exp">{formatBaht(satang(result.bento.expense.total))}</b>
                  {result.bento.expense.refundExcess > 0 ? (
                    <>
                      {' '}+ คืนเงิน <b className="hv-save">{formatBaht(satang(result.bento.expense.refundExcess))}</b>
                    </>
                  ) : null}
                  {result.bento.income.returnExcess > 0 ? (
                    <>
                      {' '}− คืนรายรับ <b className="hv-exp">{formatBaht(satang(result.bento.income.returnExcess))}</b>
                    </>
                  ) : null}
                </span>
              </div>
              <ExpenseChart accounts={accounts} entries={entries} month={month} today={today} />
              <p className="hv-note">
                <span className={result.bento.net < 0 ? 'hv-exp' : result.bento.net > 0 ? 'hv-save' : undefined}>
                  {result.bento.net > 0 ? '✓ เหลือเก็บ' : result.bento.net < 0 ? '⚠ ใช้เกินรายรับ' : 'รายรับเท่ารายจ่าย'}
                </span>
                {' · '}
                {isCurrent ? 'นับถึงวันนี้' : `ทั้งเดือน${monthLabel}`}
              </p>
            </Card>

            <Card id="hv-income-title" className="hv-income" label={isCurrent ? 'รายรับเดือนนี้' : `รายรับ${monthLabel}`} tilt>
              <div className="hv-in hv-row hv-corner">
                <svg className="hv-arrow hv-inc" viewBox="0 0 24 24" aria-hidden="true">
                  <path d={ARROW_IN} />
                </svg>
              </div>
              <div className="hv-in">
                <span className="hv-mid num hv-inc">{formatBaht(satang(result.bento.income.total))}</span>
                <span className="hv-sub">{result.bento.income.count.toLocaleString('th-TH')} รายการ</span>
                {result.bento.income.returnExcess > 0 ? (
                  <span className="hv-sub hv-return">
                    คืนรายรับมากกว่ารับ <b className="num hv-nowrap">{formatBaht(satang(result.bento.income.returnExcess))}</b>
                  </span>
                ) : null}
              </div>
            </Card>

            <Card id="hv-budget-title" className="hv-budget" label={isCurrent ? 'งบประมาณเดือนนี้' : `งบประมาณ${monthLabel}`} tilt>
              {result.bento.budget === null ? (
                <div className="hv-in">
                  <span className="hv-sub">ยังไม่ได้ตั้งเป้างบรายเดือน</span>
                  <button type="button" className="card-link" onClick={onOpenBills}>
                    ตั้งเป้างบ <span aria-hidden="true">→</span>
                  </button>
                </div>
              ) : (
                <div className="hv-in hv-budget-body">
                  <div className="hv-budget-head">
                    <span>งบรวม</span>
                    <span className={result.bento.budget.nearLimit ? 'num hv-exp' : 'num'}>{result.bento.budget.usedBps === null ? '—' : formatPercentBps(result.bento.budget.usedBps)}</span>
                  </div>
                  <div className="hv-track" role="img" aria-label={result.bento.budget.usedBps === null ? (result.bento.budget.used > 0 ? 'เป้างบเป็น 0 ใช้ไปเกินเป้า' : 'เป้างบเป็น 0 ยังไม่ได้ใช้') : `ใช้ไป ${formatPercentBps(result.bento.budget.usedBps)} ของงบ`}>
                    <div
                      className={result.bento.budget.nearLimit ? 'hv-fill hv-fill-warn' : 'hv-fill'}
                      // ความยาวแถบจาก barBps ที่ src/app/homeBento.ts คำนวณแล้ว (0–10000) แปลงเป็น % ของ CSS
                      style={{ width: `${result.bento.budget.barBps / 100}%` }}
                    />
                  </div>
                  <span className="hv-sub num">
                    {formatBaht(satang(result.bento.budget.used))} / {formatBaht(satang(result.bento.budget.limit))}
                  </span>
                  {result.bento.budget.over > 0 ? (
                    <span className="hv-sub num hv-exp">⚠ เกินงบ {formatBaht(satang(result.bento.budget.over))}</span>
                  ) : result.bento.budget.nearLimit ? (
                    <span className="hv-sub hv-exp">⚠ ใกล้เต็มงบ</span>
                  ) : null}
                  {isCurrent ? null : <span className="hv-sub">เทียบกับเป้างบที่ตั้งไว้ตอนนี้</span>}
                </div>
              )}
            </Card>

            <Card id="hv-expense-title" className="hv-expense" label={isCurrent ? 'รายจ่ายเดือนนี้' : `รายจ่าย${monthLabel}`} tilt>
              <div className="hv-in hv-row hv-corner">
                <svg className="hv-arrow hv-exp" viewBox="0 0 24 24" aria-hidden="true">
                  <path d={ARROW_OUT} />
                </svg>
              </div>
              <div className="hv-in">
                <span className="hv-mid num hv-exp">{formatBaht(satang(result.bento.expense.total))}</span>
                <span className="hv-sub">{result.bento.expense.count.toLocaleString('th-TH')} รายการ</span>
                {result.bento.expense.refundExcess > 0 ? (
                  <span className="hv-sub hv-small num">คืนเงินมากกว่าจ่าย {formatBaht(satang(result.bento.expense.refundExcess))}</span>
                ) : null}
              </div>
            </Card>
          </div>

          <CashFlowSankey
            accounts={accounts}
            entries={entries}
            today={today}
            month={month}
            hoverDetails={desktop}
            headingLevel={3}
            title={isCurrent ? 'เงินเข้า-ออกเดือนนี้' : `เงินเข้า-ออก${monthLabel}`}
            view={cashFlowView}
            onViewChange={onCashFlowView}
          />

          <div className="hv-row2">
            <Card id="hv-top-title" className="hv-top" label="หมวดที่ใช้มากสุด" tilt>
              {result.bento.topCategory === null ? (
                <span className="hv-sub">
                  {result.bento.expense.count > 0 ? 'ไม่มีรายจ่ายสุทธิ' : 'ยังไม่มีรายจ่าย'}
                  {isCurrent ? 'ในเดือนนี้' : `ใน${monthLabel}`}
                </span>
              ) : (
                <div className="hv-in">
                  <span className="hv-catname">{result.bento.topCategory.name}</span>
                  <span className="hv-sub num">
                    {formatBaht(satang(result.bento.topCategory.amount))} · {formatPercentBps(result.bento.topCategory.shareOfExpenseBps)} ของรายจ่าย{result.bento.expense.refundExcess > 0 ? ' (ก่อนหักเงินคืน)' : ''}
                  </span>
                </div>
              )}
            </Card>
            <div className="hv-recent">
              <RecentEntries accounts={accounts} entries={entries} today={today} onAdd={onAdd} onOpenLedger={onOpenLedger} limit={3} moreLabel="ดูทั้งหมด" headingLevel={3} />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
