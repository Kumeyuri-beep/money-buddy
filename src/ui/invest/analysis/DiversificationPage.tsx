import { onRovingKeyDown, ROVING_HINT, rovingTabIndex } from './rovingList';
import { useId, useMemo, useState } from 'react';
import { baht } from '../../../app/bahtFormat';
import { buildDiversification, DIVERSIFICATION_GROUPS, type DiversificationBasis, type DiversificationGroup, type DiversificationSlice, type DiversificationView } from '../../../app/investDiversification';
import { investUrl } from '../../../app/investRoute';
import { buildUsPortfolio } from '../../../app/usPortfolio';
import { usd } from '../../../app/usdFormat';
import { groupSmallShares } from '../../../domain/invest/allocation';
import { useInvest } from '../InvestContext';
import { MissingRateNotice } from '../MissingRateNotice';
import { InfoTip } from '../Tip';
import { Donut } from '../dashboard/PortfolioCard';
import { barPercent } from '../dashboard/dashboardView';
import '../dashboard/dashboard.css';
import { percentBps } from './format';
import './analysis.css';

/**
 * Analytics · Diversification (แบบร่าง docs/design/invest-v2/11-analytics-diversification)
 * ตัวเลขทั้งหมดมาจาก buildDiversification (src/app/investDiversification.ts · R17 allocateBps) ไม่มีสูตรเงินในคอมโพเนนต์
 * X-Ray Funds (หุ้นข้างในกองทุน) ต้องใช้ข้อมูลตลาด (เฟส B) จึงแสดงเป็น Soon
 */
/** 7 ชิ้น (ชิ้นที่ 7 อาจเป็น Other) = ใช้สีได้ไม่ซ้ำกัน (มี 7 สี) */
const MAX_PIECES = 7;

/** ชิ้นโดนัท + สีและชิ้นของแต่ละแถวในรายการ (แถวที่ถูกรวมเป็น Other ใช้สีและไฮไลต์ของ Other) */
function donutFor(items: readonly { key: string; label: string; bps: number }[]) {
  // key ภายในขึ้นต้น "k:" กันชื่อที่ผู้ใช้พิมพ์ (เช่น sector "other") ชนกับก้อนรวม 'other' ของโดนัท
  const ik = (key: string): string => `k:${key}`;
  const grouped = groupSmallShares(items.map((i) => ({ key: ik(i.key), bps: i.bps })), MAX_PIECES);
  const pieces = grouped.map((g) => ({ key: g.key, label: g.key === 'other' ? 'Other' : (items.find((i) => ik(i.key) === g.key)?.label ?? g.key), bps: g.bps }));
  const index = new Map(pieces.map((p, i) => [p.key, i]));
  const pieceOf = (key: string): string => (index.has(ik(key)) ? ik(key) : 'other');
  const colorOf = (key: string): string => (pieceOf(key) === 'other' ? 'sother' : `s${String((index.get(ik(key)) ?? 0) + 1)}`);
  return { pieces, pieceOf, colorOf };
}
/** ไฮไลต์จากเมาส์และคีย์บอร์ด (Tab ไปที่แถว) */
const hover = (key: string, setActive: (k: string | null) => void, i: number) => ({ tabIndex: rovingTabIndex(i), onMouseEnter: () => setActive(key), onMouseLeave: () => setActive(null), onFocus: () => setActive(key), onBlur: () => setActive(null) });
const NOUN: Record<DiversificationGroup, [string, string]> = { sector: ['sector', 'sectors'], class: ['class', 'classes'], currency: ['currency', 'currencies'], region: ['region', 'regions'], country: ['country', 'countries'] };
const money = (c: 'THB' | 'USD', v: number): string => (c === 'THB' ? baht(v) : usd(v));

export function DiversificationPage({ onHoldings }: { onHoldings: () => void }) {
  const { today, accounts, entries, data, currency } = useInvest();
  const [basis, setBasis] = useState<DiversificationBasis>('value');
  // null = ยังไม่ได้เลือกเอง: ใช้ Sectors ถ้ามีหุ้นที่ใส่ sector ไม่งั้น Classes (เจ้าของสั่ง 3 ธ.ค. 2569)
  const [picked, setGroup] = useState<DiversificationGroup | null>(null);
  const built = useMemo(() => {
    if (data === null) return { view: null, missing: [], tickers: new Map<string, string>(), failed: false };
    try {
      const us = buildUsPortfolio(accounts, entries, data, today);
      return { view: buildDiversification(us, data.assets, currency, basis), missing: us.missingRate, tickers: new Map(us.rows.map((r) => [r.assetId, r.ticker])), failed: false };
    } catch (e) {
      if (e instanceof RangeError) return { view: null, missing: [], tickers: new Map<string, string>(), failed: true };
      throw e;
    }
  }, [accounts, entries, data, today, currency, basis]);
  const view = built.view;
  const group: DiversificationGroup = picked ?? (view?.hasSector ? 'sector' : 'class');

  return (
    <div className="invest-tab invest-analysis dv-page">
      <header className="an-head dz-head">
        <div>
          <h2 id="inv-diversification-title">Analytics · Diversification</h2>
          <p className="muted">How your US stocks are spread out, by market value (or by what you paid, with &ldquo;Buy in&rdquo;).</p>
        </div>
        <p className="dz-xray muted">
          <span className="dz-soon">Soon</span> X-Ray Funds
          <InfoTip label="About X-Ray Funds" tip="Looking inside the funds you hold needs automatic market data, which comes in a later phase." />
        </p>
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
        <section className="solid card an-card" aria-labelledby="dz-empty-title">
          <h2 id="dz-empty-title">No US stocks yet</h2>
          <p className="muted">Add a stock and record a purchase under Portfolio → Holdings, then come back to see how your portfolio is spread out.</p>
        </section>
      ) : (
        <>
          <MissingRateNotice trades={built.missing} tickerOf={(id) => built.tickers.get(id) ?? ''} />
          <HoldingsCard view={view} basis={basis} onBasis={setBasis} />
          <div className="iv-seg dz-groups" role="group" aria-label="Group by">
            {DIVERSIFICATION_GROUPS.map((g) => (
              <button key={g.id} type="button" className={`iv-seg-btn${group === g.id ? ' is-active' : ''}`} aria-pressed={group === g.id} onClick={() => setGroup(g.id)}>
                {g.label}
              </button>
            ))}
          </div>
          <GroupCard view={view} group={group} basis={basis} onBasis={setBasis} onHoldings={onHoldings} />
        </>
      )}
    </div>
  );
}

function BuyIn({ basis, onBasis }: { basis: DiversificationBasis; onBasis: (b: DiversificationBasis) => void }) {
  const id = useId();
  return (
    <span className="dz-check">
      <input id={id} type="checkbox" checked={basis === 'cost'} onChange={(e) => onBasis(e.target.checked ? 'cost' : 'value')} />
      <label htmlFor={id}>Buy in</label>
      <InfoTip label="About Buy in" tip="Shares by what you paid for the stocks you still hold, instead of their current market value." />
    </span>
  );
}

const noPriceNote = (view: DiversificationView): string => (view.basis === 'value' && view.noPrice.length > 0 ? ` No price: ${view.noPrice.join(', ')}. Enter a price on the Holdings page under Portfolio.` : '');
const unavailable = (view: DiversificationView) =>
  view.basis === 'value' && view.noPrice.length > 0
    ? `Shares are not shown: some stocks have no price. Cost is not used instead.${noPriceNote(view)}`
    : (view.incompleteReason === 'zero'
    ? 'Shares are not shown: the total is zero, so there is nothing to divide.'
    : view.basis === 'value'
      ? 'Shares are not shown: a stock you hold has no price, or an exchange rate is missing. Cost is not used instead.'
      : 'Shares are not shown: a stock you hold has a transaction without an exchange rate, or could not be calculated.') + noPriceNote(view);

function HoldingsCard({ view, basis, onBasis }: { view: DiversificationView; basis: DiversificationBasis; onBasis: (b: DiversificationBasis) => void }) {
  const [active, setActive] = useState<string | null>(null);
  const c = useInvest().currency;
  const d = donutFor(view.complete ? view.holdings.map((h) => ({ key: h.assetId, label: h.ticker, bps: h.bps ?? 0 })) : []);
  return (
    <section className="solid card an-card" aria-labelledby="dz-all-title">
      <div className="an-card-head">
        <div className="iv-card-title">
          <h2 id="dz-all-title">All holdings</h2>
          <InfoTip label="About All holdings" tip="Share of each stock you hold in your US stock portfolio." />
        </div>
        <BuyIn basis={basis} onBasis={onBasis} />
      </div>
      {!view.complete ? (
        <p className="muted">{unavailable(view)}</p>
      ) : (
        <div className="dv-pi-body">
          <Donut pieces={d.pieces} active={active} onActive={setActive} center={{ top: `${String(view.holdings.length)} holding${view.holdings.length === 1 ? '' : 's'}`, main: money(c, view.total ?? 0) }} ariaLabel="Share of each holding. The list has the same values." />
          <ul className="dz-list" aria-label={`Holdings. ${ROVING_HINT}`} onKeyDown={onRovingKeyDown}>
            {view.holdings.map((h, i) => (
              <li key={h.assetId} className={`${d.colorOf(h.assetId)}${active === d.pieceOf(h.assetId) ? ' is-active' : ''}`} {...hover(d.pieceOf(h.assetId), setActive, i)} aria-label={`${h.ticker} ${h.name}, ${percentBps(h.bps ?? 0)}`}>
                <span className="dz-dot" aria-hidden="true" />
                <span className="dz-badge">{h.ticker}</span>
                <span className="dz-name">{h.name}</span>
                <span className="dz-val num">{percentBps(h.bps ?? 0)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function GroupCard({ view, group, basis, onBasis, onHoldings }: { view: DiversificationView; group: DiversificationGroup; basis: DiversificationBasis; onBasis: (b: DiversificationBasis) => void; onHoldings: () => void }) {
  const [active, setActive] = useState<string | null>(null);
  const [showHoldings, setShowHoldings] = useState(false);
  const showId = useId();
  const c = useInvest().currency;
  const meta = DIVERSIFICATION_GROUPS.find((g) => g.id === group)!;
  const slices: DiversificationSlice[] = view.groups[group];
  const titleId = `dz-group-title-${group}`;
  const d = donutFor(view.complete ? slices.map((sl) => ({ key: sl.key, label: sl.label, bps: sl.bps ?? 0 })) : []);
  return (
    <section className="solid card an-card" aria-labelledby={titleId}>
      <div className="an-card-head">
        <div className="iv-card-title">
          <h2 id={titleId}>{meta.title}</h2>
          <InfoTip label={`About ${meta.title}`} tip={`Share of your US stocks by ${meta.label.toLowerCase()}.`} />
        </div>
        <span className="dz-opts">
          <BuyIn basis={basis} onBasis={onBasis} />
          <span className="dz-check">
            <input id={showId} type="checkbox" checked={showHoldings} onChange={(e) => setShowHoldings(e.target.checked)} />
            <label htmlFor={showId}>Show holdings</label>
          </span>
        </span>
      </div>
      {!view.hasSector && (
        <p className="muted small dz-nosector">
          No stock has a sector yet. You can choose one when you add a stock under{' '}
          <a
            className="dz-link"
            href={investUrl('portfolio/holdings', window.location)}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // เปิดแท็บใหม่ได้ตามปกติ
              e.preventDefault();
              onHoldings();
            }}
          >
            Portfolio → Holdings
          </a>
          .
        </p>
      )}
      {!view.complete ? (
        <p className="muted">{unavailable(view)}</p>
      ) : (
        <div className="dv-pi-body">
          <Donut
            pieces={d.pieces}
            active={active}
            onActive={setActive}
            center={{ top: `${String(slices.length)} ${NOUN[group][slices.length === 1 ? 0 : 1]}`, main: money(c, view.total ?? 0) }}
            ariaLabel={`Share by ${meta.label.toLowerCase()}. The list has the same values.`}
          />
          <ul className="dv-pi-list" aria-label={`${meta.label}. ${ROVING_HINT}`} onKeyDown={onRovingKeyDown}>
            {slices.map((s, i) => (
              <li key={s.key} className={`${d.colorOf(s.key)}${active === d.pieceOf(s.key) ? ' is-active' : ''}`} {...hover(d.pieceOf(s.key), setActive, i)} aria-label={`${s.label}, ${percentBps(s.bps ?? 0)} (${money(c, s.amount ?? 0)})${showHoldings && s.tickers.length > 0 ? `: ${s.tickers.join(", ")}` : ""}`}>
                <span className="dv-pi-name">{s.label}</span>
                <span className="dv-pi-val num">
                  {percentBps(s.bps ?? 0)} <span className="muted">({money(c, s.amount ?? 0)})</span>
                </span>
                <span className="dv-pi-track" aria-hidden="true">
                  <span style={{ width: `${barPercent(s.bps ?? 0, 10_000)}%` }} />
                </span>
                {showHoldings && <span className="dz-tickers muted small">{s.tickers.join(' · ')}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {group === 'sector' && <p className="muted small">Sectors you chose when adding each stock. Stocks without one are &ldquo;Not set&rdquo;. Automatic sector data comes in a later phase.</p>}
      {(group === 'region' || group === 'country') && <p className="muted small">Worked out from the exchange you bought on (NYSE or NASDAQ = United States). Other exchanges show as &ldquo;Unknown&rdquo;.</p>}
      {group === 'currency' && <p className="muted small">This page covers your US stocks, so every holding is in US dollars.</p>}
    </section>
  );
}
