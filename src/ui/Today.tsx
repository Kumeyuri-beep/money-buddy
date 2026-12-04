import type { Ledger } from '../storage/repository';
import { parseCashFlowView, type CashFlowView } from '../app/cashFlowView';
import { CashFlowSankey } from './overview/CashFlowSankey';
import { HomeBento } from './overview/HomeBento';
import { useDesktop } from './useDesktop';
import type { FinanceInput } from '../app/billsOverview';
import { ToolsPanel } from './overview/ToolsPanel';
import { UpcomingBillsPanel } from './overview/UpcomingBillsPanel';
import { RecentEntries } from './overview/RecentEntries';
import { BackupReminder } from './overview/BackupReminder';
import { StartGuide } from './overview/StartGuide';
import { DesktopKeepCards, SummaryCards } from './overview/SummaryCards';
import { Wallets } from './overview/Wallets';

interface TodayProps {
  ledger: Ledger;
  onAdd: () => void;
  onOpenLedger: () => void;
  finance: FinanceInput;
  onOpenBills: () => void;
  onOpenPortfolio: () => void;
  onOpenRetirement: () => void;
  onOpenAveraging: () => void;
  onOpenTax: () => void;
  /** "วันนี้" ตามเวลาไทย (YYYY-MM-DD) จาก App ซึ่งอัปเดตเองเมื่อข้ามเที่ยงคืน */
  today: string;
  /** แถบเตือนสำรองข้อมูล (ไม่ส่ง = ไม่แสดง) */
  backup?: { onDownload: () => void; onSnooze: () => void; note?: string };
  /** บันทึกมุมมองการ์ดเงินเข้า-ออกบนมือถือ (ไม่ส่ง = สลับได้แต่ไม่จำ) */
  onCashFlowView?: (view: CashFlowView) => Promise<void>;
}

export function Today({ ledger, onAdd, onOpenLedger, finance, onOpenBills, onOpenPortfolio, onOpenRetirement, onOpenAveraging, onOpenTax, today, backup, onCashFlowView }: TodayProps) {
  const { accounts, entries } = ledger;
  const desktop = useDesktop();
  const cashFlowView = parseCashFlowView(finance.settings.cashFlowView);

  // home v2 (คอม ≥1024px): Bento + Cash flow กลางหน้า + หมวดเด่น/รายการล่าสุด · แผงเดิมที่เหลืออยู่ด้านล่าง (รอเจ้าของตัดสินว่าจะเก็บไหม)
  // มือถือ/แท็บเล็ตใช้หน้าตาเดิมทุกอย่าง
  if (desktop) {
    // หัวข้อหน้า (h2.page-title) อยู่ใน HomeBento ("ภาพรวมเดือนนี้") · App ย้ายโฟกัสไปที่หัวข้อนี้ตอนเปลี่ยนหน้า
    return (
      <>
        <StartGuide entries={entries} finance={finance} onAdd={onAdd} onOpenBills={onOpenBills} />
        {backup && <BackupReminder entries={entries} settings={finance.settings} today={today} onDownload={backup.onDownload} onSnooze={backup.onSnooze} note={backup.note} />}
        <HomeBento accounts={accounts} entries={entries} settings={finance.settings} today={today} onAdd={onAdd} onOpenLedger={onOpenLedger} onOpenBills={onOpenBills} cashFlowView={cashFlowView} onCashFlowView={onCashFlowView} />
        {/* เจ้าของสั่ง 4 ธ.ค. 2569 (ข้อ H): เก็บ 3 แผง มูลค่าสุทธิ + กระเป๋า · ใช้ได้ต่อวัน + อยู่ได้กี่เดือน · บิลที่จะถึง · เอาแผงเครื่องมือออก (อยู่ใน Drawer) */}
        <section className="hv-more" aria-labelledby="hv-more-title">
          <h2 id="hv-more-title" className="hv-more-title">
            เงินที่มีและบิลที่จะถึง · ข้อมูล ณ วันนี้
          </h2>
          <div className="hv-keep">
            <DesktopKeepCards accounts={accounts} entries={entries} today={today} finance={finance} onOpenBills={onOpenBills} onAdd={onAdd} wallets={<Wallets accounts={accounts} entries={entries} headingLevel={3} />} />
            <div className="hv-keep-col">
              <UpcomingBillsPanel finance={finance} today={today} onOpenBills={onOpenBills} headingLevel={3} />
            </div>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <h2 className="page-title sr-only">ภาพรวม</h2>
      <StartGuide entries={entries} finance={finance} onAdd={onAdd} onOpenBills={onOpenBills} />
      {backup && <BackupReminder entries={entries} settings={finance.settings} today={today} onDownload={backup.onDownload} onSnooze={backup.onSnooze} note={backup.note} />}
      <SummaryCards accounts={accounts} entries={entries} today={today} finance={finance} onOpenLedger={onOpenLedger} onOpenBills={onOpenBills} onAdd={onAdd} />

      <CashFlowSankey accounts={accounts} entries={entries} today={today} view={cashFlowView} onViewChange={onCashFlowView} />

      <div className="row">
        <Wallets accounts={accounts} entries={entries} />
        <UpcomingBillsPanel finance={finance} today={today} onOpenBills={onOpenBills} />
      </div>

      <div className="row">
        <RecentEntries accounts={accounts} entries={entries} today={today} onAdd={onAdd} onOpenLedger={onOpenLedger} />
      </div>

      <ToolsPanel onOpenPortfolio={onOpenPortfolio} onOpenAveraging={onOpenAveraging} onOpenRetirement={onOpenRetirement} onOpenTax={onOpenTax} />
    </>
  );
}
