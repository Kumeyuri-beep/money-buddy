import { buildUpcomingPanel, type FinanceInput } from '../../app/billsOverview';
import { thaiDayLabel } from '../../app/dates';
import { formatBaht, satang } from '../../domain/money/satang';

interface Props {
  finance: FinanceInput;
  today: string;
  onOpenBills: () => void;
  /** ค่าเริ่มต้น 2 · หน้าภาพรวม v2 บนคอมใช้ 3 */
  headingLevel?: 2 | 3;
}

/** บิลที่จะถึง (glass-lite): ยังไม่จ่ายและครบกำหนดถึงวันเงินเดือนถัดไป รวมวันนั้น (หรือ 30 วันข้างหน้าถ้ายังไม่ตั้งวันเงินเดือน) */
export function UpcomingBillsPanel({ finance, today, onOpenBills, headingLevel = 2 }: Props) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const panel = buildUpcomingPanel(finance, today);
  return (
    <section className="glass-lite card empty-panel" aria-labelledby="bills-title">
      <Heading id="bills-title">บิลที่จะถึง</Heading>
      {panel.kind === 'no-bills' ? (
        <>
          <div className="summary-empty">ยังไม่ได้ตั้งบิลประจำ</div>
          <button type="button" className="card-link" onClick={onOpenBills}>
            เพิ่มบิลประจำ →
          </button>
        </>
      ) : panel.kind === 'error' ? (
        <p role="status" className="small">⚠ 
          {panel.message}
        </p>
      ) : panel.kind === 'clear' ? (
        <>
          <div className="summary-empty">ไม่มีบิลค้างจ่ายในช่วงนี้</div>
          <button type="button" className="card-link" onClick={onOpenBills}>
            จัดการบิล →
          </button>
          {panel.invalidBills > 0 && (
            <p role="status" className="small">⚠ 
              มีบิล {panel.invalidBills} ใบข้อมูลผิด จึงยังไม่ถูกนับ ตรวจที่หน้า "บิลและเป้า"
            </p>
          )}
        </>
      ) : (
        <>
          <ul className="upcoming-list">
            {panel.items.map((u) => (
              <li key={`${u.bill.id}-${u.cycleMonth}`} className="upcoming-row">
                <span>
                  {u.bill.name}
                  <span className={u.overdue ? 'slip-warn small' : 'muted small'}>
                    {' '}
                    · {u.overdue ? 'เลยกำหนด ' : ''}
                    {thaiDayLabel(u.dueDate)}
                  </span>
                </span>
                <span className="num">{formatBaht(satang(u.bill.amount))}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            รวม {formatBaht(satang(panel.total))} ถึง {thaiDayLabel(panel.until)}
            {panel.hidden > 0 ? ` · ยังมีอีก ${panel.hidden} ใบ` : ''}
          </p>
          {panel.invalidBills > 0 && (
            <p role="status" className="small">⚠ 
              มีบิล {panel.invalidBills} ใบข้อมูลผิด จึงยังไม่ถูกนับ ตรวจที่หน้า "บิลและเป้า"
            </p>
          )}
          <button type="button" className="card-link" onClick={onOpenBills}>
            จัดการบิล →
          </button>
        </>
      )}
    </section>
  );
}
