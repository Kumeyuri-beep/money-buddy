import { useMemo } from 'react';
import { walletShares } from '../../domain/ledger/walletShares';
import type { Account, Entry } from '../../domain/ledger/types';
import { formatBaht, satang } from '../../domain/money/satang';

/** กระเป๋าเงิน (glass-lite): ยอดจริง + แถบสัดส่วน % ของกระเป๋าที่ไม่ติดลบ (คำนวณใน domain) */
export function Wallets({ accounts, entries, headingLevel = 2 }: { accounts: readonly Account[]; entries: readonly Entry[]; /** ค่าเริ่มต้น 2 · หน้าภาพรวม v2 บนคอมใช้ 3 */ headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  // ยอดเกินช่วงปลอดภัย (balanceOf โยน RangeError) ต้องไม่ทำให้ทั้งหน้าล้ม
  const result = useMemo(() => {
    try {
      return { wallets: walletShares(accounts, entries), tooLarge: false };
    } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      return { wallets: [], tooLarge: true }; // ไม่แสดงข้อความดิบของ error ให้ผู้ใช้
    }
  }, [accounts, entries]);
  const { wallets, tooLarge } = result;

  return (
    <section className="glass-lite card wallets" aria-labelledby="wallets-title">
      <Heading id="wallets-title">กระเป๋าเงิน</Heading>
      <div role="status">
        {tooLarge ? <p className="slip-warn">⚠ แสดงยอดกระเป๋าไม่ได้ เพราะมีรายการที่ยอดใหญ่ผิดปกติ ลองตรวจรายการที่ยอดสูงเกินจริง</p> : null}
      </div>
      {tooLarge ? null : wallets.length === 0 ? (
        <p className="muted">ยังไม่มีกระเป๋าเงิน</p>
      ) : (
        <ul className="wallet-list">
          {wallets.map((w) => (
            <li className="wallet" key={w.id}>
              <div className="wallet-head">
                <span className="wallet-name">{w.name}</span>
                <span className={`num wallet-balance ${w.negative ? 'value-warn' : ''}`}>
                  {formatBaht(satang(w.balance))}
                </span>
              </div>
              <div className="meter wallet-meter" aria-hidden="true">
                <div className="meter-fill" style={{ width: `${w.percent}%` }} />
              </div>
              <div className="muted small">
                {w.negative ? '⚠ ยอดติดลบ (ไม่นับในสัดส่วน)' : `${w.percent}% ของเงินในกระเป๋าที่ไม่ติดลบ`}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
