import { onRovingKeyDown, ROVING_HINT, rovingTabIndex } from './rovingList';
import { useMemo, useState } from 'react';
import { baht } from '../../../app/bahtFormat';
import { formatDateEn } from '../../../app/dateEn';
import { usd } from '../../../app/usdFormat';
import { formatBps } from '../../../domain/invest/allocation';
import { buildDividendsView, type DividendsView } from '../../../domain/invest/dividendsView';
import { usdMissingRate } from '../../../domain/invest/metrics';
import { CardUnavailable } from '../CardUnavailable';
import { useInvest } from '../InvestContext';
import { IncompleteTag, MissingRateNotice } from '../MissingRateNotice';
import { InfoTip } from '../Tip';
import { Donut } from '../dashboard/PortfolioCard';
import { barPercent } from '../dashboard/dashboardView';
import '../dashboard/dashboard.css';
import { Dash } from './Dash';
import { MONTHS_SHORT, percentBps, signedPercentBps } from './format';
import './analysis.css';

/**
 * Analytics · Dividends (แบบร่าง docs/design/invest-v2/12-analytics-dividends) · ทุกค่าก่อนภาษี
 * ตัวเลขทั้งหมดมาจาก buildDividendsView (src/domain/invest/dividendsView.ts: R25.1 R25.2 R25.5 R25.6 R26 R17) ไม่มีสูตรเงินในคอมโพเนนต์
 * ความสูงแท่งกราฟคำนวณด้วย barPercent (สัดส่วนการวาด ไม่ใช่ยอดเงิน)
 * Dividend rating · Average annual growth · Future payments ต้องใช้ข้อมูลตลาด (เฟส B) จึงเป็นการ์ด "ยังไม่พร้อม"
 */
const money = (c: 'THB' | 'USD', v: number): string => (c === 'THB' ? baht(v) : usd(v));

export function DividendsPage() {
  const { today, data, currency } = useInvest();
  const built = useMemo(() => {
    if (data === null) return { view: null, failed: false };
    try {
      return { view: buildDividendsView(data, today, currency), failed: false };
    } catch (e) {
      if (e instanceof RangeError) return { view: null, failed: true };
      throw e;
    }
  }, [data, today, currency]);
  const missing = useMemo(() => (data === null ? [] : usdMissingRate(data, today)), [data, today]);
  const view = built.view;
  const tickerOf = (id: string) => view?.holdings.find((h) => h.assetId === id)?.ticker ?? '';

  return (
    <div className="invest-tab invest-analysis dv-page">
      <header className="an-head">
        <h2 id="inv-dividends-title">Analytics · Dividends</h2>
        <p className="muted">All values are before tax and come from the dividends you recorded.</p>
      </header>
      {built.failed ? (
        <p className="form-error" role="alert">
          Cannot calculate: a number is larger than the supported range.
        </p>
      ) : view === null ? (
        <p className="muted" role="status">
          Loading portfolio data…
        </p>
      ) : view.holdings.length === 0 ? (
        <section className="solid card an-card" aria-labelledby="dv-empty-title">
          <h2 id="dv-empty-title">No US stocks yet</h2>
          <p className="muted">Add a stock and record a dividend under Portfolio → Holdings, then come back to see your dividend income here.</p>
        </section>
      ) : (
        <>
          <MissingRateNotice trades={missing} tickerOf={tickerOf} />
          <div className="dv-top">
            <div className="dv-stats">
              <YieldCard view={view} />
              <DividendsCard view={view} />
            </div>
            <YieldPayoutCard view={view} />
          </div>
          <PassiveIncomeCard view={view} />
          <div className="dv-soon">
            <CardUnavailable id="dv-rating" title="Dividend rating">
              Reliability of each company&apos;s dividend needs automatic market data.
            </CardUnavailable>
            <CardUnavailable id="dv-growth" title="Average annual growth">
              Five-year dividend growth of each company needs automatic market data.
            </CardUnavailable>
            <CardUnavailable id="dv-future" title="Future payments">
              Upcoming payment dates and amounts need automatic market data.
            </CardUnavailable>
          </div>
          <div className="dv-pair">
            <ReceivedCard view={view} />
            <ByHoldingCard view={view} />
          </div>
          <p className="muted small">
            Last 12 months = after {formatDateEn(view.fromExclusive)} through {formatDateEn(view.toInclusive)} · Shows &ldquo;—&rdquo; when a price or exchange rate is missing
          </p>
        </>
      )}
    </div>
  );
}

function Title({ id, children, tip }: { id: string; children: string; tip: string }) {
  return (
    <div className="iv-card-title">
      <h2 id={id}>{children}</h2>
      <InfoTip label={`About ${children}`} tip={tip} />
    </div>
  );
}

function YieldCard({ view }: { view: DividendsView }) {
  return (
    <section className="iv-card dv-stat" aria-labelledby="dv-yield-title">
      <Title id="dv-yield-title" tip="Dividends of the last 12 months before tax ÷ the current market value of what you hold. Yield on cost uses what you paid instead.">
        Yield
      </Title>
      <p className="iv-big num">{view.yieldBps === null ? <Dash why="Needs a price and an exchange rate" /> : percentBps(view.yieldBps)}</p>
      <p className="iv-sub num">{view.yieldOnCostBps === null ? <>Yield on cost <Dash why="Needs an exchange rate" /></> : `${percentBps(view.yieldOnCostBps)} yield on cost`}</p>
    </section>
  );
}

function DividendsCard({ view }: { view: DividendsView }) {
  const c = view.currency;
  const change = view.changeBps;
  const why =
    view.changeNa === 'history'
      ? 'Needs 2 years of history: your first US stock transaction is less than 2 years ago.'
      : view.changeNa === 'missing-rate'
        ? 'Some dividends in the last 2 years have no exchange rate, so the two periods cannot be compared.'
        : 'No dividends in the 12 months before, so there is nothing to compare with.';
  return (
    <section className="iv-card dv-stat" aria-labelledby="dv-div-title">
      <div className="dv-stat-head">
        <Title id="dv-div-title" tip="Dividends received in the last 12 months, before tax. The percentage compares them with the 12 months before.">
          Dividends
        </Title>
        {change === null ? (
          <span className="dv-change-na muted">
            vs prior 12 months: <span aria-hidden="true">—</span>
            <span className="sr-only">not available</span>
            <InfoTip label="Why the change is not shown" tip={why} />
          </span>
        ) : (
          <span className={`iv-pct ${change > 0 ? 'is-pos' : change < 0 ? 'is-neg' : ''}`}>
            <span className="sr-only">Change from the previous 12 months </span>
            <span aria-hidden="true">{change > 0 ? '▲ ' : change < 0 ? '▼ ' : ''}</span>
            {signedPercentBps(change)}
            {c === 'THB' && <InfoTip label="About the change in baht" tip="In baht this change also includes the effect of exchange rates on each dividend date." />}
          </span>
        )}
      </div>
      <p className="iv-big num">
        {money(c, view.annual)}
        <span className="dv-unit"> annually</span>
        {view.incomplete && <IncompleteTag />}
      </p>
      <p className="iv-sub num">
        {money(c, view.monthly)} monthly <span className="muted">(average of the last 12 months)</span>
      </p>
    </section>
  );
}

function Bars({ items, label, render }: { items: { key: string; value: number; text: string; extra?: number | null }[]; label: string; render: (v: number) => string }) {
  const max = Math.max(0, ...items.map((i) => Math.max(i.value, i.extra ?? 0)));
  return (
    <>
      <div className="iv-bars dv-bars" style={{ gridTemplateColumns: `repeat(${String(Math.max(items.length, 1))}, minmax(0, 1fr))` }} role="img" aria-label={label}>
        {items.map((i) => (
          <div key={i.key} className="iv-bar-col">
            <span className="iv-bar-val num" aria-hidden="true">
              {i.value > 0 ? render(i.value) : ''}
            </span>
            <span className="iv-bar-track dv-track">
              <span className="iv-bar" style={{ height: `${i.value > 0 ? Math.max(barPercent(i.value, max), 3) : 0}%` }} />
              {i.extra != null && i.extra > 0 && <span className="dv-mark" style={{ bottom: `${barPercent(i.extra, max)}%` }} />}
            </span>
            <span className="iv-bar-month" aria-hidden="true">
              {i.text}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function YieldPayoutCard({ view }: { view: DividendsView }) {
  const [mode, setMode] = useState<'yield' | 'payout'>('yield');
  const c = view.currency;
  const rows = view.holdings;
  return (
    <section className="solid card an-card dv-yp" aria-labelledby="dv-yp-title">
      <div className="an-card-head">
        <Title id="dv-yp-title" tip="Yield and yield on cost of each holding, or the dividends it paid in the last 12 months (before tax).">
          Yield/Payout
        </Title>
        <div className="iv-seg" role="group" aria-label="Show">
          <button type="button" className={`iv-seg-btn${mode === 'yield' ? ' is-active' : ''}`} aria-pressed={mode === 'yield'} onClick={() => setMode('yield')}>
            Yield (%)
          </button>
          <button type="button" className={`iv-seg-btn${mode === 'payout' ? ' is-active' : ''}`} aria-pressed={mode === 'payout'} onClick={() => setMode('payout')}>
            Payout ({c === 'THB' ? '฿' : '$'})
          </button>
        </div>
      </div>
      {mode === 'yield' ? (
        <>
          <Bars
            items={rows.map((r) => ({ key: r.assetId, value: r.yieldBps ?? 0, extra: r.yieldOnCostBps, text: r.ticker }))}
            label="Dividend yield and yield on cost by holding. The list below has the same values."
            render={() => ''}
          />
          <ul className="iv-legend dv-legend" aria-label="Legend">
            <li>
              <span className="iv-dot dv-dot-yield" aria-hidden="true" />
              Dividend yield
            </li>
            <li>
              <span className="dv-line" aria-hidden="true" />
              Yield on cost
            </li>
          </ul>
        </>
      ) : (
        <Bars items={rows.map((r) => ({ key: r.assetId, value: r.gross, text: r.ticker }))} label="Dividends of the last 12 months by holding, before tax. The list below has the same values." render={(v) => money(c, v)} />
      )}
      <ul className="sr-only" aria-label={mode === 'yield' ? 'Yield by holding' : 'Payout by holding'}>
        {rows.map((r) => (
          <li key={r.assetId}>
            {r.ticker}: {mode === 'yield' ? `yield ${r.yieldBps === null ? 'not available' : percentBps(r.yieldBps)}, yield on cost ${r.yieldOnCostBps === null ? 'not available' : percentBps(r.yieldOnCostBps)}` : money(c, r.gross)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PassiveIncomeCard({ view }: { view: DividendsView }) {
  const [active, setActive] = useState<string | null>(null);
  const c = view.currency;
  const payers = view.holdings.filter((h) => h.gross > 0);
  const sharesOk = payers.every((h) => h.shareBps !== null);
  return (
    <section className="solid card an-card dv-pi" aria-labelledby="dv-pi-title">
      <Title id="dv-pi-title" tip="Share of each holding in your dividend income of the last 12 months, before tax.">
        Passive income diversification
      </Title>
      {payers.length === 0 ? (
        <p className="muted">No dividends in the last 12 months.</p>
      ) : !sharesOk ? (
        <p className="muted">
          <Dash why="Some dividends have no exchange rate" /> Shares are not shown because some dividends have no exchange rate.
        </p>
      ) : (
        <div className="dv-pi-body">
          <Donut
            pieces={payers.map((h) => ({ key: h.assetId, label: h.ticker, bps: h.shareBps ?? 0 }))}
            active={active}
            onActive={setActive}
            center={{ top: `${String(payers.length)} payer${payers.length === 1 ? '' : 's'}`, main: money(c, view.annual) }}
            ariaLabel="Share of dividend income by holding. The list has the same values."
          />
          <ul className="dv-pi-list" aria-label={`Payouts by holding. ${ROVING_HINT}`} onKeyDown={onRovingKeyDown}>
            {payers.map((h, i) => (
              <li key={h.assetId} className={`s${String((i % 7) + 1)}${active === h.assetId ? ' is-active' : ''}`} tabIndex={rovingTabIndex(i)} onMouseEnter={() => setActive(h.assetId)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(h.assetId)} onBlur={() => setActive(null)} aria-label={`${h.ticker} ${h.name}, ${formatBps(h.shareBps ?? 0)} (${money(c, h.gross)})`}>
                <span className="dv-pi-name">
                  <strong>{h.ticker}</strong> {h.name}
                </span>
                <span className="dv-pi-val num">
                  {formatBps(h.shareBps ?? 0)} <span className="muted">({money(c, h.gross)})</span>
                </span>
                <span className="dv-pi-track" aria-hidden="true">
                  <span style={{ width: `${barPercent(h.shareBps ?? 0, 10_000)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ReceivedCard({ view }: { view: DividendsView }) {
  const c = view.currency;
  const monthText = (key: string) => MONTHS_SHORT[Number(key.slice(5, 7)) - 1] ?? key;
  return (
    <section className="solid card an-card" aria-labelledby="dv-rec-title">
      <Title id="dv-rec-title" tip="Dividends you received in each of the last 12 calendar months, before tax.">
        Dividends received
      </Title>
      <p className="iv-kpi">
        <span>Total, last 12 calendar months</span>
        <strong className="num">
          {money(c, view.monthsTotal)}
          {view.incomplete && <IncompleteTag />}
        </strong>
      </p>
      <Bars items={view.months.map((m) => ({ key: m.key, value: m.gross, text: monthText(m.key) }))} label={`Dividends received by month, before tax. Total ${money(c, view.monthsTotal)}.`} render={(v) => money(c, v)} />
      <ul className="sr-only" aria-label="Dividends received by month">
        {view.months.map((m) => (
          <li key={m.key}>
            {monthText(m.key)} {m.key.slice(0, 4)}: {money(c, m.gross)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ByHoldingCard({ view }: { view: DividendsView }) {
  const c = view.currency;
  const rows = view.holdings.filter((h) => h.gross > 0);
  return (
    <section className="solid card an-card" aria-labelledby="dv-byh-title">
      <Title id="dv-byh-title" tip="Dividends each holding paid you in the last 12 months, before tax.">
        Dividends received by holding
      </Title>
      {rows.length === 0 ? (
        <p className="muted">No dividends in the last 12 months.</p>
      ) : (
        <>
          <Bars items={rows.map((r) => ({ key: r.assetId, value: r.gross, text: r.ticker }))} label="Dividends of the last 12 months by holding, before tax. The list below has the same values." render={(v) => money(c, v)} />
          <ul className="sr-only" aria-label="Dividends received by holding">
            {rows.map((r) => (
              <li key={r.assetId}>
                {r.ticker}: {money(c, r.gross)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
