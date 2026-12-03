import { useId, useMemo, useState } from "react";
import {
  buildGrowthView,
  growthRangesOf,
  monthsInRange,
  type GrowthRange,
} from "../../../app/investGrowth";
import { buildUsPortfolio } from "../../../app/usPortfolio";
import { CardUnavailable } from "../CardUnavailable";
import { useInvest } from "../InvestContext";
import { MissingRateNotice } from "../MissingRateNotice";
import { InfoTip } from "../Tip";
import { barPercent } from "../dashboard/dashboardView";
import { Dash } from "./Dash";
import { MonthlyReturnsCard } from "./MonthlyReturnsCard";
import { monthlyRowsOf } from "./analysisModel";
import { MONTHS_SHORT, signedPercentBps, toneOf } from "./format";
import "../dashboard/dashboard.css";
import "./analysis.css";

/**
 * Analytics · Growth (แบบร่าง docs/design/invest-v2/13-analytics-growth)
 * ตัวเลขทั้งหมดมาจาก buildGrowthView (src/app/investGrowth.ts · R25.4 ผลตอบแทนรายเดือน · R24.6 กำไรรายหุ้น) ไม่มีสูตรเงินในคอมโพเนนต์
 * Portfolio value / Portfolio performance / ตัวเทียบ S&P 500 / ช่วงสั้นของ Holdings performance ต้องใช้ราคารายวัน (เฟส B) จึงแสดงเป็นการ์ดรอข้อมูล
 */
export function GrowthPage() {
  const { today, accounts, entries, data, currency } = useInvest();
  const built = useMemo(() => {
    if (data === null)
      return {
        view: null,
        missing: [],
        tickers: new Map<string, string>(),
        failed: false,
      };
    try {
      const us = buildUsPortfolio(accounts, entries, data, today);
      return {
        view: buildGrowthView(data, today, currency),
        missing: us.missingRate,
        tickers: new Map(us.rows.map((r) => [r.assetId, r.ticker])),
        failed: false,
      };
    } catch (e) {
      if (e instanceof RangeError)
        return {
          view: null,
          missing: [],
          tickers: new Map<string, string>(),
          failed: true,
        };
      throw e;
    }
  }, [accounts, entries, data, today, currency]);
  const view = built.view;

  return (
    <div className="invest-tab invest-analysis gr-page">
      <header className="an-head">
        <h2 id="inv-growth-title">Analytics · Growth</h2>
        <p className="muted">
          How your US stocks have grown, from your recorded transactions and
          prices. Prices are never guessed.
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
      ) : view.months.length === 0 &&
        view.holdings.length === 0 &&
        !view.returnsFailed ? (
        <section
          className="solid card an-card"
          aria-labelledby="gr-empty-title"
        >
          <h2 id="gr-empty-title">No US stocks yet</h2>
          <p className="muted">
            Add a stock and record a purchase under Portfolio → Holdings, then
            come back to see how your portfolio has grown.
          </p>
        </section>
      ) : (
        <>
          <MissingRateNotice
            trades={built.missing}
            tickerOf={(id) => built.tickers.get(id) ?? ""}
          />
          <div className="gr-soon">
            <CardUnavailable id="gr-value" title="Portfolio value">
              A daily chart of your portfolio against what you put in, compared
              with an index such as the S&amp;P 500, needs daily prices.
            </CardUnavailable>
            <CardUnavailable id="gr-perf" title="Portfolio performance">
              Gain or loss over 7 days, 1 month, 1 year and more needs daily
              prices.
            </CardUnavailable>
          </div>
          <ReturnsCard
            months={view.months}
            years={view.years}
            failed={view.returnsFailed}
            today={today}
          />
          <HoldingsPerfCard holdings={view.holdings} currency={currency} />
        </>
      )}
    </div>
  );
}

const rangeLabel = (r: GrowthRange): string =>
  r === "all" ? "All" : r === "12m" ? "12 months" : r;

function ReturnsCard({
  months,
  years,
  failed,
  today,
}: {
  months: Parameters<typeof monthsInRange>[0];
  years: Record<string, number | null>;
  failed: boolean;
  today: string;
}) {
  const ranges = growthRangesOf(months);
  const [range, setRange] = useState<GrowthRange>("12m");
  const [details, setDetails] = useState(false);
  const tableId = useId();
  const shown = monthsInRange(
    months,
    ranges.includes(range) ? range : "12m",
    today,
  );
  const max = shown.reduce(
    (m, x) => (x.kind === "ok" ? Math.max(m, Math.abs(x.bps)) : m),
    0,
  );
  const dense = shown.length > 12;
  const okCount = shown.filter((m) => m.kind === "ok").length;
  const sparse = okCount < 2;
  const hasNa = shown.some((m) => m.kind === "na");
  const yearOf = (k: string): string =>
    k.slice(5, 7) === "01" || shown[0]?.month === k ? ` ${k.slice(2, 4)}` : "";
  return (
    <section className="solid card an-card" aria-labelledby="gr-ret-title">
      <div className="an-card-head">
        <div className="iv-card-title">
          <h2 id="gr-ret-title">Dynamics of portfolio returns (THB)</h2>
          <InfoTip
            label="About Dynamics of portfolio returns"
            tip="Return of each month, time-weighted by the dates cash moved in and out, in THB, including dividends after tax. Comparing with an index needs daily prices (later phase)."
          />
        </div>
        {ranges.length > 0 && (
          <div className="iv-seg" role="group" aria-label="Period">
            {ranges.map((r) => (
              <button
                key={r}
                type="button"
                className={`iv-seg-btn${range === r ? " is-active" : ""}`}
                aria-pressed={range === r}
                onClick={() => setRange(r)}
              >
                {rangeLabel(r)}
              </button>
            ))}
          </div>
        )}
      </div>
      {failed ? (
        <p className="muted" role="status">
          Monthly returns cannot be calculated: a transaction cannot be replayed
          (for example, a sale of more shares than you held). Check your
          transactions under Portfolio → Transactions.
        </p>
      ) : shown.length === 0 ? (
        <p className="muted">No returns to show yet.</p>
      ) : (
        <>
          {sparse && hasNa && (
            <p className="muted" role="status">
              Most months in this period cannot be calculated yet: a price or
              exchange rate is missing at the start or end of the month. Record
              more prices to fill the chart.
            </p>
          )}
          <div
            className={`gr-bars${dense ? " is-dense" : ""}${sparse ? " is-sparse" : ""}`}
            style={{
              gridTemplateColumns: `repeat(${String(shown.length)}, minmax(0, 1fr))`,
            }}
            role="img"
            aria-label="Monthly returns chart. The table under View details has the same values."
          >
            {shown.map((m) => (
              <div
                key={m.month}
                className={`gr-col${m.kind === "ok" ? ` is-${toneOf(m.bps)}` : ""}`}
              >
                <span className="gr-val num" aria-hidden="true">
                  {m.kind === "ok"
                    ? signedPercentBps(m.bps)
                    : m.kind === "na"
                      ? "—"
                      : ""}
                </span>
                <span className="gr-half gr-up">
                  {m.kind === "ok" && m.bps > 0 && (
                    <span
                      style={{
                        height: `${String(Math.max(barPercent(m.bps, max), 2))}%`,
                      }}
                    />
                  )}
                </span>
                <span className="gr-half gr-down">
                  {m.kind === "ok" && m.bps < 0 && (
                    <span
                      style={{
                        height: `${String(Math.max(barPercent(m.bps, max), 2))}%`,
                      }}
                    />
                  )}
                </span>
                <span className="gr-month muted" aria-hidden="true">
                  {MONTHS_SHORT[Number(m.month.slice(5, 7)) - 1]}
                  <span className="gr-yr">{yearOf(m.month)}</span>
                </span>
              </div>
            ))}
          </div>
          <p className="muted small">
            In THB. &ldquo;—&rdquo; means the month cannot be calculated (a
            price or exchange rate is missing). Empty months had no US stocks.
          </p>
        </>
      )}
      {!failed && (
        <button
          type="button"
          className="gr-details"
          aria-expanded={details}
          aria-controls={tableId}
          onClick={() => setDetails((d) => !d)}
        >
          {details ? "Hide details" : "View details"}
        </button>
      )}
      {!failed && (
        <div id={tableId} className="gr-ret-table" hidden={!details}>
          <MonthlyReturnsCard
            monthly={monthlyRowsOf({ months, years })}
            id="gr-mon-title"
            title="Monthly returns"
            level={3}
          />
        </div>
      )}
    </section>
  );
}

function HoldingsPerfCard({
  holdings,
  currency,
}: {
  holdings: readonly {
    assetId: string;
    ticker: string;
    name: string;
    bps: number | null;
  }[];
  currency: "THB" | "USD";
}) {
  const max = holdings.reduce(
    (m, h) => (h.bps === null ? m : Math.max(m, Math.abs(h.bps))),
    0,
  );
  return (
    <section className="solid card an-card" aria-labelledby="gr-hold-title">
      <div className="an-card-head">
        <div className="iv-card-title">
          <h2 id="gr-hold-title">Holdings performance ({currency})</h2>
          <InfoTip
            label="About Holdings performance"
            tip="Gain or loss of each stock you still hold: market value minus what you paid (including buy fees), as a percent of what you paid. Not including dividends or sold shares. In THB it also includes the exchange-rate change since you bought; in USD it does not."
          />
        </div>
        <span className="gr-period">
          <span className="muted">Period:</span>{" "}
          <span className="gr-chip">All time</span>
          <InfoTip
            label="About shorter periods"
            tip="Shorter periods (1 day to 5 years) need daily prices, which come in a later phase."
          />
        </span>
      </div>
      {holdings.length === 0 ? (
        <p className="muted">You do not hold any US stocks right now.</p>
      ) : (
        <ul className="gr-hold" aria-label="Gain or loss of each holding">
          {holdings.map((h) => (
            <li
              key={h.assetId}
              className={h.bps === null ? "" : `is-${toneOf(h.bps)}`}
            >
              <span className="gr-ticker" title={h.name}>
                {h.ticker}
                <span className="sr-only"> {h.name}</span>
              </span>
              <span className="gr-neg-side" aria-hidden="true">
                {h.bps !== null && h.bps < 0 && (
                  <span
                    style={{
                      width: `${String(Math.max(barPercent(h.bps, max), 1))}%`,
                    }}
                  />
                )}
              </span>
              <span className="gr-pos-side" aria-hidden="true">
                {h.bps !== null && h.bps > 0 && (
                  <span
                    style={{
                      width: `${String(Math.max(barPercent(h.bps, max), 1))}%`,
                    }}
                  />
                )}
              </span>
              <span className="gr-pct num">
                {h.bps === null ? (
                  <Dash why="No price or exchange rate for this stock" />
                ) : (
                  signedPercentBps(h.bps)
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
