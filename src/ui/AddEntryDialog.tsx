import { useContext, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { EntryAlreadySavedError, isNetworkError, SAVE_RETRY_TEXT, saveNewEntry } from '../app/saveEntry';
import { friendlyError } from '../app/errorText';
import { restoreFocus } from './focus';
import { thaiIsoDate, thaiDayLabel } from '../app/dates';
import { describeEntry } from '../app/describe';
import { buildEntry, counterOptions, entryToForm, walletOptions, resolvedAmountText, EntryFormError, type FormKind } from '../app/entryForm';
import { newId } from '../app/ids';
import { findDuplicateEntry } from '../app/slipDuplicates';
import { learnFromHistory } from '../app/quickText';
import { speechSupported } from '../app/speech';
import { voiceToDraft, VOICE_HINT_NONE, VOICE_HINT_UNCLEAR, type VoiceAmountStatus } from '../app/voiceText';
import type { SlipDraft } from '../app/slipParser';
import { hasAmountOperator, previewAmount } from '../domain/money/amountExpression';
import { formatBaht } from '../domain/money/satang';
import { buildMemoIndex } from '../app/memoSuggest';
import type { Account, Entry } from '../domain/ledger/types';
import { AccountContext } from './AuthContext';
import { MemoField } from './MemoField';
import { VoiceInput } from './VoiceInput';
import { useRepository } from './RepositoryContext';

interface Props {
  accounts: Account[];
  /** รายการทั้งหมด ใช้เตือนสลิปซ้ำ */
  entries?: Entry[];
  /** มีค่า = เติมจากสลิป (บันทึกแล้วมี source = 'ocr') ต้องให้ผู้ใช้ตรวจก่อนบันทึกเสมอ */
  scan?: SlipDraft;
  /** มีค่า = โหมดแก้ไขรายการนี้ */
  editing?: Entry;
  onClose: () => void;
  /** before มีค่าเมื่อเป็นการแก้ไข (ใช้ทำปุ่มเลิกทำ) */
  onSaved: (entry: Entry, before?: Entry) => void;
  /** ข้อมูลบนจอเก่ากว่าเซิร์ฟเวอร์ (ครั้งก่อนบันทึกเข้าแล้ว): ให้โหลดใหม่โดยไม่ปิดฟอร์ม */
  onStale?: () => void;
  /** ธีมอวกาศ (หน้ารายรับ-รายจ่าย บนคอม โหมดมืด): หน้าตาใหม่ · ตรรกะบันทึกเดิมทั้งหมด */
  space?: boolean;
  /** ธีมอวกาศ: แนบสลิปจากในหน้าต่าง (ปิดหน้าต่างนี้แล้วเปิดหน้าต่างตรวจสลิป) */
  onAttachSlip?: (file: File) => void;
  /** ธีมอวกาศ: ลิงก์ "จัดการหมวด" ไปหน้าหมวดเดิม */
  onManageCategories?: () => void;
}

/** โทนสีของแท็กหมวด 8 สี: คงที่ตามรหัสบัญชี (ไม่สุ่ม) · ตัวอักษรบนพื้นเข้มผ่านเกณฑ์ใน CSS */
/** ตัวอักษรในจุดสีของแท็ก: พยัญชนะตัวแรก (ข้ามสระนำ เ แ โ ใ ไ) ไม่มีพยัญชนะ = ตัวแรกของชื่อ */
function catInitial(name: string): string {
  const chars = [...name];
  return chars.find((c) => c >= 'ก' && c <= 'ฮ') ?? chars[0] ?? '';
}

/** จุดอยู่นอกกรอบของ dialog = ฉากหลัง (ไม่ใช่แถบเลื่อนหรือขอบใน) */
function isBackdropPoint(dialog: HTMLElement, x: number, y: number): boolean {
  const r = dialog.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}

function catTone(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 8;
  return h;
}

const KINDS: { value: FormKind; label: string }[] = [
  { value: 'expense', label: 'รายจ่าย' },
  { value: 'income', label: 'รายรับ' },
  { value: 'transfer', label: 'ย้ายเงิน' },
];

/** ฟอร์มบันทึกรายการ แสดงเป็น dialog ของเบราว์เซอร์ (กด Esc ปิดได้ และโฟกัสอยู่ในฟอร์ม) */
export function AddEntryDialog({ accounts, entries = [], scan, editing, onClose, onSaved, onStale, space = false, onAttachSlip, onManageCategories }: Props) {
  const repo = useRepository();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const wallets = walletOptions(accounts);
  const [initial] = useState(() => (editing ? entryToForm(accounts, editing) : (scan?.form ?? null)));

  const [kind, setKind] = useState<FormKind>(initial?.kind ?? 'expense');
  const [amount, setAmount] = useState(initial?.amount ?? '');
  const [walletId, setWalletId] = useState(initial?.walletId ?? wallets[0]?.id ?? '');
  const [chosenCounter, setChosenCounter] = useState(initial?.counterId ?? '');
  const [date, setDate] = useState(() => initial?.date ?? thaiIsoDate());
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // รหัสรายการใหม่กำหนดครั้งเดียวตอนเปิดฟอร์ม ลองบันทึกกี่ครั้งก็รหัสเดิม (กันรายการซ้ำ)
  const [entryId] = useState(() => newId('e'));
  const [retry, setRetry] = useState(false);
  const failedBefore = useRef(false);
  // ค่าที่ OCR เติมให้ (ยอด/วันที่) ถือว่า "ยังไม่ได้ยืนยัน" จนกว่าผู้ใช้จะแก้ หรือกด "ตรงกับสลิป"
  const [confirmed, setConfirmed] = useState({ amount: false, date: false });
  // ข้อความประกาศผลให้โปรแกรมอ่านหน้าจอหลังกดยืนยัน (live region ที่คงอยู่ตลอด)
  const [announce, setAnnounce] = useState('');
  // เตือนครั้งแรกที่กดบันทึกทั้งที่ยังไม่ยืนยัน กดซ้ำเพื่อบันทึกต่อ
  const [warnedUnverified, setWarnedUnverified] = useState(false);
  // พูดจด (R34): เติมฟอร์มจากเสียงแล้ว · ยอดจากเสียงยังไม่ได้ยืนยันจนกว่าผู้ใช้แก้หรือแตะช่องจำนวนเงิน (ป้ายเดียวกับยอดจาก OCR)
  const [voice, setVoice] = useState<{ status: VoiceAmountStatus; confirmed: boolean } | null>(null);
  const ignoreAmountFocus = useRef(false);

  // ตัวเลือกช่องที่สองเปลี่ยนตามประเภท ถ้าค่าที่เลือกไว้ใช้ไม่ได้แล้ว ใช้ตัวแรกแทน
  // แก้รายการเก่า: หมวดเดิมต้องยังเลือกได้แม้ถูกซ่อนไปแล้ว (ติดป้าย "ซ่อนอยู่") · ไม่ใช่โหมดแก้ = ไม่แสดงหมวดที่ซ่อน
  const keepCounterId = editing ? initial?.counterId : undefined;
  const counters = counterOptions(accounts, kind, walletId, keepCounterId);
  // ดัชนีคำแนะนำของบันทึกช่วยจำ: คำนวณในเครื่องจากรายการที่โหลดแล้ว (ของผู้ใช้คนนี้เท่านั้น) ไม่ส่งไปที่ใด
  const memoIndex = useMemo(() => buildMemoIndex(accounts, entries), [accounts, entries]);
  const account = useContext(AccountContext);
  // ตั้งหมวดให้ตามคำแนะนำของบันทึกช่วยจำ: บอกผู้ใช้บนจอ (หายเมื่อเปลี่ยนหมวดเองหรือเปลี่ยนประเภท)
  const [autoCounter, setAutoCounter] = useState<{ id: string; kind: FormKind } | null>(null);
  // เติมจากสลิป: ห้ามเลือกหมวดแรกให้เงียบๆ ถ้าเดาไม่ได้ ต้องให้ผู้ใช้เลือกเอง
  const counterId = counters.some((a) => a.id === chosenCounter) ? chosenCounter : scan || voice ? '' : (counters[0]?.id ?? '');

  const duplicate = scan
    ? findDuplicateEntry(entries, { date, amount: resolvedAmountText(amount), ...(scan.recipient ? { recipient: scan.recipient } : {}) })
    : undefined;
  const transferWarning = scan?.warnings.find((w) => w.code === 'maybe-transfer');
  const otherWarnings = scan?.warnings.filter((w) => w.code !== 'maybe-transfer') ?? [];
  // รายการที่ยังรอผู้ใช้กรอก: หายไปเองเมื่อกรอก/เลือกแล้ว (วันที่: ถือว่ายังไม่ยืนยันจนกว่าจะเปลี่ยนจากค่าที่ระบบใส่ให้)
  const amountMissing = !!scan && scan.missing.includes('amount') && amount.trim() === '';
  const unread: string[] = [];
  if (amountMissing) unread.push('จำนวนเงิน');
  if (scan?.missing.includes('date') && date === initial?.date) unread.push('วันที่');
  if (scan && counterId === '') unread.push(kind === 'transfer' ? 'กระเป๋าปลายทาง' : 'หมวด');

  const amountUnverified = !!scan && !!initial?.amount && !confirmed.amount;
  const voiceAmountUnverified = voice?.status === 'ok' && !voice.confirmed && amount.trim() !== '';
  const voiceAmountHint = voice && voice.status !== 'ok' && amount.trim() === '' ? (voice.status === 'none' ? VOICE_HINT_NONE : VOICE_HINT_UNCLEAR) : null;
  const fromDraft = !!scan || !!voice; // เติมจากสลิปหรือเสียง: ห้ามเลือกหมวดให้เงียบๆ
  const showVoice = !editing && !scan && speechSupported();
  // วันที่ที่อ่านไม่ได้ (ระบบใส่วันนี้ให้) เสี่ยงกว่าวันที่ที่อ่านได้ จึงขึ้นเครื่องหมายที่ช่องเหมือนกัน
  const dateReadable = !!scan && !scan.missing.includes('date');
  const dateUnverified = !!scan && !confirmed.date;

  const result = previewAmount(amount);
  const amountRef = useRef<HTMLInputElement>(null);
  const counterRef = useRef<HTMLSelectElement>(null);
  const slipFileRef = useRef<HTMLInputElement>(null);
  // กดเมาส์เริ่มที่ฉากหลังหรือไม่ (ลากเลือกข้อความจากช่องแล้วปล่อยนอกฟอร์มต้องไม่ปิด)
  const downOnBackdrop = useRef(false);
  const dateRef = useRef<HTMLInputElement>(null);

  // ปุ่มที่เปิดฟอร์ม: จับตอน render แรก (ก่อนมีอะไรย้ายโฟกัส) · ใน StrictMode ของโหมดพัฒนา effect รันสองรอบ รอบสองจะเห็นโฟกัสที่ช่องจำนวนเงินแทนปุ่มเปิด
  const [opener] = useState<HTMLElement | null>(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    // showModal ย้ายโฟกัสไปที่ช่องแรกเอง จึงต้องสั่งโฟกัสช่องจำนวนเงินหลังเปิด (ช่องแรกที่ต้องตรวจ แล้ว Tab ไปหมวด/วันที่)
    amountRef.current?.focus();
    // คืนโฟกัสให้ปุ่มที่เปิด dialog เมื่อปิด (component ถูกถอดโดยไม่เรียก dialog.close())
    return () => restoreFocus(opener);
  }, [opener]);

  // ข้อผิดพลาดที่มาจากช่องจำนวนเงิน: ผูกข้อความกับช่องและย้ายโฟกัสกลับ
  const [amountError, setAmountError] = useState(false);
  const amountInvalid = amountError && error !== null;
  const clearError = () => {
    setError(null);
    setRetry(false);
    setAmountError(false);
  };

  const learned = useMemo(() => learnFromHistory(accounts, entries), [accounts, entries]);
  const confirmVoiceAmount = () => setVoice((v) => (v && !v.confirmed ? { ...v, confirmed: true } : v));

  /** พูดจด: เติมฟอร์มจากข้อความที่ได้ยิน (ไม่บันทึก) · คืนข้อความผิดพลาดหรือ null */
  const applyVoice = (text: string): string | null => {
    const r = voiceToDraft(text, { accounts, today: thaiIsoDate(), learned });
    if (!r.ok) return r.message;
    const f = r.draft.form;
    setKind(f.kind);
    setAmount(f.amount);
    if (f.walletId) setWalletId(f.walletId);
    setChosenCounter(f.counterId);
    setDate(f.date);
    setMemo(f.memo);
    setAutoCounter(null);
    setVoice({ status: r.draft.amountStatus, confirmed: false });
    setWarnedUnverified(false);
    clearError();
    setAnnounce('เติมฟอร์มจากเสียงแล้ว ตรวจจำนวนเงินและหมวดก่อนบันทึก');
    ignoreAmountFocus.current = true;
    amountRef.current?.focus();
    ignoreAmountFocus.current = false;
    return null;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    // เติมจากสลิปและยังไม่ได้ยืนยันยอด/วันที่: เตือนก่อน 1 ครั้ง (ไม่บล็อก กดบันทึกซ้ำเพื่อบันทึกต่อ)
    if (scan && !editing && !warnedUnverified && (amountUnverified || dateUnverified)) {
      setWarnedUnverified(true);
      setError('ยอดหรือวันที่ที่อ่านจากสลิปยังไม่ได้ยืนยัน ตรวจให้ตรงกับสลิป แล้วกดบันทึกอีกครั้ง');
      (amountUnverified ? amountRef : dateRef).current?.focus();
      return;
    }
    if (voiceAmountUnverified && !editing && !warnedUnverified) {
      setWarnedUnverified(true);
      setError('ยอดที่ได้จากเสียงยังไม่ได้ตรวจ ตรวจจำนวนเงินให้ถูกต้อง แล้วกดบันทึกอีกครั้ง');
      amountRef.current?.focus();
      return;
    }
    setSaving(true);
    clearError(); // ล้างก่อนส่ง ให้โปรแกรมอ่านจอประกาศอีกครั้งถ้าล้มซ้ำ
    try {
      const form = { kind, date, amount, walletId, counterId, memo };
      if (editing) {
        // คงแหล่งที่มาเดิม (เช่น สแกนสลิป) และกลุ่มเดิมไว้
        const input = { ...buildEntry(accounts, form, editing.id, { keepCounterId, allowFormula: true }), source: editing.source, groupId: editing.groupId };
        const { before, after } = await repo.updateEntry(editing.id, input);
        // เคยบันทึกล้มในฟอร์มนี้: เซิร์ฟเวอร์อาจแก้ไปแล้ว before จึงเป็นค่าใหม่ ให้ "เลิกทำ" กลับไปค่าตอนเปิดฟอร์ม
        onSaved(after, failedBefore.current ? editing : before);
      } else {
        const built = buildEntry(accounts, form, entryId, { allowFormula: true });
        const entry = await saveNewEntry(repo, scan ? { ...built, source: 'ocr' as const } : voice ? { ...built, source: 'quick' as const } : built);
        onSaved(entry);
      }
    } catch (e) {
      failedBefore.current = true;
      setError(isNetworkError(e) ? SAVE_RETRY_TEXT : e instanceof EntryAlreadySavedError ? `${e.message} ถ้าเป็นรายการใหม่ ปิดฟอร์มนี้แล้วเปิดใหม่` : friendlyError(e));
      setRetry(isNetworkError(e));
      if (e instanceof EntryAlreadySavedError) onStale?.();
      const fromAmount = e instanceof EntryFormError && e.field === 'amount';
      setAmountError(fromAmount);
      if (fromAmount) amountRef.current?.focus();
      setSaving(false);
    }
  };

  const walletLabel = kind === 'income' ? 'เข้ากระเป๋า' : kind === 'transfer' ? 'จากกระเป๋า' : 'จ่ายจากกระเป๋า';
  const counterLabel = kind === 'transfer' ? 'ไปกระเป๋า' : 'หมวด';

  return (
    <dialog
      ref={dialogRef}
      className={space ? 'entry-dialog ls-dialog' : 'entry-dialog'}
      aria-labelledby="entry-dialog-title"
      aria-describedby={scan ? 'slip-notice' : undefined}
      onClose={onClose}
      onCancel={onClose}
      // คลิกฉากหลัง (::backdrop นับเป็นคลิกที่ตัว dialog เอง · ฟอร์มมี padding ของตัวเองจึงไม่ชน) = ปิด · เฉพาะธีมอวกาศ
      onPointerDown={space ? (e) => { downOnBackdrop.current = isBackdropPoint(e.currentTarget, e.clientX, e.clientY); } : undefined}
      onClick={space ? (e) => { if (!saving && downOnBackdrop.current && isBackdropPoint(e.currentTarget, e.clientX, e.clientY)) onClose(); } : undefined}
    >
      <form onSubmit={submit} className="entry-form" data-kind={kind}>
        <div className="ls-dialog-head">
          <h2 id="entry-dialog-title">{editing ? 'แก้ไขรายการ' : scan ? 'ตรวจรายการจากสลิป' : 'บันทึกรายการ'}</h2>
          {/* ✕: ธีมอวกาศบนคอม และแผ่นเพิ่มรายการบนมือถือ (<1024px) · ที่อื่นซ่อนด้วย CSS */}
          <button type="button" className="ls-dialog-close" aria-label="ปิดหน้าต่าง" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        {scan && (
          <div className="slip-notice" id="slip-notice" role="group" aria-label="ข้อควรตรวจจากสลิป">
            <p>
              <strong>อ่านจากสลิปแล้ว</strong> ตรวจทุกช่องให้ตรงกับสลิปก่อนกดบันทึก รูปไม่ถูกเก็บไว้
            </p>
            {unread.length > 0 && (
              <p className="slip-warn">
                ยังต้องกรอกหรือเลือกเอง: {unread.join(' และ ')}
              </p>
            )}
            {otherWarnings.map((w) => (
              <p key={w.code} className="slip-warn">
                {w.message}
              </p>
            ))}
            {transferWarning && kind === 'expense' && (
              <div className="slip-warn slip-transfer">
                <p>{transferWarning.message}</p>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    setKind('transfer');
                    setChosenCounter(transferWarning.transferToWalletId ?? '');
                    clearError();
                  }}
                >
                  สลับเป็นย้ายเงิน
                </button>
              </div>
            )}
            {duplicate && (
              <p className="slip-warn">
                ระวัง: คล้ายรายการเดิม — {duplicate.memo}{' '}
                <span className="num">{describeEntry(accounts, duplicate).amountText}</span> ({thaiDayLabel(duplicate.date)})
                <br />
                ถ้าเป็นคนละรายการ กดบันทึกได้เลย
              </p>
            )}
          </div>
        )}

        {showVoice && <VoiceInput onApply={applyVoice} />}

        <fieldset className="seg">
          <legend className="sr-only">ประเภทรายการ</legend>
          {KINDS.map((k) => (
            <label key={k.value} className={`seg-item seg-${k.value}`}>
              <input
                type="radio"
                name="kind"
                value={k.value}
                checked={kind === k.value}
                onChange={() => {
                  setKind(k.value);
                  clearError();
                }}
              />
              <span>{k.label}</span>
            </label>
          ))}
        </fieldset>

        <div className={amountUnverified || voiceAmountUnverified ? 'field unverified' : 'field'}>
          <label htmlFor="entry-amount">จำนวนเงิน (บาท)</label>
          <input
            id="entry-amount"
            className="amount-input"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            ref={amountRef}
            aria-invalid={amountMissing || amountInvalid || undefined}
            aria-describedby={amountInvalid ? 'entry-error' : amountMissing ? 'entry-amount-hint' : amountUnverified ? 'entry-amount-unverified' : voiceAmountUnverified ? 'entry-amount-voice' : voiceAmountHint ? 'entry-amount-voice-hint' : undefined}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setConfirmed((c) => ({ ...c, amount: true })); // แก้เองแล้ว = ผู้ใช้ตรวจแล้ว
              confirmVoiceAmount();
              clearError();
            }}
            onPointerDown={confirmVoiceAmount}
            onFocus={() => {
              if (!ignoreAmountFocus.current) confirmVoiceAmount(); // แตะ/โฟกัสเอง = ตรวจแล้ว (โฟกัสที่โค้ดสั่งหลังเติมจากเสียงไม่นับ)
            }}
          />
          {/* R32.6 อยู่ใน DOM เสมอ เพื่อให้โปรแกรมอ่านจออ่านเมื่อผลเปลี่ยน */}
          <output className={hasAmountOperator(amount) ? 'amount-result is-formula' : 'amount-result'} htmlFor="entry-amount">
            {result === null ? '' : `= ${formatBaht(result)}`}
          </output>
          {voiceAmountUnverified && (
            <p className="field-hint field-hint-warn">
              <span id="entry-amount-voice">ได้จากเสียง ตรวจก่อนบันทึก</span>
            </p>
          )}
          {voiceAmountHint && (
            <p id="entry-amount-voice-hint" className="field-hint">
              {voiceAmountHint}
            </p>
          )}
          {amountMissing && (
            <p id="entry-amount-hint" className="field-hint">
              อ่านยอดจากสลิปไม่ได้ กรอกจำนวนเงินก่อนบันทึก
            </p>
          )}
          {amountUnverified && (
            <p className="field-hint field-hint-warn">
              <span id="entry-amount-unverified">ยังไม่ได้ยืนยัน: ตรวจยอดให้ตรงกับสลิป</span>
              <button
                type="button"
                className="btn btn-small"
                aria-label="ยืนยันว่ายอดเงินตรงกับสลิป"
                onClick={() => {
                  setConfirmed((c) => ({ ...c, amount: true }));
                  setAnnounce('ยืนยันยอดเงินตรงกับสลิปแล้ว');
                  amountRef.current?.focus(); // ปุ่มหายไปหลังกด ย้ายโฟกัสกลับช่องยอดไม่ให้หลุด
                }}
              >
                ตรงกับสลิปแล้ว
              </button>
            </p>
          )}
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="entry-wallet">{walletLabel}</label>
            <select
              id="entry-wallet"
              value={walletId}
              onChange={(e) => {
                setWalletId(e.target.value);
                clearError();
              }}
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <div className={space && kind !== 'transfer' ? 'field ls-cat-field' : 'field'}>
            {space && kind !== 'transfer' ? (
              <>
                <span className="ls-cat-label">
                  <span id="entry-counter-label">{counterLabel}</span>
                  {onManageCategories && (
                    <button
                      type="button"
                      className="ls-cat-manage"
                      onClick={() => {
                        // ไปหน้าหมวดแล้วฟอร์มนี้ถูกปิด: ถ้ากรอกอะไรไว้ ถามก่อน ไม่ให้หายเงียบๆ
                        if ((amount.trim() !== '' || memo.trim() !== '') && !window.confirm('ข้อมูลที่กรอกไว้จะหาย ไปจัดการหมวดต่อไหม?')) return;
                        onManageCategories();
                      }}
                    >
                      จัดการหมวด
                    </button>
                  )}
                </span>
                <div
                  role="radiogroup"
                  aria-labelledby="entry-counter-label"
                  aria-describedby={fromDraft && counterId === '' ? 'entry-counter-hint' : undefined}
                  aria-invalid={(fromDraft && counterId === '') || undefined}
                  className="ls-cats"
                >
                  {counters.map((a) => (
                    <label key={a.id} className={counterId === a.id ? 'ls-cat is-on' : 'ls-cat'} data-tone={catTone(a.id)}>
                      <input
                        type="radio"
                        name="entry-category"
                        value={a.id}
                        checked={counterId === a.id}
                        onChange={() => {
                          setChosenCounter(a.id);
                          clearError();
                        }}
                      />
                      <span className="ls-cat-dot" aria-hidden="true">
                        {catInitial(a.name)}
                      </span>
                      <span className="ls-cat-name">
                        {a.name}
                        {a.archived ? ' (ซ่อนอยู่)' : ''}
                      </span>
                    </label>
                  ))}
                </div>
              </>
            ) : (
              <>
            <label htmlFor="entry-counter">{counterLabel}</label>
            <select
              id="entry-counter"
              ref={counterRef}
              aria-describedby={fromDraft && counterId === '' ? 'entry-counter-hint' : undefined}
              aria-invalid={(fromDraft && counterId === '') || undefined}
              value={counterId}
              onChange={(e) => {
                setChosenCounter(e.target.value);
                clearError();
              }}
            >
              {counterId === '' && <option value="">{kind === 'transfer' ? 'เลือกปลายทาง' : 'เลือกหมวด'}</option>}
              {counters.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.archived ? ' (ซ่อนอยู่)' : ''}
                </option>
              ))}
            </select>
              </>
            )}
            {autoCounter && autoCounter.kind === kind && autoCounter.id === counterId && (
              <p id="entry-counter-auto" className="field-hint">
                ตั้งหมวดให้ตามที่เคยใช้ · เปลี่ยนได้
              </p>
            )}
            {fromDraft && counterId === '' && (
              <p id="entry-counter-hint" className="field-hint">
                {kind === 'transfer' ? 'เลือกกระเป๋าปลายทางก่อนบันทึก' : 'เลือกหมวดก่อนบันทึก'}
              </p>
            )}
          </div>
        </div>

        <div className="field-row">
          <div className={dateUnverified ? 'field unverified' : 'field'}>
            <label htmlFor="entry-date">วันที่</label>
            <input
              id="entry-date"
              type="date"
              ref={dateRef}
              aria-describedby={dateUnverified ? 'entry-date-unverified' : undefined}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setConfirmed((c) => ({ ...c, date: true }));
                clearError();
              }}
            />
            {dateUnverified && (
              <p className="field-hint field-hint-warn">
                <span id="entry-date-unverified">
                  {dateReadable
                    ? 'ยังไม่ได้ยืนยัน: ตรวจวันที่ให้ตรงกับสลิป'
                    : 'อ่านวันที่จากสลิปไม่ได้ ระบบใส่วันนี้ให้ ตรวจก่อนบันทึก'}
                </span>
                <button
                  type="button"
                  className="btn btn-small"
                  aria-label={dateReadable ? 'ยืนยันว่าวันที่ตรงกับสลิป' : 'ยืนยันว่าวันที่ถูกต้อง'}
                  onClick={() => {
                    setConfirmed((c) => ({ ...c, date: true }));
                    setAnnounce('ยืนยันวันที่แล้ว');
                    dateRef.current?.focus();
                  }}
                >
                  {dateReadable ? 'ตรงกับสลิปแล้ว' : 'ถูกต้องแล้ว'}
                </button>
              </p>
            )}
          </div>
          <MemoField
            value={memo}
            onChange={setMemo}
            kind={kind}
            index={memoIndex}
            user={account?.username ?? 'local'}
            onPickCounter={(id) => {
              // ตั้งหมวดให้เฉพาะเมื่อหมวดนั้นยังเลือกได้ในฟอร์มนี้ (ผู้ใช้เปลี่ยนเองทีหลังได้ · ไม่เติมจำนวนเงิน)
              if (counters.some((a) => a.id === id)) {
                setChosenCounter(id);
                setAutoCounter({ id, kind });
              }
            }}
          />
        </div>

        {/* live region ที่คงอยู่ตลอด: ประกาศผลหลังกดยืนยัน (เมื่อข้อความเตือนหายไป โปรแกรมอ่านหน้าจอจะได้ยินผล) */}
        <p className="sr-only" role="status">
          {announce}
        </p>

        {error && (
          <p id="entry-error" role="alert" className="form-error">
            {error}
          </p>
        )}

        {onAttachSlip && !editing && !scan && (
          <div className="ls-slip">
            <input
              ref={slipFileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onAttachSlip(file);
              }}
            />
            <button type="button" className="btn btn-small" onClick={() => slipFileRef.current?.click()}>
              แนบสลิป
            </button>
            <span className="muted">อ่านจากรูปในเครื่อง แล้วให้ตรวจก่อนบันทึก · รูปไม่ถูกเก็บ</span>
          </div>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            ยกเลิก
          </button>
          <button type="submit" className="btn btn-primary" aria-disabled={saving}>
            {saving ? 'กำลังบันทึก…' : retry ? 'ลองอีกครั้ง' : editing ? 'บันทึกการแก้ไข' : 'บันทึก'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
