import { signed } from '../../../app/bahtFormat';
import { usd } from '../../../app/usdFormat';
import type { ProfitResult } from '../../../domain/invest/metrics';
import { barPercent, profitSourceRows, type SourceRow } from '../dashboard/dashboardView';
import { Dash } from './Dash';
import { toneOf } from './format';

/** เหตุผลสั้นของ "—" (ธงด้านล่างอธิบายเต็ม) */
const WHY: Record<NonNullable<SourceRow['why']>, string> = { price: 'Needs current prices', rate: 'Needs the latest exchange rate', priceRate: 'Needs current prices and the latest exchange rate', usd: 'Not applicable in the USD view' };

/** ข้อความธงไม่ครบ: สาเหตุ และสิ่งที่ต้องกรอก */
const FLAG_CAUSE: Record<NonNullable<SourceRow['why']>, string> = { price: 'a stock you hold has no price', rate: 'there is no latest exchange rate', priceRate: 'a stock you hold has no price and there is no latest exchange rate', usd: 'a stock you hold has no price' };
const FLAG_NEED: Record<NonNullable<SourceRow['why']>, string> = { price: 'current prices', rate: 'the latest rate', priceRate: 'current prices and the latest rate', usd: 'current prices' };

/** ป้ายอังกฤษของ 6 แหล่งกำไร (ป้ายไทยใน dashboardView ไม่ถูกใช้ที่นี่) */
const LABELS: Record<SourceRow['key'], string> = {
  priceUnrealized: 'Price gain (unsold)',
  priceRealized: 'Price gain (sold)',
  options: 'Options',
  dividendGross: 'Dividends (before tax)',
  fx: 'Currency effect',
  feesAndTax: 'Fees and tax withheld',
};

/**
 * การ์ด "Where the profit comes from": 6 แหล่งกำไรของ R24 เป็นแถบแนวนอน · ใช้ computeProfitSources (ผ่านโมเดล) + profitSourceRows + barPercent
 * ไม่มีสูตรเงินในคอมโพเนนต์ · ไม่ครบข้อมูล (ไม่มีราคา/อัตรา) = บอกเหตุผล ไม่มีเลขปลอม (R20.7) · ค่าบวกมี "+" กำกับ ไม่พึ่งสีอย่างเดียว
 */
export function ProfitSourcesCard({ profit, currency }: { profit: ProfitResult; currency: 'THB' | 'USD' }) {
  const rows = profitSourceRows(profit, currency);
  const src = currency === 'THB' ? profit.thb : profit.usd;
  const partial = rows !== null && src === null;
  // ขาดราคา: แถวที่หายอาจเป็นแหล่งใหญ่สุด แถบเทียบกันจะหลอกตา จึงซ่อนแถบทั้งชุด (เหลือตัวเลข)
  const max = rows === null ? 0 : rows.reduce((m, x) => Math.max(m, Math.abs(x.value ?? 0)), 0);
  const totalWhy = rows?.find((x) => x.key === 'priceUnrealized')?.why ?? 'price';
  const fmt = (n: number) => (currency === 'THB' ? signed(n) : n > 0 ? `+${usd(n)}` : usd(n));
  return (
    <section className="solid card an-card" aria-labelledby="an-src-title">
      <h2 id="an-src-title">Where the profit comes from</h2>
      {rows === null ? (
        <p className="muted" role="status">
          Not shown yet: a transaction has no exchange rate for its date, so cost and sold profit are not correct yet.
        </p>
      ) : (
        <>
          <ul className="an-bars an-srcbars">
            {rows.map((r) => {
              return (
                <li key={r.key}>
                  <div className="an-bar-head">
                    <span>{LABELS[r.key]}</span>
                    <span className={r.value === null ? 'num' : `num an-${toneOf(r.value)}`}>
                      {r.value === null ? <Dash why={WHY[r.why ?? 'usd']} /> : fmt(r.value)}
                    </span>
                  </div>
                  {!partial && (
                    <div className="an-bar" aria-hidden="true">
                      <span className={r.value !== null && r.value < 0 ? 'an-bar-neg' : undefined} style={{ width: `${r.value === null ? 0 : barPercent(r.value, max)}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <dl className="avg-result an-src-total">
            <div>
              <dt>Total profit ({currency === 'THB' ? 'THB' : 'USD'})</dt>
              <dd className={src === null ? 'num' : `num an-${toneOf(src.total)}`}>{src === null ? <Dash why={WHY[totalWhy]} /> : fmt(src.total)}</dd>
            </div>
          </dl>
          {src === null ? (
            <p className="muted small" role="status">
              <span aria-hidden="true">⚠ </span>Incomplete: {FLAG_CAUSE[totalWhy]}. Sold profit, options, dividends, fees and tax are shown; unsold gain{currency === 'THB' ? ', currency effect' : ''} and the total need {FLAG_NEED[totalWhy]}.
            </p>
          ) : (
            <p className="muted small">The sources add up to total profit. Currency effect applies to the THB view only.</p>
          )}
        </>
      )}
    </section>
  );
}
