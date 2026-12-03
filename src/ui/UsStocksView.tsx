import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { investError, investProblem } from './invest/investError';
import { useDesktop } from './useDesktop';
import { baht, signed } from '../app/bahtFormat';
import { formatDateEn } from '../app/dateEn';
import { newId } from '../app/ids';
import { linkedCashAccountId, usTradeToForm } from '../app/tradeEditForm';
import { buildFxExchange, buildUsTradeRecord, emptyFxExchangeForm, emptyUsTradeForm, parseFxRate, type FxExchangeForm, type UsFormError, type UsTradeForm, type UsTradeKind } from '../app/usForms';
import { rateNotSavedText, savePriceAndRate } from '../app/savePriceAndRate';
import { fxRateText, usd, usdPrice, usdSigned } from '../app/usdFormat';
import { EditImpact } from './invest/transactions/EditImpact';
import { buildUsPortfolio, type UsStockRow } from '../app/usPortfolio';
import { formatBps } from '../domain/invest/allocation';
import { validSector } from '../domain/invest/categories';
import { GICS_SECTORS } from '../domain/invest/categoriesView';
import { previewTradeEdit, type EditSide, type TradeEditPreview } from '../domain/invest/editImpact';
import { suggestWithholding } from '../domain/invest/fx';
import { INSTRUMENT_EXCHANGES, assetCurrency, emptyInvestments, type InvestmentData, type TradeRecord } from '../domain/invest/types';
import { formatUnits, parsePriceMicro } from '../domain/invest/units';
import type { Account, Entry } from '../domain/ledger/types';
import { formatMicro } from '../domain/money/micro';
import { nextCreatedAt } from '../storage/repository';
import { useRepository } from './RepositoryContext';

interface Props {
  today: string;
  accounts: readonly Account[];
  entries: readonly Entry[];
  /** กระเป๋าเงินสดบาทที่ใช้แลกเงินได้ (ป้ายเงินใช้จ่ายเท่านั้น · กระเป๋าที่ติดป้ายเงินลงทุนถูกซ่อน ดู backlog ใน HANDOFF) */
  wallets: readonly { id: string; name: string }[];
  onLedgerChanged: () => void;
  /** (หน้า Portfolio → Holdings ของ /invest) สั่งเปิดฟอร์มจากภายนอก: nonce เปลี่ยน = เปิดใหม่ · ฟอร์มและการบันทึกใช้ของเดิมทั้งหมด */
  request?: UsStocksRequest;
  /** ซ่อนหัวหน้าและตารางถือครองเดิม (หน้า Holdings ใหม่มีหัวและตารางของตัวเอง) · ฟอร์ม/เงินสด USD/แลกเงินยังอยู่ครบ */
  hideList?: boolean;
  /** (หน้า Portfolio → Transactions ของ /invest) แสดงเฉพาะฟอร์มที่เปิดด้วย request: ซ่อนหัวหน้า การ์ดเงินสด/เรต รายการล่าสุด และคำเตือน (หน้าใหม่มีของตัวเองแล้ว) */
  formsOnly?: boolean;
}

export type UsStocksRequest = { nonce: number } & ({ panel: 'stock' } | { panel: 'exchange' } | { panel: 'cash' } |{ panel: 'trade'; assetId: string; kind?: UsTradeKind } | { panel: 'price'; assetId: string } | { panel: 'sector'; assetId: string } | { panel: 'edit'; tradeId: string });

type Panel =
  | { type: 'exchange' }
  | { type: 'stock' }
  | { type: 'cash' }
  | { type: 'trade'; assetId: string; kind: UsTradeKind; /** มี = กำลังแก้รายการนี้ (ฟอร์มเดียวกับ Add เติมค่าเดิม · บันทึกผ่าน replaceTrade) */ editId?: string }
  | { type: 'price'; assetId: string }
  /** แก้ sector ของหุ้นที่มีอยู่ (บนคอม · บันทึกผ่าน saveCategories ช่องทางเดียวกับตอนเพิ่มหุ้น ไม่แตะฐานข้อมูลส่วนอื่น) */
  | { type: 'sector'; assetId: string }
  | null;

function StockShell({ desktop, onClose, children, labelledBy = 'us-stock-title' }: { desktop: boolean; onClose: () => void; children: ReactNode; labelledBy?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal(); // modal: โฟกัสถูกกักในกรอบ · Esc ปิด · พื้นหลังกดไม่ได้
  }, []);
  if (!desktop) {
    return (
      <section className="solid card" aria-labelledby={labelledBy}>
        {children}
      </section>
    );
  }
  return (
    <dialog
      ref={ref}
      className="entry-dialog"
      aria-labelledby={labelledBy}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="entry-form">{children}</div>
    </dialog>
  );
}

const KIND_LABEL: Record<UsTradeKind, string> = { buy: 'Buy', sell: 'Sell', dividend: 'Dividend' };

/** ค่าที่ยังไม่มีข้อมูล: แสดง "—" ให้ตา และบอกโปรแกรมอ่านหน้าจอเป็นข้อความ */
function Dash() {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">No data</span>
    </>
  );
}

/** ระหว่างบันทึก ช่องกรอกทุกช่องอ่านอย่างเดียว (ยังโฟกัสและอ่านค่าได้ ต่างจาก disabled) */
const FieldsBusy = createContext(false);

function Field(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  type?: string;
  placeholder?: string;
  /** ช่องข้อความ (ชื่อ ticker หมายเหตุ) ใช้แป้นพิมพ์ปกติ · ช่องตัวเลขใช้แป้นทศนิยม */
  text?: boolean;
}) {
  const { id, label, value, onChange, error, hint, type, placeholder, text } = props;
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined;
  const busy = useContext(FieldsBusy);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type ?? 'text'}
        inputMode={type === 'date' || text ? undefined : 'decimal'}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        readOnly={busy || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && (
        <p id={`${id}-hint`} className="muted small">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="avg-err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const errOf = <F extends string>(errors: UsFormError<F>[], field: F): string | undefined => (() => { const f = errors.find((e) => e.field === field); return f ? investProblem(f) : undefined; })();

/** แท็บ "หุ้นสหรัฐ": หุ้นสกุล USD (หุ้นเศษส่วนได้) แลกเงินบาท↔USD ราคา/อัตรากรอกเอง (A3-2 · R20) */
export function UsStocksView({ today, accounts, entries, wallets, onLedgerChanged, request, hideList, formsOnly }: Props) {
  const repo = useRepository();
  const [data, setData] = useState<InvestmentData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** กำลังบันทึกจากฟอร์มที่เปิดอยู่ (ไม่นับการลบรายการในตาราง) */
  const formBusy = busy && !deleting;
  const [panel, setPanel] = useState<Panel>(null);
  const desktop = useDesktop();
  const [confirmDelete, setConfirmDelete] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const [exForm, setExForm] = useState<FxExchangeForm>(emptyFxExchangeForm(today));
  const [exErrors, setExErrors] = useState<UsFormError<keyof FxExchangeForm>[]>([]);
  const [walletId, setWalletId] = useState('');
  const [cashId, setCashId] = useState('');
  const [stockForm, setStockForm] = useState({ name: '', ticker: '', exchange: 'NASDAQ', sector: '' });
  const [stockError, setStockError] = useState('');
  const [sectorForm, setSectorForm] = useState('');
  const [sectorError, setSectorError] = useState('');
  const [cashName, setCashName] = useState('USD cash');
  const [cashError, setCashError] = useState('');
  const [tradeForm, setTradeForm] = useState<UsTradeForm>(emptyUsTradeForm('', 'buy', today));
  const [tradeErrors, setTradeErrors] = useState<UsFormError<keyof UsTradeForm>[]>([]);
  const [priceForm, setPriceForm] = useState({ date: today, price: '', fxRate: '' });
  const [priceError, setPriceError] = useState('');
  /** ขั้น "ตรวจผลกระทบ" ของการแก้รายการ: รายการใหม่ที่สร้างจากฟอร์ม + ตัวเลขก่อน→หลัง (ยังไม่บันทึกจนกว่าจะกดยืนยัน) */
  const [review, setReview] = useState<{ trade: TradeRecord; before: EditSide; after: EditSide } | null>(null);
  const [editProblemText, setEditProblemText] = useState('');
  /** ข้อความผิดพลาดอยู่ท้ายฟอร์ม: จอเตี้ยอาจอยู่ใต้ขอบหรือถูกแถบปุ่มบัง จึงเลื่อนเข้ากลาง dialog เมื่อแสดง (ref คงที่ ไม่เลื่อนซ้ำตอนพิมพ์ · ไม่ย้ายโฟกัส) */
  const showProblem = useCallback((el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'center' }), []);

  const load = useCallback(async () => {
    try {
      setData(await repo.loadInvestments());
      setLoadError('');
    } catch (e) {
      setLoadError(investError(e));
    }
  }, [repo]);
  useEffect(() => {
    void load();
  }, [load]);

  const view = useMemo(() => buildUsPortfolio(accounts, entries, data ?? emptyInvestments(), today), [accounts, entries, data, today]);
  const usdTrades = useMemo(() => {
    const own = new Map((data?.assets ?? []).filter((a) => assetCurrency(a) === 'USD').map((a) => [a.id, a]));
    return (data?.trades ?? [])
      .filter((t) => own.has(t.assetId))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 30)
      .map((t) => ({ t, asset: own.get(t.assetId)! }));
  }, [data]);

  const cashAccounts = view.cash;
  const activeCash = cashAccounts.find((c) => c.accountId === cashId)?.accountId ?? cashAccounts[0]?.accountId ?? '';
  const activeWallet = wallets.find((w) => w.id === walletId)?.id ?? wallets[0]?.id ?? '';

  useEffect(() => {
    if (panel) headingRef.current?.focus();
  }, [panel, desktop]);

  // ระหว่างบันทึกราคา/อัตรา ห้ามปิดหรือเปลี่ยนฟอร์ม: ข้อความผลการบันทึกอยู่ในฟอร์มนี้ ปิดไปผู้ใช้จะไม่รู้ผล
  // ฟอร์มที่บันทึกแล้วแสดงผลในตัวฟอร์มเอง (ราคา/อัตรา · sector): ระหว่างบันทึกห้ามปิดหรือเปิดฟอร์มอื่นทับ
  const savingLocked = formBusy && (panel?.type === 'price' || panel?.type === 'sector');
  // นับครั้งที่ถูกกัน: ข้อความสลับมีช่องว่างท้าย ทำให้ role=status ประกาศซ้ำเมื่อลองเปิดอีกรอบ
  const [blockedNote, setBlockedNote] = useState(0);
  useEffect(() => {
    if (!busy) setBlockedNote(0);
  }, [busy]);
  /** ฟอร์มราคากำลังบันทึก: ไม่เปิดฟอร์มอื่น กลับไปที่หัวข้อฟอร์มเดิม และบอกเหตุผลผ่าน role=status */
  const stayWhileSaving = () => {
    setBlockedNote((n) => n + 1);
    headingRef.current?.focus();
  };
  const open = (next: Panel, opener?: HTMLElement) => {
    if (savingLocked) return stayWhileSaving();
    openerRef.current = opener ?? null;
    setMessage(null);
    setPanel(next);
  };
  const close = () => {
    setPanel(null);
    setReview(null);
    setEditProblemText('');
    const el = openerRef.current;
    if (el && el.isConnected) window.setTimeout(() => el.focus(), 0);
  };
  const dismiss = () => {
    if (!savingLocked) close();
  };
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !(e.target instanceof HTMLSelectElement)) dismiss();
  };
  const finish = async (text: string) => {
    await load();
    onLedgerChanged();
    setMessage({ text, kind: 'ok' });
    close();
  };
  const fail = (e: unknown) => setMessage({ text: investError(e), kind: 'error' });

  const submitExchange = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const r = buildFxExchange(exForm, newId('fx'), nextCreatedAt(), today);
    if (!r.ok) return setExErrors(r.errors);
    setExErrors([]);
    setBusy(true);
    try {
      await repo.recordFxExchange({ exchange: r.exchange, walletId: activeWallet, cashAccountId: activeCash });
      setExForm(emptyFxExchangeForm(today));
      await finish('Currency exchange saved');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const submitCash = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (cashName.trim() === '') return setCashError('Enter a name for the USD cash account');
    setCashError('');
    setBusy(true);
    try {
      await repo.addUsdCash({ id: newId('usd-cash'), name: cashName });
      await finish('USD cash account created');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  /** บันทึก sector ของหุ้นที่มีอยู่ · ว่าง = ล้างค่า · อ่านหมวดล่าสุดมาส่งกลับตามเดิม (ไม่ทับหมวดที่แก้จากที่อื่น) เหมือนตอนเพิ่มหุ้น */
  const submitSector = async (e: FormEvent, assetId: string) => {
    e.preventDefault();
    if (busy) return;
    const sector = sectorForm.trim();
    if (sector !== '' && !validSector(sector)) return setSectorError('Sector must be 1-60 characters. Leave it empty to clear it.');
    setSectorError('');
    setBusy(true);
    try {
      const latest = await repo.loadInvestments();
      await repo.saveCategories(latest.categories ?? [], [{ assetId, sector: sector === '' ? null : sector }]);
      const name = stockRow(assetId)?.ticker ?? '';
      await finish(`${sector === '' ? 'Sector cleared' : 'Sector saved'}${name ? ` for ${name}` : ''}`);
    } catch (err) {
      setSectorError(investError(err)); // อยู่ติดปุ่ม Save ฟอร์มยังเปิด ค่าที่กรอกยังอยู่
    } finally {
      setBusy(false);
    }
  };

  const submitStock = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (stockForm.name.trim() === '' || stockForm.ticker.trim() === '') return setStockError('Enter the stock name and ticker (for example, AAPL)');
    const sector = stockForm.sector.trim();
    if (sector !== '' && !validSector(sector)) return setStockError('Sector must be 1-60 characters without control characters (leave it empty if you are not sure)');
    setStockError('');
    setBusy(true);
    try {
      const asset = await repo.addUsdStock({ id: newId('usstock'), name: stockForm.name, ticker: stockForm.ticker, exchange: stockForm.exchange });
      setStockForm({ name: '', ticker: '', exchange: stockForm.exchange, sector: '' });
      let text = 'Stock added';
      if (sector !== '') {
        // sector (ไม่บังคับ) เก็บผ่าน saveCategories: อ่านหมวดล่าสุดมาส่งกลับตามเดิม (ไม่ให้ทับหมวดที่แก้จากที่อื่น) · บันทึกไม่ได้ = หุ้นยังอยู่ แจ้งผู้ใช้
        try {
          const latest = await repo.loadInvestments();
          await repo.saveCategories(latest.categories ?? [], [{ assetId: asset.id, sector }]);
        } catch (e) {
          text = `Stock added, but the sector was not saved: ${investError(e)}`;
        }
      }
      await finish(text);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const openTrade = (row: UsStockRow, kind: UsTradeKind, opener: HTMLElement) => {
    setTradeForm(emptyUsTradeForm(row.assetId, kind, today, view.fx ? formatMicro(view.fx.rateMicro) : ''));
    setTradeErrors([]);
    open({ type: 'trade', assetId: row.assetId, kind }, opener);
  };

  /** เปิดฟอร์มแก้รายการที่บันทึกแล้ว: ฟอร์มเดียวกับ Add เติมค่าเดิม · เงินสด USD เริ่มที่บัญชีที่รายการเดิมใช้ */
  const openEdit = (tradeId: string, opener?: HTMLElement) => {
    const old = data?.trades.find((t) => t.id === tradeId);
    const asset = old ? data?.assets.find((a) => a.id === old.assetId) : undefined;
    if (!old || !asset) return setMessage({ text: 'This transaction no longer exists. Reload the page and try again.', kind: 'error' });
    setTradeForm(usTradeToForm(old));
    setTradeErrors([]);
    setReview(null);
    setEditProblemText('');
    const linked = linkedCashAccountId(entries.find((en) => en.id === old.entryId), asset.accountId, accounts);
    setCashId(linked ?? ''); // ไม่พบบัญชีเดิม: ไม่ใช้ค่าที่ค้างจากฟอร์มอื่น (activeCash ใช้บัญชีแรก ผู้ใช้เลือกเองได้)
    open({ type: 'trade', assetId: old.assetId, kind: old.kind as UsTradeKind, editId: old.id }, opener);
  };

  const submitTrade = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const r = buildUsTradeRecord(tradeForm, newId('trade'), nextCreatedAt(), today);
    if (!r.ok) return setTradeErrors(r.errors);
    setTradeErrors([]);
    if (panel?.type === 'trade' && panel.editId !== undefined) {
      // แก้รายการ: ตรวจกติกาและแสดงผลกระทบก่อน-หลัง ยังไม่บันทึก (กดยืนยันในขั้นถัดไป)
      const preview: TradeEditPreview = previewTradeEdit({ trades: (data?.trades ?? []).filter((t) => t.assetId === panel.assetId), oldId: panel.editId, next: r.trade, usd: true });
      if (!preview.ok) return setEditProblemText(investProblem(preview.problem));
      setEditProblemText('');
      return setReview({ trade: r.trade, before: preview.before, after: preview.after });
    }
    setBusy(true);
    try {
      await repo.recordTradeFx({ trade: r.trade, cashAccountId: activeCash });
      await finish(`${KIND_LABEL[tradeForm.kind as UsTradeKind]} saved`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  /** ขั้นตรวจผลกระทบ → กลับฟอร์ม (ปุ่ม Back และ Esc) ค่าที่กรอกยังอยู่ · กำลังบันทึกอยู่ = ไม่ทำอะไร */
  const backToForm = () => {
    if (busy) return;
    setReview(null);
    headingRef.current?.focus();
  };

  const confirmEdit = async () => {
    if (busy || !review || panel?.type !== 'trade' || panel.editId === undefined) return;
    setBusy(true);
    try {
      await repo.replaceTrade({ oldId: panel.editId, trade: review.trade, cashAccountId: activeCash });
      await finish('Transaction updated');
    } catch (err) {
      setReview(null); // ชนกัน/ผิดกติกาจากฐานข้อมูล: กลับไปฟอร์มพร้อมข้อความ
      headingRef.current?.focus(); // ปุ่มที่โฟกัสอยู่หายไปกับขั้นตรวจผลกระทบ
      setEditProblemText(investError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitPrice = async (e: FormEvent, assetId: string) => {
    e.preventDefault();
    if (busy) return;
    const hasPrice = priceForm.price.trim() !== '';
    const hasFx = priceForm.fxRate.trim() !== '';
    if (!hasPrice && !hasFx) return setPriceError('Enter a stock price or an exchange rate (at least one)');
    let priceMicro = 0;
    let rateMicro = 0;
    try {
      if (hasPrice) priceMicro = parsePriceMicro(priceForm.price);
    } catch (err) {
      return setPriceError(investError(err, 'Invalid price'));
    }
    if (hasFx) {
      const fx = parseFxRate(priceForm.fxRate);
      if (!fx.ok) return setPriceError(investProblem(fx));
      rateMicro = fx.rateMicro;
    }
    if (priceForm.date > today) return setPriceError('Cannot record a future date');
    if (hasFx && activeCash === '') return setPriceError('You need a USD cash account before you can record an exchange rate');
    setPriceError('');
    setMessage(null);
    setBusy(true);
    try {
      const { rateError } = await savePriceAndRate(repo, {
        ...(hasPrice ? { price: { assetId, date: priceForm.date, priceMicro } } : {}),
        ...(hasFx ? { rate: { accountId: activeCash, date: priceForm.date, rateMicro } } : {}),
      });
      if (rateError === undefined) await finish('Price/rate saved');
      else {
        await load();
        onLedgerChanged();
        setPriceError(rateNotSavedText(rateError, investError(rateError))); // อยู่ติดปุ่ม Save ฟอร์มยังเปิด
      }
    } catch (err) {
      setPriceError(investError(err)); // อยู่ติดปุ่ม Save เช่นกัน
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async (kind: 'trade' | 'exchange', id: string) => {
    if (busy) return;
    setBusy(true);
    setDeleting(true);
    try {
      if (kind === 'trade') await repo.deleteTrade(id);
      else await repo.deleteFxExchange(id);
      setConfirmDelete('');
      await load();
      onLedgerChanged();
      setMessage({ text: 'Entry deleted', kind: 'ok' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setDeleting(false);
    }
  };

  const t = view.totals;
  const noValue = view.rows.some((r) => r.units > 0n && r.valueThb === null);
  const stockRow = (id: string): UsStockRow | undefined => view.rows.find((r) => r.assetId === id);
  // คำสั่งเปิดฟอร์มจากภายนอก (ทำครั้งเดียวต่อ nonce · รอข้อมูลโหลดก่อนเมื่อต้องรู้ว่าหุ้นตัวไหน)
  const handledRequest = useRef(0);
  const requestReady = request !== undefined && (request.panel === 'stock' || request.panel === 'exchange' || request.panel === 'cash' || data !== null);
  useEffect(() => {
    if (!request || !requestReady || handledRequest.current === request.nonce) return;
    handledRequest.current = request.nonce;
    if (savingLocked) {
      stayWhileSaving(); // ฟอร์มเดิมกำลังบันทึก: ไม่รับคำสั่งเปิดใหม่ และไม่ล้างค่าที่กรอก
      return;
    }
    if (request.panel === 'stock' || request.panel === 'exchange' || request.panel === 'cash') {
      open({ type: request.panel });
      return;
    }
    if (request.panel === 'edit') {
      openEdit(request.tradeId, document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
      return;
    }
    const row = view.rows.find((r) => r.assetId === request.assetId);
    if (!row) return;
    if (request.panel === 'trade') {
      openTrade(row, request.kind ?? 'buy', document.activeElement instanceof HTMLElement ? document.activeElement : document.body);
    } else if (request.panel === 'sector') {
      setSectorForm(data?.assets.find((a) => a.id === row.assetId)?.sector ?? '');
      setSectorError('');
      open({ type: 'sector', assetId: row.assetId }, document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
    } else {
      setPriceForm({ date: today, price: '', fxRate: '' });
      setPriceError('');
      open({ type: 'price', assetId: row.assetId }, document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, requestReady]);
  const tradeKind = panel?.type === 'trade' ? (tradeForm.kind as UsTradeKind) : 'buy';
  const form = tradeForm;
  const setT = (patch: Partial<UsTradeForm>) => setTradeForm((f) => ({ ...f, ...patch }));
  const exSet = (patch: Partial<FxExchangeForm>) => setExForm((f) => ({ ...f, ...patch }));
  const exPreview = (() => {
    const r = buildFxExchange(exForm, 'preview', 'preview', today);
    return r.ok ? fxRateText(r.rateMicro) : null;
  })();

  return (
    <div className="us-stocks">
      {/* ประกาศสถานะให้โปรแกรมอ่านหน้าจอ: ชื่อปุ่มที่เปลี่ยนเป็น Saving… ขณะโฟกัสอยู่ไม่ถูกอ่านเสมอ */}
      <p className="sr-only" role="status">
        {blockedNote > 0 ? `Still saving the ${panel?.type === 'sector' ? 'sector' : 'price/rate'}. Wait until it finishes, then open the other form.${blockedNote % 2 === 0 ? '\u00a0' : ''}` : formBusy && panel ? 'Saving…' : ''}
      </p>
      <FieldsBusy.Provider value={formBusy}>
      {!formsOnly && (
      <div className="page-header">
        <h2 className="page-title">US stock portfolio</h2>
        <p className="muted">USD-denominated stocks (fractional shares supported), THB↔USD currency exchange. Prices and exchange rates are entered manually.</p>
      </div>
      )}

      <div role="status">{message?.kind === 'ok' && <p className="muted">{message.text}</p>}</div>
      <div role="alert">{message?.kind === 'error' && <p className="form-error">{message.text}</p>}</div>
      {loadError !== '' && (
        <div role="alert">
          <p className="form-error">Could not load US stock data: {loadError}</p>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {!formsOnly && view.negativeCash.length > 0 && (
        <div className="notice" role="alert" aria-labelledby="us-neg-title">
          <p id="us-neg-title">
            <strong>USD cash is negative</strong>
          </p>
          {view.negativeCash.map((c) => (
            <p key={c.accountId} className="small">
              {c.name}: {usd(c.cents)} · not enough dollars: record another currency exchange, or review the exchange/buy entries so the balance is not negative (this can happen when you delete an exchange whose dollars were already used to buy stock, or when a purchase exceeds the cash).
            </p>
          ))}
        </div>
      )}

      {!formsOnly && (
      <section className="glass-lite card" aria-labelledby="us-cash-title">
        <h2 id="us-cash-title">USD cash and exchange rate</h2>
        {cashAccounts.length === 0 ? (
          <p className="muted">No USD cash account yet. Create one first, then exchange baht into dollars to buy stock.</p>
        ) : (
          <dl className="avg-result">
            {cashAccounts.map((c) => (
              <div key={c.accountId}>
                <dt>{c.name}</dt>
                <dd className="num">{usd(c.cents)}</dd>
              </div>
            ))}
            <div>
              <dt>Latest rate entered</dt>
              <dd className="num">{view.fx ? fxRateText(view.fx.rateMicro) : <Dash />}</dd>
            </div>
          </dl>
        )}
        {view.fx?.stale && (
          <p className="muted small" role="status">
            Exchange rate is {view.fx.days} days old (as of {formatDateEn(view.fx.date)}); the THB value may be inaccurate
          </p>
        )}
        <div className="dialog-actions">
          {cashAccounts.length === 0 ? (
            <button type="button" className="btn btn-primary btn-small" onClick={(e) => open({ type: 'cash' }, e.currentTarget)}>
              Create USD cash account
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-small" onClick={(e) => open({ type: 'exchange' }, e.currentTarget)}>
              Exchange currency
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-small" onClick={(e) => open({ type: 'stock' }, e.currentTarget)}>
            Add stock
          </button>
        </div>
      </section>
      )}

      {panel?.type === 'cash' && (
        <section className="solid card" aria-labelledby="us-cashnew-title" onKeyDown={closeOnEscape}>
          <h2 id="us-cashnew-title" ref={headingRef} tabIndex={-1}>
            Create USD cash account
          </h2>
          <form onSubmit={submitCash} className="settings-form" noValidate>
            <Field id="us-cash-name" text label="Account name" value={cashName} onChange={setCashName} error={cashError} />
            <p className="muted small">This is a USD investment account. It starts at 0 and is not counted as everyday spending money.</p>
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-small" aria-disabled={busy || undefined}>
                {formBusy ? 'Saving…' : 'Create account'}
              </button>
            </div>
          </form>
        </section>
      )}

      {panel?.type === 'exchange' && (
        <section className="solid card" aria-labelledby="us-ex-title" onKeyDown={closeOnEscape}>
          <h2 id="us-ex-title" ref={headingRef} tabIndex={-1}>
            Exchange currency
          </h2>
          <form onSubmit={submitExchange} className="settings-form" noValidate>
            <div className="field-row">
              <div className="field">
                <label htmlFor="us-ex-dir">Direction</label>
                <select id="us-ex-dir" value={exForm.direction} aria-readonly={formBusy || undefined} onChange={(e) => { if (!formBusy) exSet({ direction: e.target.value as FxExchangeForm['direction'] }); }}>
                  <option value="thb_to_usd">Exchange THB to USD</option>
                  <option value="usd_to_thb">Exchange USD to THB</option>
                </select>
              </div>
              <Field id="us-ex-date" label="Date" type="date" value={exForm.date} onChange={(v) => exSet({ date: v })} error={errOf(exErrors, 'date')} />
            </div>
            <div className="field-row">
              <Field id="us-ex-thb" label="Amount (THB)" value={exForm.thb} onChange={(v) => exSet({ thb: v })} error={errOf(exErrors, 'thb')} placeholder="e.g. 70,000" />
              <Field id="us-ex-usd" label="Amount (USD)" value={exForm.usd} onChange={(v) => exSet({ usd: v })} error={errOf(exErrors, 'usd')} placeholder="e.g. 2,000" />
            </div>
            <p className="muted small" aria-live="polite" aria-atomic="false">
              {exPreview ? `Resulting rate ≈ ${exPreview} (calculated from the two amounts)` : 'Enter the THB and USD amounts and the rate is calculated for you'}
            </p>
            <div className="field-row">
              <div className="field">
                <label htmlFor="us-ex-wallet">THB wallet</label>
                <select id="us-ex-wallet" value={activeWallet} aria-readonly={formBusy || undefined} onChange={(e) => { if (!formBusy) setWalletId(e.target.value); }}>
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <p className="muted small">Only spending wallets are shown (wallets tagged as investment money cannot be exchanged from this page)</p>
              </div>
              {cashAccounts.length > 1 && (
                <div className="field">
                  <label htmlFor="us-ex-cash">USD cash account</label>
                  <select id="us-ex-cash" value={activeCash} aria-readonly={formBusy || undefined} onChange={(e) => { if (!formBusy) setCashId(e.target.value); }}>
                    {cashAccounts.map((c) => (
                      <option key={c.accountId} value={c.accountId}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <Field id="us-ex-memo" text label="Note (optional)" value={exForm.memo} onChange={(v) => exSet({ memo: v })} error={errOf(exErrors, 'memo')} />
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-small" disabled={wallets.length === 0} aria-disabled={busy || undefined}>
                {formBusy ? 'Saving…' : 'Save exchange'}
              </button>
            </div>
          </form>
        </section>
      )}

      {panel?.type === 'stock' && (
        <StockShell desktop={desktop} onClose={close}>
          <h2 id="us-stock-title" ref={headingRef} tabIndex={-1}>
            Add US stock
          </h2>
          <form onSubmit={submitStock} onKeyDown={closeOnEscape} className="settings-form" noValidate>
            <div className="field-row">
              <Field id="us-stock-name" text label="Stock name" value={stockForm.name} onChange={(v) => setStockForm((f) => ({ ...f, name: v }))} placeholder="e.g. Apple Inc." />
              <Field id="us-stock-ticker" text label="Ticker" value={stockForm.ticker} onChange={(v) => setStockForm((f) => ({ ...f, ticker: v }))} placeholder="e.g. AAPL" />
              <div className="field">
                <label htmlFor="us-stock-ex">Exchange</label>
                <select id="us-stock-ex" value={stockForm.exchange} aria-readonly={formBusy || undefined} onChange={(e) => { if (!formBusy) setStockForm((f) => ({ ...f, exchange: e.target.value })); }}>
                  {INSTRUMENT_EXCHANGES.map((x) => (
                    <option key={x} value={x}>
                      {x === 'OTHER' ? 'Other' : x}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {desktop && (
              <div className="field">
                <label htmlFor="us-stock-sector">Sector (optional)</label>
                <input
                  id="us-stock-sector"
                  type="text"
                  list="us-stock-sector-list"
                  autoComplete="off"
                  placeholder="Choose or type, e.g. Information Technology"
                  value={stockForm.sector}
                  readOnly={formBusy || undefined}
                  onChange={(e) => setStockForm((f) => ({ ...f, sector: e.target.value }))}
                />
                <datalist id="us-stock-sector-list">
                  {GICS_SECTORS.map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
                <p className="muted small">Used by Portfolio → Categories to group your stocks.</p>
              </div>
            )}
            {stockError && <p className="avg-err">{stockError}</p>}
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-small" aria-disabled={busy || undefined}>
                {formBusy ? 'Saving…' : 'Add stock'}
              </button>
            </div>
          </form>
        </StockShell>
      )}

      {panel?.type === 'sector' && (
        <StockShell desktop={desktop} onClose={dismiss} labelledBy="us-sector-title">
          <h2 id="us-sector-title" ref={headingRef} tabIndex={-1}>
            Edit sector · {stockRow(panel.assetId)?.ticker}
          </h2>
          <form onSubmit={(e) => void submitSector(e, panel.assetId)} onKeyDown={closeOnEscape} className="settings-form" noValidate>
            <div className="field">
              <label htmlFor="us-sector-input">Sector</label>
              <input
                id="us-sector-input"
                type="text"
                list="us-sector-list"
                autoComplete="off"
                placeholder="Choose or type, e.g. Information Technology"
                value={sectorForm}
                readOnly={formBusy || undefined}
                aria-invalid={sectorError ? true : undefined}
                aria-describedby={sectorError ? 'us-sector-help us-sector-err' : 'us-sector-help'}
                onChange={(e) => setSectorForm(e.target.value)}
              />
              <datalist id="us-sector-list">
                {GICS_SECTORS.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
              <p id="us-sector-help" className="muted small">Used by Analytics → Diversification and Portfolio → Categories. Clear the box to see all sectors, or leave it empty to remove the sector. Your own categories are not changed.</p>
            </div>
            {sectorError && (
              <p id="us-sector-err" className="avg-err" role="alert">
                {sectorError}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={dismiss} aria-disabled={formBusy || undefined}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-small" aria-disabled={busy || undefined}>
                {formBusy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </StockShell>
      )}

      {panel?.type === 'trade' && (() => {
        const editing = panel.editId !== undefined;
        const body = (
        <>
          <h2 id="us-trade-title" ref={headingRef} tabIndex={-1}>
            {editing ? `Edit ${KIND_LABEL[tradeKind].toLowerCase()}` : KIND_LABEL[tradeKind]} {stockRow(panel.assetId)?.ticker}
          </h2>
          {review ? (
            <div className="settings-form">
              <h3 className="edit-review-title">Check the change before you save</h3>
              <EditImpact before={review.before} after={review.after} currency="USD" />
              <div className="dialog-actions">
                <button type="button" className="btn btn-ghost btn-small" autoFocus onClick={backToForm} aria-disabled={busy || undefined}>
                  Back
                </button>
                <button type="button" className="btn btn-primary btn-small" onClick={() => void confirmEdit()} aria-disabled={busy || undefined}>
                  {formBusy ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          ) : (
          <form onSubmit={submitTrade} onKeyDown={closeOnEscape} className="settings-form" noValidate>
            <div className="field-row">
              <Field id="us-t-date" label="Date" type="date" value={form.date} onChange={(v) => setT({ date: v })} error={errOf(tradeErrors, 'date')} />
              <Field id="us-t-fx" label="Exchange rate on that day (THB per 1 USD)" value={form.fxRate} onChange={(v) => setT({ fxRate: v })} error={errOf(tradeErrors, 'fxRate')} placeholder="e.g. 35.25" hint="Used to compute cost basis in THB. Defaults to the latest rate entered; you can edit it." />
            </div>
            {tradeKind === 'buy' && (
              <div className="field-row">
                <Field id="us-t-amount" label="Amount invested (USD)" value={form.amount} onChange={(v) => setT({ amount: v })} error={errOf(tradeErrors, 'amount')} placeholder="e.g. 100" />
                <Field id="us-t-units" label="Shares (fractions allowed)" value={form.units} onChange={(v) => setT({ units: v })} error={errOf(tradeErrors, 'units')} placeholder="e.g. 0.5" hint="Or leave blank and enter the price per share to calculate the number of shares" />
                <Field id="us-t-price" label="Price per share (USD)" value={form.price} onChange={(v) => setT({ price: v })} error={errOf(tradeErrors, 'price')} />
                <Field id="us-t-fee" label="Fee (USD)" value={form.fee} onChange={(v) => setT({ fee: v })} error={errOf(tradeErrors, 'fee')} />
              </div>
            )}
            {tradeKind === 'sell' && (
              <div className="field-row">
                <Field id="us-t-units" label="Shares sold" value={form.units} onChange={(v) => setT({ units: v })} error={errOf(tradeErrors, 'units')} hint={stockRow(panel.assetId) ? `Holding ${formatUnits(stockRow(panel.assetId)!.units)} shares` : undefined} />
                <Field id="us-t-price" label="Sale price per share (USD)" value={form.price} onChange={(v) => setT({ price: v })} error={errOf(tradeErrors, 'price')} />
                <Field id="us-t-fee" label="Fee (USD)" value={form.fee} onChange={(v) => setT({ fee: v })} error={errOf(tradeErrors, 'fee')} />
              </div>
            )}
            {tradeKind === 'dividend' && (
              <div className="field-row">
                <Field id="us-t-amount" label="Dividend before tax (USD)" value={form.amount} onChange={(v) => setT({ amount: v })} error={errOf(tradeErrors, 'amount')} />
                <Field id="us-t-wht" label="Tax withheld (USD)" value={form.withholding} onChange={(v) => setT({ withholding: v })} error={errOf(tradeErrors, 'withholding')} hint="Typically 15% if you have filed Form W-8BEN (certificate of foreign status); it can be 30% if you have not. Edit it to match what the broker actually withheld." />
                <div className="field">
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    aria-disabled={formBusy || undefined}
                    onClick={() => {
                      if (formBusy) return;
                      const r = buildUsTradeRecord({ ...form, withholding: '' }, 'x', 'x', today);
                      const amt = r.ok ? r.trade.amount : undefined;
                      const cents = amt ?? Number.NaN;
                      if (Number.isSafeInteger(cents) && cents > 0) {
                        const w = suggestWithholding(cents);
                        setT({ withholding: `${Math.floor(w / 100)}.${String(w % 100).padStart(2, '0')}` });
                      } else {
                        setTradeErrors([{ field: 'amount', message: 'Enter a valid dividend amount before applying 15% tax' }]);
                      }
                    }}
                  >
                    Apply 15% withholding
                  </button>
                </div>
              </div>
            )}
            {cashAccounts.length > 1 && (
              <div className="field">
                <label htmlFor="us-t-cash">USD cash account</label>
                <select id="us-t-cash" value={activeCash} aria-readonly={formBusy || undefined} onChange={(e) => { if (!formBusy) setCashId(e.target.value); }}>
                  {cashAccounts.map((c) => (
                    <option key={c.accountId} value={c.accountId}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Field id="us-t-memo" text label="Note (optional)" value={form.memo} onChange={(v) => setT({ memo: v })} error={errOf(tradeErrors, 'memo')} />
            {activeCash === '' && <p className="avg-err">Create a USD cash account and exchange some baht first before you can record entries</p>}
            {editProblemText !== '' && (
              <p ref={showProblem} className="avg-err" role="alert" data-testid="edit-problem">
                {editProblemText}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-small" disabled={activeCash === ''} aria-disabled={busy || undefined}>
                {formBusy ? 'Saving…' : editing ? 'Review change' : `Save ${KIND_LABEL[tradeKind].toLowerCase()}`}
              </button>
            </div>
          </form>
          )}
        </>
        );
        return editing ? (
          <StockShell desktop={desktop} onClose={review ? backToForm : close} labelledBy="us-trade-title">
            {body}
          </StockShell>
        ) : (
          <section className="solid card" aria-labelledby="us-trade-title" onKeyDown={(e) => { if (e.target === headingRef.current) closeOnEscape(e); }}>
            {body}
          </section>
        );
      })()}

      {panel?.type === 'price' && (
        <section className="solid card" aria-labelledby="us-price-title" onKeyDown={closeOnEscape}>
          <h2 id="us-price-title" ref={headingRef} tabIndex={-1}>
            Update price/rate {stockRow(panel.assetId)?.ticker}
          </h2>
          <form onSubmit={(e) => void submitPrice(e, panel.assetId)} className="settings-form" noValidate>
            <div className="field-row">
              <Field id="us-p-date" label="Date" type="date" value={priceForm.date} onChange={(v) => setPriceForm((f) => ({ ...f, date: v }))} />
              <Field id="us-p-price" label="Latest stock price (USD per share)" value={priceForm.price} onChange={(v) => setPriceForm((f) => ({ ...f, price: v }))} />
              <Field id="us-p-fx" label="Latest exchange rate (THB per 1 USD)" value={priceForm.fxRate} onChange={(v) => setPriceForm((f) => ({ ...f, fxRate: v }))} />
            </div>
            <p className="muted small">Enter either or both. Entering the same date again overwrites that day's values (automatic fetching will come in a later phase).</p>
            {priceError && (
              <p ref={showProblem} className="avg-err" role="alert">
                {priceError}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn btn-ghost btn-small" onClick={dismiss} aria-disabled={formBusy || undefined}>
                Cancel
              </button>
              {/* aria-disabled ไม่ใช่ disabled: โฟกัสคีย์บอร์ดต้องอยู่ในฟอร์มระหว่างและหลังบันทึกล้ม (Esc ใช้ได้) · กดซ้ำถูกกันใน submitPrice */}
              <button type="submit" className="btn btn-primary btn-small" aria-disabled={busy || undefined}>
                {formBusy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </section>
      )}

      {!hideList && (
      <section className="solid card" aria-labelledby="us-list-title">
        <h2 id="us-list-title">Holdings</h2>
        {view.rows.length === 0 ? (
          <p className="muted">No US stocks yet. Start by creating a USD cash account, exchanging some baht, then adding a stock.</p>
        ) : (
          <>
            <div className="migrate-table-wrap" role="region" aria-label="US stocks table, scrollable horizontally" tabIndex={0}>
              <table className="migrate-table tax-stack">
                <caption className="sr-only">US stock holdings: shares, average cost, latest price, value, unrealized gain, and net dividends received</caption>
                <thead>
                  <tr>
                    <th scope="col">Stock</th>
                    <th scope="col" className="num">Shares</th>
                    <th scope="col" className="num">Avg cost/share</th>
                    <th scope="col" className="num">Latest price</th>
                    <th scope="col" className="num">Value</th>
                    <th scope="col" className="num">Unrealized gain (THB)</th>
                    <th scope="col" className="num">Net dividends</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.assetId}>
                      <th scope="row">
                        {r.ticker} <span className="muted small">{r.name} · {r.exchange}</span>
                      </th>
                      <td className="num" data-label="Shares">{formatUnits(r.units)}</td>
                      <td className="num" data-label="Avg cost/share">{r.avgCostMicro === null ? <Dash /> : usdPrice(r.avgCostMicro)}</td>
                      <td className="num" data-label="Latest price">
                        {r.price ? usdPrice(r.price.priceMicro) : <Dash />}
                        {r.price?.stale && <span className="muted small"> · {r.price.days} days old</span>}
                      </td>
                      <td className="num" data-label="Value">
                        {r.valueUsd === null ? <Dash /> : usd(r.valueUsd)}
                        {r.valueThb !== null && <span className="muted small"> ≈ {baht(r.valueThb)}</span>}
                      </td>
                      <td className="num" data-label="Unrealized gain (THB)">{r.unrealizedThb === null ? <Dash /> : signed(r.unrealizedThb)}</td>
                      <td className="num" data-label="Net dividends">{r.needsRate ? <>Needs rate</> : r.error !== undefined ? <>Couldn't load</> : usd(r.dividendNetUsd)}</td>
                      <td data-label="Actions">
                        <span className="dialog-actions">
                          <button type="button" className="btn btn-primary btn-small" onClick={(e) => openTrade(r, 'buy', e.currentTarget)} aria-label={`Buy ${r.ticker}`}>Buy</button>
                          <button type="button" className="btn btn-small" onClick={(e) => openTrade(r, 'sell', e.currentTarget)} aria-label={`Sell ${r.ticker}`} disabled={r.units === 0n}>Sell</button>
                          <button type="button" className="btn btn-small" onClick={(e) => openTrade(r, 'dividend', e.currentTarget)} aria-label={`Record dividend ${r.ticker}`}>Dividend</button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-small"
                            onClick={(e) => {
                              if (savingLocked) return stayWhileSaving();
                              setPriceForm({ date: today, price: '', fxRate: '' });
                              setPriceError('');
                              open({ type: 'price', assetId: r.assetId }, e.currentTarget);
                            }}
                            aria-label={`Update price ${r.ticker}`}
                          >
                            Price
                          </button>
                        </span>
                        {r.error && <p className="form-error small">Cannot calculate: {investProblem({ message: r.error, code: r.errorCode, params: r.errorParams })}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {noValue && (
              <p className="muted small" role="status">
                Some stocks have no price or exchange rate, so the total value is incomplete (cost basis is not used as a substitute). Press "Price" to enter them.
              </p>
            )}
            <p className="muted small">Average cost = total cost basis including purchase fees, divided by shares held · Unrealized gain is converted to THB at the latest rate entered · Net dividends = after tax withheld at source</p>
          </>
        )}
      </section>
      )}

      {!formsOnly && view.dividends.length > 0 && (
        <section className="solid card" aria-labelledby="us-div-title">
          <h2 id="us-div-title">Recent dividends</h2>
          <div className="migrate-table-wrap" role="region" aria-label="Recent dividends table" tabIndex={0}>
            <table className="migrate-table tax-stack">
              <caption className="sr-only">Recent dividends: before tax, tax withheld, and net</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Stock</th>
                  <th scope="col" className="num">Before tax</th>
                  <th scope="col" className="num">Tax withheld</th>
                  <th scope="col" className="num">Net</th>
                </tr>
              </thead>
              <tbody>
                {view.dividends.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">{formatDateEn(d.date)}</th>
                    <td data-label="Stock">{d.ticker}</td>
                    <td className="num" data-label="Before tax">{usd(d.grossUsd)}</td>
                    <td className="num" data-label="Tax withheld">{usd(d.whtUsd)}</td>
                    <td className="num" data-label="Net">{usd(d.netUsd)} <span className="muted small">≈ {baht(d.netThb)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!formsOnly && view.exchanges.length > 0 && (
        <section className="solid card" aria-labelledby="us-exh-title">
          <h2 id="us-exh-title">Currency exchange history</h2>
          <ul className="bill-list">
            {view.exchanges.map((x) => (
              <li key={x.id} className="tx bill-row">
                <div className="tx-main">
                  <strong>{x.direction === 'thb_to_usd' ? 'THB → USD' : 'USD → THB'}</strong>
                  <p className="muted small">
                    {formatDateEn(x.date)} · {baht(x.thbSatang)} ↔ {usd(x.usdCents)} · Rate {fxRateText(x.rateMicro)}
                    {x.memo !== '' ? ` · ${x.memo}` : ''}
                  </p>
                </div>
                <div className="bill-figures">
                  {confirmDelete === `ex-${x.id}` ? (
                    <>
                      <p className="muted small" role="alert">Delete this exchange (the THB and USD amounts in the ledger are reversed). If the dollars were already used to buy stock, USD cash will go negative.</p>
                      <button type="button" className="btn btn-ghost btn-small" autoFocus aria-disabled={busy || undefined} onClick={() => { if (!busy) setConfirmDelete(''); }}>Keep</button>
                      <button type="button" className="btn btn-small" aria-disabled={busy || undefined} onClick={() => void doDelete('exchange', x.id)}>Confirm delete</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmDelete(`ex-${x.id}`)} aria-label={`Delete currency exchange on ${formatDateEn(x.date)}`}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!formsOnly && usdTrades.length > 0 && (
        <section className="solid card" aria-labelledby="us-hist-title">
          <h2 id="us-hist-title">Recent trades</h2>
          <ul className="bill-list">
            {usdTrades.map(({ t: tr, asset }) => (
              <li key={tr.id} className="tx bill-row">
                <div className="tx-main">
                  <strong>
                    {KIND_LABEL[tr.kind as UsTradeKind] ?? tr.kind} {asset.ticker}
                  </strong>
                  <p className="muted small">
                    {formatDateEn(tr.date)}
                    {tr.units !== undefined ? ` · ${formatUnits(BigInt(tr.units))} shares` : ''}
                    {tr.kind === 'sell' && tr.priceMicro !== undefined ? ` @ ${usdPrice(tr.priceMicro)}` : ''}
                    {tr.amount !== undefined ? ` · ${usd(tr.amount)}` : ''}
                    {tr.fee > 0 ? ` · fee ${usd(tr.fee)}` : ''}
                    {tr.withholding > 0 ? ` · tax withheld ${usd(tr.withholding)}` : ''}
                    {tr.fxRateMicro !== undefined ? ` · ${fxRateText(tr.fxRateMicro)}` : tr.kind === 'buy' || tr.kind === 'sell' || tr.kind === 'dividend' ? ' · Needs rate' : ''}
                  </p>
                </div>
                <div className="bill-figures">
                  {confirmDelete === `tr-${tr.id}` ? (
                    <>
                      <button type="button" className="btn btn-ghost btn-small" autoFocus aria-disabled={busy || undefined} onClick={() => { if (!busy) setConfirmDelete(''); }}>Keep</button>
                      <button type="button" className="btn btn-small" aria-disabled={busy || undefined} onClick={() => void doDelete('trade', tr.id)}>Confirm delete</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmDelete(`tr-${tr.id}`)} aria-label={`Delete ${KIND_LABEL[tr.kind as UsTradeKind] ?? tr.kind} ${asset.ticker} on ${formatDateEn(tr.date)}`}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!formsOnly && view.rows.length > 0 && t.valueThb > 0 && (
        <p className="muted small" role="note">
          Allocation by value: {view.allocation.map((s) => `${s.key === 'other' ? 'Other' : (view.rows.find((r) => r.assetId === s.key)?.ticker ?? s.key)} ${formatBps(s.bps)}`).join(' · ')} · Total realized gain {signed(t.realizedGainThb)}{t.complete ? '' : ' (incomplete)'} (for reference only, not a figure for tax filing)
          · Total net dividends received {usdSigned(view.dividendNetUsdTotal)}{t.complete ? '' : ' (incomplete)'}
        </p>
      )}
      </FieldsBusy.Provider>
    </div>
  );
}
