import { useId, useMemo, useState } from 'react';
import { baht } from '../../../app/bahtFormat';
import { buildDiversification, DIVERSIFICATION_GROUPS, type DiversificationBasis, type DiversificationGroup, type DiversificationSlice, type DiversificationView } from '../../../app/investDiversification';
import { buildUsPortfolio } from '../../../app/usPortfolio';
import { usd } from '../../../app/usdFormat';
import { formatBps, groupSmallShares } from '../../../domain/invest/allocation';
import { useInvest } from '../InvestContext';
import { MissingRateNotice } from '../MissingRateNotice';
import { InfoTip } from '../Tip';
import { Donut } from '../dashboard/PortfolioCard';
import { barPercent } from '../dashboard/dashboardView';
import '../dashboard/dashboard.css';
import './analysis.css';

/**
 * Analytics · Diversification (แบบร่าง docs/design/invest-v2/11-analytics-diversification)
 * ตัวเลขทั้งหมดมาจาก buildDiversification (src/app/investDiversification.ts · R17 allocateBps) ไม่มีสูตรเงินในคอมโพเนนต์
 * X-Ray Funds (หุ้นข้างในกองทุน) ต้องใช้ข้อมูลตลาด (เฟส B) จึงแสดงเป็น Soon
 */
const MAX_PIECES = 9;
const NOUN: Record<DiversificationGroup, [string, string]> = { sector: ['sector', 'sectors'], class: ['class', 'classes'], currency: ['currency', 'currencies'], region: ['region', 'regions'], country: ['country', 'countries'] };
const money = (c: 'THB' | 'USD', v: number): string => (c === 'THB' ? baht(v) : usd(v));

export function DiversificationPage() {
  const { today, accounts, entries, data, currency } = useInvest();
  const [basis, setBasis] = useState<DiversificationBasis>('value');
  const [group, setGroup] = useState<DiversificationGroup>('sector');
  const built = useMemo(() => {
    if (data === null) return { view: null, missing: [], failed: false };
    try {
      const us = buildUsPortfolio(accounts, entries, data, today);
      return { view: buildDiversification(us, data.assets, currency, basis), missing: us.missingRate, failed: false };
    } catch (e) {
      if (e instanceof RangeError) return { view: null, missing: [], failed: true };
      throw e;
    }
  }, [accounts, entries, data, today, currency, basis]);
  const view = built.view;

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
          <MissingRateNotice trades={built.missing} tickerOf={(id) => view.holdings.find((h) => h.assetId === id)?.ticker ?? ''} />
          <HoldingsCard view={view} basis={basis} onBasis={setBasis} />
          <div className="iv-seg dz-groups" role="group" aria-label="Group by">
            {DIVERSIFICATION_GROUPS.map((g) => (
              <button key={g.id} type="button" className={`iv-seg-btn${group === g.id ? ' is-active' : ''}`} aria-pressed={group === g.id} onClick={() => setGroup(g.id)}>
                {g.label}
              </button>
            ))}
          </div>
          <GroupCard view={view} group={group} basis={basis} onBasis={setBasis} />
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

const unavailable = (basis: DiversificationBasis) =>
  basis === 'value' ? 'Shares are not shown: a stock you hold has no price or exchange rate. Cost is not used instead.' : 'Shares are not shown: a stock you hold has a transaction without an exchange rate.';

function HoldingsCard({ view, basis, onBasis }: { view: DiversificationView; basis: DiversificationBasis; onBasis: (b: DiversificationBasis) => void }) {
  const [active, setActive] = useState<string | null>(null);
  const c = useInvest().currency;
  const pieces = view.complete ? groupSmallShares(view.holdings.map((h) => ({ key: h.assetId, bps: h.bps ?? 0 })), MAX_PIECES).map((s) => ({ key: s.key, label: s.key === 'other' ? 'Other' : (view.holdings.find((h) => h.assetId === s.key)?.ticker ?? s.key), bps: s.bps })) : [];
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
        <p className="muted">{unavailable(basis)}</p>
      ) : (
        <div className="dv-pi-body">
          <Donut pieces={pieces} active={active} onActive={setActive} center={{ top: `${String(view.holdings.length)} holding${view.holdings.length === 1 ? '' : 's'}`, main: money(c, view.total ?? 0) }} ariaLabel="Share of each holding. The list has the same values." />
          <ul className="dz-list">
            {view.holdings.map((h, i) => (
              <li key={h.assetId} className={`s${String((i % 7) + 1)}${active === h.assetId ? ' is-active' : ''}`} onMouseEnter={() => setActive(h.assetId)} onMouseLeave={() => setActive(null)}>
                <span className="dz-dot" aria-hidden="true" />
                <span className="dz-badge">{h.ticker}</span>
                <span className="dz-name">{h.name}</span>
                <span className="dz-val num">{formatBps(h.bps ?? 0)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function GroupCard({ view, group, basis, onBasis }: { view: DiversificationView; group: DiversificationGroup; basis: DiversificationBasis; onBasis: (b: DiversificationBasis) => void }) {
  const [active, setActive] = useState<string | null>(null);
  const [showHoldings, setShowHoldings] = useState(false);
  const showId = useId();
  const c = useInvest().currency;
  const meta = DIVERSIFICATION_GROUPS.find((g) => g.id === group)!;
  const slices: DiversificationSlice[] = view.groups[group];
  const titleId = `dz-group-title-${group}`;
  return (
    <section className="solid card an-card" aria-labelledby={titleId}>
      <div className="an-card-head">
        <div className="iv-card-title">
          <h2 id={titleId}>{meta.title}</h2>
        </div>
        <span className="dz-opts">
          <BuyIn basis={basis} onBasis={onBasis} />
          <span className="dz-check">
            <input id={showId} type="checkbox" checked={showHoldings} onChange={(e) => setShowHoldings(e.target.checked)} />
            <label htmlFor={showId}>Show holdings</label>
          </span>
        </span>
      </div>
      {!view.complete ? (
        <p className="muted">{unavailable(basis)}</p>
      ) : (
        <div className="dv-pi-body">
          <Donut
            pieces={slices.map((s) => ({ key: s.key, label: s.label, bps: s.bps ?? 0 }))}
            active={active}
            onActive={setActive}
            center={{ top: `${String(slices.length)} ${NOUN[group][slices.length === 1 ? 0 : 1]}`, main: money(c, view.total ?? 0) }}
            ariaLabel={`Share by ${meta.label.toLowerCase()}. The list has the same values.`}
          />
          <ul className="dv-pi-list">
            {slices.map((s, i) => (
              <li key={s.key} className={`s${String((i % 7) + 1)}${active === s.key ? ' is-active' : ''}`} onMouseEnter={() => setActive(s.key)} onMouseLeave={() => setActive(null)}>
                <span className="dv-pi-name">{s.label}</span>
                <span className="dv-pi-val num">
                  {formatBps(s.bps ?? 0)} <span className="muted">({money(c, s.amount ?? 0)})</span>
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
