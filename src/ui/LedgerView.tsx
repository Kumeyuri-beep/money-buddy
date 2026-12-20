import { useCallback, useMemo, useRef, useState } from 'react';
import { thaiIsoDate, thaiDayLabel, thaiMonthKeyLabel } from '../app/dates';
import { walletOptions } from '../app/entryForm';
import { hiddenCategories, visibleCategories } from '../domain/ledger/accountName';
import { amountClass } from '../app/describe';
import { groupByDate, monthsWithEntries, queryLedger, type LedgerFilter } from '../app/ledgerQuery';
import { classifyEntry, periodTotals } from '../domain/ledger/balance';
import { dailyNets } from '../domain/ledger/dailyNet';
import type { Entry } from '../domain/ledger/types';
import { formatBaht, satang } from '../domain/money/satang';
import type { Ledger } from '../storage/repository';
import type { FinanceSettings } from '../domain/bills/settings';
import { LedgerSpaceSide } from './LedgerSpaceSide';
import './ledgerSpace.css';
import { useDesktop } from './useDesktop';
import { useLedgerFx, type SaveSignal } from './useLedgerFx';
import { useThemeChoice } from './useThemeChoice';

interface LedgerViewProps {
  ledger: Ledger;
  onAdd: () => void;
  onEdit: (entry: Entry) => void;
  onDelete: (entry: Entry) => void;
  onCancelPayment: (entry: Entry) => void;
  /** เป้าออม/เป้างบ (ใช้กับแถบข้างธีมอวกาศ · R33.1, R33.2) */
  settings?: FinanceSettings;
  onOpenBills?: () => void;
  /** สัญญาณบันทึก/แก้ทีละรายการ (R33.1 ก) */
  lastSave?: SaveSignal | null;
}

const KIND_LABEL = { all: 'ทุกประเภท', expense: 'รายจ่าย', income: 'รายรับ', transfer: 'ย้ายเงิน' } as const;

export function LedgerView({ ledger, onAdd, onEdit, onDelete, onCancelPayment, settings, onOpenBills, lastSave }: LedgerViewProps) {
  const { accounts, entries } = ledger;
  const months = useMemo(() => monthsWithEntries(entries), [entries]);
  const thisMonth = thaiIsoDate().slice(0, 7);

  const [filter, setFilter] = useState<LedgerFilter>(() => ({
    month: months.includes(thisMonth) ? thisMonth : (months[0] ?? 'all'),
    kind: 'all',
    accountId: 'all',
    text: '',
  }));
  const set = (patch: Partial<LedgerFilter>) => setFilter((f) => ({ ...f, ...(patch.accountId !== undefined && patch.accountIds === undefined ? { accountIds: undefined } : {}), ...patch }));
  // ธีมอวกาศใช้เฉพาะโหมดมืด (บนคอมเท่านั้นด้วย CSS) · โหมดสว่างคงธีมเดิม
  const { resolved } = useThemeChoice();
  const desktop = useDesktop();
  const pageRef = useRef<HTMLDivElement>(null);
  // มือถือ (<1024px · โหมดมืด): สลับ รายการ | กลุ่มดาว (ตัวสลับซ่อนบนคอม) · แตะดาว = กรองหมวดแล้วกลับไปหน้ารายการ
  const [mobileView, setMobileView] = useState<'list' | 'stars'>('list');
  const listTabRef = useRef<HTMLButtonElement>(null);
  const [starNote, setStarNote] = useState('');
  const kindOf = useCallback((e: Entry) => classifyEntry(accounts, e), [accounts]);
  const fx = useLedgerFx({ enabled: desktop && resolved === 'dark', page: pageRef, entries, month: filter.month, kindOf, accounts, goal: settings?.monthlySavingsGoal, today: thaiIsoDate(), lastSave });

  const rows = useMemo(() => queryLedger(accounts, entries, filter), [accounts, entries, filter]);
  const groups = useMemo(() => groupByDate(rows), [rows]);

  // ยอดรวมของรายการที่แสดงอยู่ คำนวณด้วย periodTotals ตัวเดียวกับหน้าวันนี้
  // ยอดเกินช่วงปลอดภัย (periodTotals โยน RangeError) ต้องไม่ทำให้ทั้งหน้าล้ม
  const totals = useMemo(() => {
    const shown = rows.map((r) => r.entry);
    try {
      return periodTotals(accounts, shown, { from: '0000-01-01', to: '9999-12-31' });
    } catch (e) {
      if (e instanceof RangeError) return null;
      throw e;
    }
  }, [accounts, rows]);

  // ยอดสุทธิรายวัน (R33.3) จากรายการที่แสดงตามตัวกรอง · ยอดเกินช่วงปลอดภัย = ไม่แสดง (ไม่ทำให้ทั้งหน้าล้ม)
  const dayNets = useMemo(() => {
    try {
      return dailyNets(accounts, rows.map((r) => r.entry));
    } catch (e) {
      if (e instanceof RangeError) return null;
      throw e;
    }
  }, [accounts, rows]);

  // ถ้าลบรายการสุดท้ายของเดือนที่เลือกอยู่ เดือนนั้นจะหายจากรายการ จึงคงไว้เป็นตัวเลือกให้ตรงกับค่าที่เลือก
  const monthOptions = filter.month === 'all' || months.includes(filter.month) ? months : [filter.month, ...months];
  const wallets = walletOptions(accounts);
  // ตัวกรองต้องมีหมวดที่ซ่อนด้วย (รายการเก่าในหมวดนั้นยังต้องกรองดูได้) ติดป้าย "ซ่อนอยู่"
  const categories = [...visibleCategories(accounts, 'expense'), ...visibleCategories(accounts, 'income'), ...hiddenCategories(accounts)];
  // ปุ่มเดือนก่อน/ถัดไป เลื่อนในเดือนที่มีรายการ (monthOptions เรียงใหม่ → เก่า) · ทุกเดือน = ปิดปุ่ม
  const monthAt = filter.month === 'all' ? -1 : monthOptions.indexOf(filter.month);
  const olderMonth = monthAt >= 0 ? monthOptions[monthAt + 1] : undefined;
  const newerMonth = monthAt > 0 ? monthOptions[monthAt - 1] : undefined;
  const filtered = filter.kind !== 'all' || filter.accountId !== 'all' || filter.text.trim() !== '';

  return (
    <div className="ls-page" ref={pageRef} data-space={resolved === 'dark' ? 'on' : 'off'} data-view={mobileView}>
      {fx.warp > 0 && <div className="ls-warp" key={`warp-${fx.warp}`} aria-hidden="true" />}
      <div className="ls-sky" aria-hidden="true">
        <i className="ls-stars ls-stars-a" />
        <i className="ls-stars ls-stars-b" />
      </div>
      {/* ปุ่มเพิ่มรายการอยู่ที่หัวหน้าส่วนกลางแล้ว หัวข้อหน้านี้จึงเป็น h2 (h1 คือคำทักทายในหัวหน้า) · ส่วน .ls-* แสดงเฉพาะคอมโหมดมืด */}
      <div className="page-header ls-head">
        <div className="ls-head-text">
          <p className="ls-kicker" aria-hidden="true">MONEY BUDDY · LEDGER</p>
          <h2 className="page-title">รายรับ-รายจ่าย</h2>
          <p className="muted">{filter.month === 'all' ? 'ทุกเดือน' : thaiMonthKeyLabel(filter.month)}</p>
        </div>
        <div className="ls-head-actions">
          <div className="ls-month" role="group" aria-label="เลื่อนเดือน">
            <button type="button" aria-label="เดือนก่อนหน้า" aria-disabled={olderMonth === undefined} onClick={() => olderMonth && set({ month: olderMonth })}>
              ‹
            </button>
            <span className="ls-month-label" role="status" aria-live="polite">{filter.month === 'all' ? 'ทุกเดือน' : thaiMonthKeyLabel(filter.month)}</span>
            <button type="button" aria-label="เดือนถัดไป" aria-disabled={newerMonth === undefined} onClick={() => newerMonth && set({ month: newerMonth })}>
              ›
            </button>
          </div>
          {filter.month === 'all' && months.length > 0 ? (
            <button type="button" className="btn btn-ghost ls-thismonth" onClick={() => set({ month: months.includes(thisMonth) ? thisMonth : months[0] })}>
              เดือนนี้
            </button>
          ) : null}
          <button type="button" className="ls-plus" aria-label="เพิ่มรายการ" onClick={onAdd}>
            +
          </button>
        </div>
      </div>

      <section className="glass-lite card filters" aria-label="ตัวกรอง">
        <div className="field">
          <label htmlFor="f-text">ค้นหา</label>
          <input
            id="f-text"
            type="search"
            placeholder="เช่น กาแฟ หรือชื่อกระเป๋า"
            value={filter.text}
            onChange={(e) => set({ text: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="f-month">เดือน</label>
          <select id="f-month" value={filter.month} onChange={(e) => set({ month: e.target.value })}>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {thaiMonthKeyLabel(m)}
              </option>
            ))}
            <option value="all">ทุกเดือน</option>
          </select>
        </div>
        <div className="ls-seg" role="group" aria-label="ประเภทรายการ">
          {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((k) => (
            <button key={k} type="button" aria-pressed={filter.kind === k} onClick={() => set({ kind: k })}>
              {k === 'all' ? 'ทั้งหมด' : KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <div className="field ls-kind-field">
          <label htmlFor="f-kind">ประเภท</label>
          <select id="f-kind" value={filter.kind} onChange={(e) => set({ kind: e.target.value as LedgerFilter['kind'] })}>
            {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-account">กระเป๋าหรือหมวด</label>
          <select id="f-account" value={filter.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="all">ทั้งหมด</option>
            <optgroup label="กระเป๋าเงิน">
              {wallets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="หมวด">
              {categories.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.archived ? ' (ซ่อนอยู่)' : ''}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </section>

      {/* การ์ดสรุป 4 ใบ (คอมโหมดมืด) · ยอดชุดเดียวกับแถบสรุปด้านล่าง (periodTotals ของรายการที่แสดง) · แถบเป้าออม/ยอดสุทธิรายวันรอกฎ R33 */}
      <div className="ls-stats" role="group" aria-label="สรุปรายการที่แสดง">
        <div className="glass ls-stat" role="group" aria-label="รายรับที่แสดง">
          <p className="ls-stat-label">รายรับ</p>
          <p className="ls-stat-value income">{totals === null ? '—' : `+${formatBaht(satang(totals.income))}`}</p>
        </div>
        <div className="glass ls-stat" role="group" aria-label="รายจ่ายที่แสดง">
          <p className="ls-stat-label">รายจ่าย</p>
          <p className="ls-stat-value expense">{totals === null ? '—' : `−${formatBaht(satang(totals.expense))}`}</p>
        </div>
        <div className="glass ls-stat" role="group" aria-label="คงเหลือที่แสดง">
          <p className="ls-stat-label">คงเหลือ</p>
          <p className="ls-stat-value">{totals === null ? '—' : formatBaht(satang(totals.net))}</p>
          {totals === null ? <p className="ls-stat-warn">รวมยอดไม่ได้ เพราะมียอดใหญ่ผิดปกติ</p> : null}
        </div>
        <div className="glass ls-stat" role="group" aria-label="จำนวนรายการที่แสดง">
          <p className="ls-stat-label">รายการ</p>
          <p className="ls-stat-value">{rows.length}</p>
        </div>
      </div>

      <section className="solid card ledger-summary" aria-label="สรุปรายการที่แสดง">
        <span>
          <span className="muted">รายการ </span>
          <strong className="num">{rows.length}</strong>
        </span>
        <span role="status" className="ledger-summary-warn slip-warn">
          {totals === null ? '⚠ รวมยอดไม่ได้ เพราะมีรายการที่ยอดใหญ่ผิดปกติ ลองตรวจรายการที่ยอดสูงเกินจริง' : null}
        </span>
        {totals === null ? null : (
          <>
            <span>
              <span className="muted">รายรับ </span>
              <strong className="num income">+{formatBaht(satang(totals.income))}</strong>
            </span>
            <span>
              <span className="muted">รายจ่าย </span>
              <strong className="num expense">−{formatBaht(satang(totals.expense))}</strong>
            </span>
          </>
        )}
      </section>

      {/* ตัวสลับมือถือ: ซ่อนบนคอมและโหมดสว่าง (CSS) */}
      {settings ? (
        <div className="ls-viewseg" role="group" aria-label="มุมมองหน้ารายการ">
          <button type="button" ref={listTabRef} aria-pressed={mobileView === 'list'} onClick={() => setMobileView('list')}>
            รายการ
          </button>
          <button type="button" aria-pressed={mobileView === 'stars'} onClick={() => setMobileView('stars')}>
            กลุ่มดาว
          </button>
        </div>
      ) : null}

      <section className={fx.warp > 0 ? 'solid card ledger-list ls-fx-fade' : 'solid card ledger-list'} key={fx.warp}>
        {groups.length === 0 ? (
          <div className="empty">
            <p className="muted">{filtered ? 'ไม่พบรายการที่ตรงกับตัวกรอง' : 'ยังไม่มีรายการในช่วงนี้'}</p>
            {filtered ? (
              <button className="btn btn-ghost" onClick={() => set({ kind: 'all', accountId: 'all', text: '' })}>
                ล้างตัวกรอง
              </button>
            ) : (
              <button className="btn btn-ghost" onClick={onAdd}>
                บันทึกรายการ
              </button>
            )}
          </div>
        ) : (
          groups.map((group) => (
            <div className="day" key={group.date}>
              <div className="day-head">
                <h2 className="day-label">{thaiDayLabel(group.date)}</h2>
                {dayNets?.has(group.date) ? <DayNet net={dayNets.get(group.date) ?? 0} /> : null}
              </div>
              {group.rows.map(({ entry, kind, amountText, detail, editable, cancelable }) => (
                <div className={fx.newIds.has(entry.id) ? 'tx ledger-tx ls-fx-new' : 'tx ledger-tx'} key={entry.id}>
                  <div className="tx-main">
                    <div>{entry.memo}</div>
                    <div className="muted small">{detail}</div>
                  </div>
                  <div className={amountClass(kind, amountText)}>{amountText}</div>
                  <div className="tx-actions">
                    {cancelable && (
                      <button
                        className="btn btn-ghost btn-small btn-danger"
                        aria-label={`ยกเลิกการจ่าย ${entry.memo}`}
                        onClick={() => onCancelPayment(entry)}
                      >
                        ยกเลิกการจ่าย
                      </button>
                    )}
                    {editable && (
                      <>
                        <button className="btn btn-ghost btn-small" aria-label={`แก้ไข ${entry.memo}`} onClick={() => onEdit(entry)}>
                          แก้ไข
                        </button>
                        <button className="btn btn-ghost btn-small" aria-label={`ลบ ${entry.memo}`} onClick={(e) => {
                            fx.rememberBurn(entry.id, e.currentTarget.closest('.ledger-tx'));
                            onDelete(entry);
                          }}>
                          ลบ
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
      </section>

      {settings && (
        <LedgerSpaceSide
          accounts={accounts}
          entries={entries}
          month={filter.month}
          today={thaiIsoDate()}
          budget={settings.monthlyBudget}
          goal={settings.monthlySavingsGoal}
          pickedIds={filter.accountIds}
          canCelebrate={desktop && resolved === 'dark'}
          onCelebrateAgain={fx.celebrate}
          onSetBudget={() => onOpenBills?.()}
          onPick={(star) => {
            const same = filter.accountIds !== undefined && star.accountIds.length === filter.accountIds.length && star.accountIds.every((id) => filter.accountIds?.includes(id));
            setFilter((f) => ({ ...f, accountId: 'all', accountIds: same ? undefined : star.accountIds }));
            setMobileView('list');
            setStarNote(same ? 'ยกเลิกการกรองตามกลุ่มดาวแล้ว' : 'กรองตามกลุ่มดาวแล้ว');
            window.setTimeout(() => listTabRef.current?.focus(), 0); // ปุ่มดาวที่กดถูกซ่อนเมื่อสลับ: คืนโฟกัสให้ตัวสลับ (มือถือเท่านั้นที่มีตัวสลับ)
          }}
        />
      )}

      {/* live region อยู่ใน DOM ตลอด แล้วค่อยใส่ข้อความตอนฉลอง (โปรแกรมอ่านจอจะอ่านออกเสียง) · เปิด reduced-motion ก็ยังได้ยิน */}
      <p className="sr-only" role="status">
        {fx.shower > 0 ? 'ถึงเป้าออมของเดือนนี้แล้ว' : ''}
      </p>
      <p className="sr-only" role="status">{starNote}</p>
      {fx.shower > 0 && <MeteorShower key={fx.shower} />}
    </div>
  );
}

/** ฝนดาวตกสีทอง 16 ดวง 2.6 วินาที (ฉลองถึงเป้าออม · R33.1) · ภาพล้วน ซ่อนเมื่อ reduced-motion · แจ้งโปรแกรมอ่านจอด้วยข้อความสั้นๆ */
function MeteorShower() {
  return (
    <div className="ls-shower" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <span key={i} style={{ ['--i' as string]: i }} />
      ))}
    </div>
  );
}

/** ยอดสุทธิของวันที่หัววัน (R33.3) · มีเครื่องหมายกำกับ ไม่พึ่งสีอย่างเดียว · แสดงเฉพาะคอม (CSS) */
function DayNet({ net }: { net: number }) {
  const tone = net > 0 ? 'pos' : net < 0 ? 'neg' : 'zero';
  const text = net > 0 ? `+${formatBaht(satang(net))}` : net < 0 ? `−${formatBaht(satang(-net))}` : formatBaht(satang(0));
  return (
    <span className={`ls-day-net num ${tone}`}>
      <span className="muted">สุทธิ </span>
      {text}
    </span>
  );
}
