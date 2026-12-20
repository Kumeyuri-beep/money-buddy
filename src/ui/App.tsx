import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { thaiIsoDate, thaiMonthKeyLabel } from '../app/dates';
import { markBackupDone, snoozeBackupReminder } from '../app/backupReminder';
import { cashFlowViewPatch, type CashFlowView } from '../app/cashFlowView';
import { DESKTOP_THEME_QUERY, applyTheme, parseThemeChoice, readStoredTheme, storeTheme, type ThemeChoice } from '../app/theme';
import { notifyThemeChanged, useThemeChoice } from './useThemeChoice';
import { useDesktop } from './useDesktop';
import { downloadBackup } from './backup';
import { restoreFocus } from './focus';
import { describeEntry } from '../app/describe';
import { walletOptions } from '../app/entryForm';
import { learnFromHistory } from '../app/quickText';
import { formatBaht, satang } from '../domain/money/satang';
import { draftFromOcrTexts, type SlipDraft } from '../app/slipParser';
import type { BillRow } from '../app/billsView';
import type { FinanceSettings } from '../domain/bills/settings';
import type { Bill } from '../domain/bills/types';
import { runIntegrityCheck } from '../domain/ledger/integrity';
import type { Entry } from '../domain/ledger/types';
import { readSlipImage, type SlipOcrPhase } from '../ocr/readSlip';
import { db } from '../storage/instance';
import {
  clearMigrationSnapshot,
  migrationSnapshotInfo,
  type Ledger,
  type PayBillResult,
} from '../storage/repository';
import { friendlyError } from '../app/errorText';
import { useRepository } from './RepositoryContext';
import { AddEntryDialog } from './AddEntryDialog';
import { canRestoreDeletedBill } from '../domain/bills/restore';
import { BillDialog } from './BillDialog';
import { BillsView, type SnapshotInfo } from './BillsView';
import { PayBillDialog } from './PayBillDialog';
import { ErrorBoundary } from './ErrorBoundary';
import { Header } from './Header';
import { IntegrityBanner, IntegrityStatus } from './Integrity';
import { LedgerView } from './LedgerView';
import type { SaveSignal } from './useLedgerFx';
import { Setup } from './Setup';
import { FORM_SETTINGS_KEYS, formSettingsPatch } from '../domain/bills/settingsPatch';
import { brandPatch, menuNamePatch, type BrandInput } from '../app/brandEdit';
import type { MenuId } from '../domain/bills/brandSettings';
import { AccountView, AveragingView, InvestMode, RetirementView, TaxPortfolioLink, TaxView, ViewLoading } from './lazyViews';
import { Shell, type ViewId } from './Shell';
import { initialView, useViewHistory } from './useViewHistory';
import { ScanStatus } from './ScanStatus';
import { Toast } from './Toast';
import { useAccount } from './AuthContext';
import { Today } from './Today';
import { useSlipIntake } from './useSlipIntake';
import { useThaiToday } from './useThaiClock';

type State =
  | { status: 'loading' }
  | { status: 'setup' }
  | { status: 'ready'; ledger: Ledger; bills: Bill[]; settings: FinanceSettings; snapshot: SnapshotInfo | null }
  | { status: 'error'; message: string };

type DialogState =
  | { mode: 'add' }
  | { mode: 'edit'; entry: Entry }
  | { mode: 'scan'; draft: SlipDraft }
  | { mode: 'bill'; editing?: Bill }
  | { mode: 'pay'; row: BillRow }
  | null;

interface ScanProgress {
  progress: number;
  phase: SlipOcrPhase;
}

interface ToastState {
  message: string;
  /** ผิดพลาด: ใช้ role=alert และอยู่นานขึ้น */
  tone?: 'error';
  /** มีค่าเมื่อกดเลิกทำได้ */
  undo?: () => Promise<void>;
}

/** แถบแจ้งผลหายเองช้าลง (WCAG 2.2.1) และหยุดนับเมื่อเมาส์/โฟกัสอยู่บนแถบ · ข้อความผิดพลาดอยู่นานกว่า */
const TOAST_MS = 20_000;
const TOAST_ERROR_MS = 30_000;

/** ชื่อหน้า (ใช้เป็น document.title และให้โปรแกรมอ่านหน้าจอรู้ว่าหน้าเปลี่ยน) */
const VIEW_TITLE: Record<ViewId, string> = {
  today: 'ภาพรวม',
  ledger: 'รายรับ-รายจ่าย',
  bills: 'บิลและเป้า',
  account: 'โปรไฟล์',
  averaging: 'ถัวเฉลี่ยต้นทุน',
  portfolio: 'พอร์ตการลงทุน',
  retirement: 'วางแผนเกษียณ',
  tax: 'คำนวณภาษี',
};


export function App() {
  const repo = useRepository();
  const [state, setState] = useState<State>({ status: 'loading' });
  const { username, signOut } = useAccount();
  const [view, setView] = useState<ViewId>(initialView);
  const desktop = useDesktop();
  const { resolved: themeResolved } = useThemeChoice();
  // ธีมอวกาศของหน้าต่างเพิ่มรายการ: เฉพาะเปิดจากหน้ารายรับ-รายจ่าย บนคอม โหมดมืด (ที่อื่นและมือถือคงเดิม)
  const spaceDialog = view === 'ledger' && desktop && themeResolved === 'dark';
  useViewHistory(view, setView);
  // "วันนี้" ตามเวลาไทย อัปเดตเองเมื่อข้ามเที่ยงคืนหรือกลับมาเปิดแท็บ (ต้องเรียก hook ก่อน return ใดๆ)
  const today = useThaiToday();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [lastSave, setLastSave] = useState<SaveSignal | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [toastHeld, setToastHeld] = useState(false);
  // เลขลำดับของ toast: เปลี่ยนทุกครั้งที่ toast เปลี่ยน ให้ Toast ติดตั้งใหม่ (กัน held ค้าง และกัน role เปลี่ยนบน node เดิมจนโปรแกรมอ่านจอไม่อ่าน)
  const [toastSeq, setToastSeq] = useState(0);
  const [scanning, setScanning] = useState<ScanProgress | null>(null);
  const scanLock = useRef(false);
  const [backupNote, setBackupNote] = useState('');

  const refresh = useCallback(async () => {
    try {
      if (await repo.isEmpty()) setState({ status: 'setup' });
      else {
        const [ledger, bills, settings, snapshot] = await Promise.all([
          repo.loadLedger(),
          repo.loadBills(),
          repo.loadSettings(),
          migrationSnapshotInfo(db),
        ]);
        setState({ status: 'ready', ledger, bills, settings, snapshot });
      }
    } catch (e) {
      setState({ status: 'error', message: `เปิดที่เก็บข้อมูลไม่ได้ (${friendlyError(e, 'ลองโหลดหน้านี้ใหม่')})` });
    }
  }, [repo]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // ธีม: ค่าในบัญชีมาก่อนค่าในเครื่อง (ตามผู้ใช้ไปทุกเครื่อง) · ไม่ได้ตั้งในบัญชี = ตามเครื่อง · ค่าในเครื่องมีไว้กันจอกะพริบตอนเปิดเท่านั้น
  const accountTheme: ThemeChoice | null = state.status === 'ready' ? parseThemeChoice(state.settings.theme) : null;
  useEffect(() => {
    if (accountTheme === null) return;
    storeTheme(accountTheme);
    applyTheme(accountTheme);
    notifyThemeChanged();
  }, [accountTheme]);
  // เลือก "ตามเครื่อง" แล้วเครื่องสลับมืด/สว่าง: ปรับสีแถบมือถือตาม · ย่อ/ขยายหน้าต่างข้าม 1024px: คอมค่าเริ่มต้นมืด มือถือตามเครื่อง
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const queries = [window.matchMedia('(prefers-color-scheme: light)'), window.matchMedia(DESKTOP_THEME_QUERY)];
    const onChange = () => {
      applyTheme(readStoredTheme());
      notifyThemeChanged();
    };
    queries.forEach((mq) => mq.addEventListener('change', onChange));
    return () => queries.forEach((mq) => mq.removeEventListener('change', onChange));
  }, []);

  // จำมุมมองการ์ดเงินเข้า-ออกบนมือถือ (เขียนเฉพาะคีย์ cashFlowView ผ่าน merge_settings) แล้วโหลดค่าใหม่ให้หน้าอื่นเห็นตรงกัน
  const saveCashFlowView = useCallback(
    async (view: CashFlowView) => {
      try {
        await repo.updateSettings(['cashFlowView'], () => cashFlowViewPatch(view));
      } finally {
        await refresh();
      }
    },
    [repo, refresh],
  );

  // ชื่อเมนู/ชื่อแอป/โลโก้ใน Drawer (home v2 PR 4): เขียนเฉพาะคีย์นั้นผ่าน merge_settings_if · คืนข้อความปัญหาให้ช่องแก้แสดง (null = สำเร็จ)
  const saveMenuName = useCallback(
    async (id: ViewId, text: string, defaultLabel: string): Promise<string | null> => {
      // ตรวจข้อความก่อน (ไม่ขึ้นกับค่าปัจจุบัน) แล้วค่อยรวมกับชื่อเมนูล่าสุดในฐานข้อมูล
      const check = menuNamePatch(undefined, id as MenuId, text, defaultLabel);
      if (!check.ok) return check.problem;
      try {
        await repo.updateSettings(['menuNames'], (cur) => {
          const r = menuNamePatch(cur.menuNames, id as MenuId, text, defaultLabel);
          return r.ok ? r.patch : {};
        });
      } catch (e) {
        return friendlyError(e, 'บันทึกชื่อเมนูไม่สำเร็จ ลองใหม่อีกครั้ง');
      }
      await refresh();
      return null;
    },
    [repo, refresh],
  );
  const saveBrand = useCallback(
    async (input: BrandInput | null): Promise<string | null> => {
      const r = input ? brandPatch(input) : ({ ok: true, patch: { brand: null } } as const);
      if (!r.ok) return r.problem;
      try {
        await repo.updateSettings(['brand'], () => r.patch);
      } catch (e) {
        return friendlyError(e, 'บันทึกชื่อแอปและโลโก้ไม่สำเร็จ ลองใหม่อีกครั้ง');
      }
      await refresh();
      return null;
    },
    [repo, refresh],
  );

  // ผลตรวจความถูกต้องของสมุดบัญชี คำนวณใหม่เมื่อข้อมูลเปลี่ยนเท่านั้น
  const integrity = useMemo(
    () => (state.status === 'ready' ? runIntegrityCheck(state.ledger.accounts, state.ledger.entries) : null),
    [state],
  );

  useEffect(() => {
    setToastHeld(false);
    setToastSeq((n) => n + 1);
  }, [toast]);

  useEffect(() => {
    if (!toast) return;
    if (toastHeld) return; // เมาส์/โฟกัสอยู่บนแถบ: ไม่นับเวลา
    const timer = window.setTimeout(() => setToast(null), toast.tone === 'error' ? TOAST_ERROR_MS : TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, toastHeld]);

  // เปลี่ยนหน้า: ตั้งชื่อหน้า และย้ายโฟกัสไปหัวข้อหน้า (รอบแรกไม่ย้าย) เพื่อให้โปรแกรมอ่านหน้าจอรู้ว่าหน้าเปลี่ยน
  // รอ 60 ms: เมนูมือถือคืนโฟกัสให้ปุ่มลอยด้วย setTimeout 0 ต้องให้ย้ายโฟกัสของหน้าทำทีหลัง
  const firstView = useRef(true);
  useEffect(() => {
    document.title = `${VIEW_TITLE[view]} - Money Buddy`;
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    let attempt = 0;
    let timer = 0;
    // ผู้ใช้กด/คลิกอะไรเองระหว่างรอหน้า lazy (เช่น เปิดช่องแก้ชื่อใน Drawer แล้วกด Esc กลับมาที่ดินสอ): เลิกย้ายโฟกัส ไม่แย่งทีหลัง
    // ฟังเฉพาะการกด/คลิกของผู้ใช้ (ไม่ใช่ focusin) เพราะเมนูมือถือคืนโฟกัสให้ปุ่มลอยด้วยโค้ด ซึ่งยังต้องย้ายตามเดิม
    let userActed = false;
    // ไม่นับ: ปุ่มปรับ (Shift/Ctrl/Alt/Meta/CapsLock เช่น Control หยุดเสียง VoiceOver) · ปุ่มกดค้างยิงซ้ำ · แตะจอสัมผัส (มือถือคงพฤติกรรมเดิม)
    const onUserInput = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.repeat || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key))) return;
      if (e.type === 'pointerdown' && (e as PointerEvent).pointerType !== 'mouse') return;
      userActed = true;
    };
    document.addEventListener('pointerdown', onUserInput, true);
    document.addEventListener('keydown', onUserInput, true);
    const focusTitle = () => {
      // โฟกัสหลุดไปที่ body (ปุ่มเดิมถูกถอดออก) ยังย้ายไปหัวข้อได้
      if (userActed && document.activeElement && document.activeElement !== document.body) return;
      // ถ้ามี dialog เปิดอยู่ หรือหน้าล้ม (กล่องของ ErrorBoundary ย้ายโฟกัสของตัวเองแล้ว) ไม่แย่งโฟกัส
      // (ไม่ใช้ role=alert ทั่วไป: ป้ายตรวจบัญชีเป็น role=alert ค้างอยู่ใน main ทำให้ไม่ย้ายโฟกัสเลยทุกหน้า)
      if (document.querySelector('dialog[open]') || document.querySelector('main [data-view-error]')) return;
      // ผู้ใช้โฟกัสบางอย่างในเนื้อหาของหน้าไปแล้ว (เช่น Tab ไปที่แถวระหว่างรอหน้า lazy): ไม่แย่งคืน
      // (โฟกัสนอกเนื้อหาของหน้า เช่น ปุ่มเมนูมือถือที่คืนโฟกัสด้วย setTimeout 0 หรือช่องเพิ่มด่วนด้านบน ยังถูกย้ายตามเดิม)
      const root = document.getElementById('view-root');
      const now = document.activeElement;
      if (root && now instanceof HTMLElement && root.contains(now)) return;
      // ผู้ใช้เปิดช่องแก้ชื่อใน Drawer ระหว่างรอหน้า lazy: ไม่แย่งโฟกัสออกจากช่องที่กำลังพิมพ์ (home v2 PR 4)
      if (now instanceof HTMLElement && now.closest('.drawer-edit-box, .drawer-brand-form')) return;
      // หัวข้อหน้า: h2.page-title หรือหัวข้อที่หน้าระบุเอง (หน้าลงทุนใช้ h1 ที่อ่านด้วยโปรแกรมอ่านหน้าจอ)
      const title = document.querySelector<HTMLElement>('main h2.page-title, main [data-page-title]');
      // หน้าที่โหลดทีหลัง (lazy) ยังไม่มีหัวข้อ: รอแล้วลองใหม่ ครบเวลาแล้วค่อยไปที่เนื้อหาหลัก
      if (!title && attempt++ < 30) {
        timer = window.setTimeout(focusTitle, 100);
        return;
      }
      const target = title ?? document.getElementById('main');
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
      // หัวข้อมีแล้วแต่หน้ายังไม่พร้อมแสดง (โฟกัสไม่เข้า): ลองใหม่ภายในเวลาเดิม
      if (title && document.activeElement !== title && attempt++ < 30) timer = window.setTimeout(focusTitle, 100);
    };
    timer = window.setTimeout(focusTitle, 60);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onUserInput, true);
      document.removeEventListener('keydown', onUserInput, true);
    };
  }, [view]);

  /** ทำงานหนึ่งอย่าง แล้วโหลดข้อมูลใหม่และแจ้งผล ถ้าพลาดแจ้งข้อความผิดพลาดแทน */
  const run = async (action: () => Promise<ToastState>) => {
    try {
      const next = await action();
      await refresh();
      setToast(next);
    } catch (e) {
      await refresh();
      setToast({ message: friendlyError(e), tone: 'error' });
    }
  };

  /** สแกนสลิป: อ่านรูปบนเครื่อง -> เปิดฟอร์มพร้อมค่าที่เติมให้ตรวจ (ไม่บันทึกเอง รูปไม่ถูกเก็บ) */
  const scanSlip = async (file: File) => {
    if (state.status !== 'ready') return;
    // ล็อกด้วย ref (ไม่ใช่ state): วาง/ลากรูปสองครั้งติดกันก่อนหน้าจอ render ใหม่ จะไม่เปิด worker ซ้อน
    if (scanLock.current) {
      setToast({ message: 'กำลังอ่านสลิปอยู่ รอสักครู่' });
      return;
    }
    scanLock.current = true;
    const { accounts, entries } = state.ledger;
    setToast(null);
    setScanning({ progress: 0, phase: 'preparing' });
    try {
      const texts = await readSlipImage(file, { onProgress: (progress, phase) => setScanning({ progress, phase }) });
      const draft = draftFromOcrTexts(texts, { accounts, today: thaiIsoDate(), learned: learnFromHistory(accounts, entries) });
      if (draft) setDialog({ mode: 'scan', draft });
      else setToast({ message: 'อ่านข้อมูลจากสลิปไม่ได้ ลองรูปที่ชัดขึ้น หรือกด "เพิ่มรายการ" เพื่อกรอกเอง' });
    } catch (e) {
      setToast({ message: friendlyError(e), tone: 'error' });
    } finally {
      scanLock.current = false;
      setScanning(null);
    }
  };

  // รับรูปจากการวาง (Ctrl+V) และการลากมาวาง เฉพาะตอนไม่ได้เปิดฟอร์มอยู่
  const { dragging } = useSlipIntake(state.status === 'ready' && !dialog, (file) => void scanSlip(file));

  const reset = async () => {
    const ok = window.confirm(
      'ล้างข้อมูลทั้งหมดและเริ่มใหม่?\nรวมบิลประจำและค่าตั้งค่า\nการกระทำนี้ย้อนกลับไม่ได้ ถ้ายังไม่ได้เก็บไฟล์ ให้ยกเลิก แล้วกด "ดาวน์โหลดข้อมูลของฉัน" ในหน้าโปรไฟล์ก่อน',
    );
    if (!ok) return;
    // ออนไลน์: ฐานข้อมูลถามรหัสผ่านและจำกัดการลอง · ยกเลิก/รหัสผิดแจ้งทาง toast ไม่ล้างอะไร
    await run(async () => {
      await repo.resetAll();
      setView('today');
      return { message: 'ล้างข้อมูลทั้งหมดแล้ว' };
    });
  };

  if (state.status === 'loading') {
    return (
      <Shell showNav={false}>
        <p className="muted" role="status">
          กำลังเปิดข้อมูล…
        </p>
      </Shell>
    );
  }

  if (state.status === 'error') {
    return (
      <Shell showNav={false}>
        <h1>เปิดข้อมูลไม่ได้</h1>
        <p role="alert" className="form-error">
          {state.message}
        </p>
        <p className="muted">ตรวจว่าอินเทอร์เน็ตใช้ได้ แล้วโหลดหน้านี้ใหม่ ข้อมูลของคุณยังอยู่ครบ ถ้ายังเป็นอีกให้แจ้งผู้ดูแล</p>
      </Shell>
    );
  }

  if (state.status === 'setup') {
    return (
      <Shell showNav={false}>
        <Setup onDone={() => void refresh()} />
      </Shell>
    );
  }

  const { accounts } = state.ledger;
  const label = (entry: Entry) => `${entry.memo} ${describeEntry(accounts, entry).amountText}`;

  const saved = (entry: Entry, before?: Entry) => {
    setDialog(null);
    setLastSave((s) => ({ id: entry.id, seq: (s?.seq ?? 0) + 1, at: Date.now() })); // บอกหน้ารายรับ-รายจ่ายว่านี่คือบันทึกทีละรายการ (R33.1 ก)
    void run(async () =>
      before
        ? {
            message: `แก้ไขแล้ว: ${label(entry)}`,
            undo: () =>
              run(async () => {
                await repo.updateEntry(before.id, before);
                return { message: 'ย้อนการแก้ไขแล้ว' };
              }),
          }
        : {
            message: `บันทึกแล้ว: ${label(entry)}`,
            undo: () =>
              run(async () => {
                await repo.deleteEntry(entry.id);
                return { message: 'เลิกทำแล้ว รายการถูกลบ' };
              }),
          },
    );
  };

  const remove = (entry: Entry) =>
    void run(async () => {
      const removed = await repo.deleteEntry(entry.id);
      return {
        message: `ลบแล้ว: ${label(removed)}`,
        undo: () =>
          run(async () => {
            await repo.appendEntry(removed);
            return { message: 'กู้คืนรายการแล้ว' };
          }),
      };
    });

  const billAmountText = (bill: Bill) => formatBaht(satang(bill.amount));

  const billSaved = (bill: Bill, before?: Bill) => {
    setDialog(null);
    void run(async () =>
      before
        ? {
            message: `แก้ไขบิลแล้ว: ${bill.name}`,
            undo: () =>
              run(async () => {
                await repo.updateBill(before);
                return { message: 'ย้อนการแก้ไขบิลแล้ว' };
              }),
          }
        : {
            message: `เพิ่มบิลแล้ว: ${bill.name} ${billAmountText(bill)}`,
            undo: () =>
              run(async () => {
                await repo.deleteBill(bill.id);
                return { message: 'เลิกทำแล้ว บิลถูกลบ' };
              }),
          },
    );
  };

  const removeBill = (bill: Bill) => {
    // บิลที่มีสถานะจ่ายซึ่งกู้คืนด้วยเลิกทำไม่ได้ (ไม่มีรายการจ่ายผูก เช่น จ่ายไว้ก่อนมีการผูกบิล): เก็บถาวรแทนลบ เพื่อไม่ให้บิลหายถาวร (M2-G)
    if (state.status === 'ready' && !canRestoreDeletedBill(bill, state.ledger.entries)) {
      if (!window.confirm(`เก็บถาวรบิล "${bill.name}"?\nบิลนี้บันทึกสถานะจ่ายไว้ก่อนมีการผูกรายการ ลบแล้วกู้คืนไม่ได้ จึงเก็บถาวร (ซ่อนจากรายการ ข้อมูลไม่หาย) แทน\nรายการเงินที่เคยจ่ายไปแล้วไม่ถูกลบ`)) return;
      void run(async () => {
        await repo.updateBill({ ...bill, archived: true });
        return {
          message: `เก็บถาวรบิลแล้ว: ${bill.name}`,
          undo: () =>
            run(async () => {
              await repo.updateBill({ ...bill, archived: false });
              return { message: 'นำบิลกลับมาแสดงแล้ว' };
            }),
        };
      });
      return;
    }
    if (!window.confirm(`ลบบิล "${bill.name}"?\nรายการเงินที่เคยจ่ายไปแล้วไม่ถูกลบ`)) return;
    void run(async () => {
      const removed = await repo.deleteBill(bill.id);
      return {
        message: `ลบบิลแล้ว: ${removed.name}`,
        undo: () =>
          run(async () => {
            await repo.addBill(removed, today);
            return { message: 'กู้คืนบิลแล้ว' };
          }),
      };
    });
  };

  /** นำบิลที่เก็บถาวรกลับมา (เลิกทำ = เก็บถาวรอีกครั้ง) · ไม่แตะรายการเงิน */
  const unarchiveBill = (bill: Bill) => {
    void run(async () => {
      await repo.updateBill({ ...bill, archived: false });
      return {
        message: `นำบิลกลับมาแสดงแล้ว: ${bill.name}`,
        undo: () =>
          run(async () => {
            await repo.updateBill({ ...bill, archived: true });
            return { message: `เก็บถาวรบิลอีกครั้งแล้ว: ${bill.name}` };
          }),
      };
    });
  };

  const billPaid = (row: BillRow, result: PayBillResult) => {
    setDialog(null);
    void run(async () => ({
      // แสดงยอดที่บันทึกจริง (อาจต่างจากยอดบิล) ไม่ใช่ยอดบิล
      message: `จ่ายบิลแล้ว: ${row.bill.name} ${formatBaht(satang(result.entry.lines[0]?.amount ?? row.bill.amount))} รอบ ${thaiMonthKeyLabel(result.cycle)}`,
      undo: () =>
        run(async () => {
          await repo.undoPayBill({ entryId: result.entry.id, billId: row.bill.id, cycle: result.cycle, before: result.before });
          return { message: 'เลิกทำแล้ว รายการจ่ายบิลถูกลบ' };
        }),
    }));
  };

  /** ยกเลิกการจ่ายบิล: ลบรายการและคืนสถานะบิลพร้อมกัน ไม่มี undo (จ่ายใหม่ได้จากหน้าบิล) */
  const confirmCancel = (name: string, cycle: string | undefined): boolean =>
    window.confirm(
      `ยกเลิกการจ่าย "${name}"${cycle ? ` รอบ ${thaiMonthKeyLabel(cycle)}` : ''}?\nรายการจ่ายจะถูกลบและเงินกลับเข้ากระเป๋า บิลจะกลับเป็นยังไม่จ่าย`,
    );

  const cancelPaymentOfEntry = (entry: Entry) => {
    if (!confirmCancel(entry.memo, entry.bill?.cycle)) return;
    void run(async () => {
      await repo.cancelBillPayment(entry.id);
      return { message: `ยกเลิกการจ่ายแล้ว: ${entry.memo}` };
    });
  };

  const cancelPaymentOfBill = (bill: Bill) => {
    if (!confirmCancel(bill.name, bill.lastPaidMonth)) return;
    void run(async () => {
      await repo.cancelLatestBillPayment(bill.id);
      return { message: `ยกเลิกการจ่ายแล้ว: ${bill.name}` };
    });
  };

  const clearSnapshot = () => {
    const ok = window.confirm(
      'ลบสำเนาข้อมูลก่อนอัปเกรด?\nข้อมูลที่ใช้งานอยู่ไม่ถูกแตะ แต่สำเนานี้จะกู้คืนไม่ได้อีก',
    );
    if (!ok) return;
    void run(async () => {
      await clearMigrationSnapshot(db);
      return { message: 'ลบสำเนาก่อนอัปเกรดแล้ว' };
    });
  };

  const openAdd = () => setDialog({ mode: 'add' });

  // แถบเตือนสำรองข้อมูล: ดาวน์โหลดสำเร็จแล้วจึงจดวันที่ (ดาวน์โหลดไม่สำเร็จ = ไม่จด แถบยังอยู่)
  const downloadFromReminder = async () => {
    setBackupNote('');
    try {
      await downloadBackup(repo);
    } catch {
      setBackupNote('ดาวน์โหลดไม่สำเร็จ ลองอีกครั้ง');
      return;
    }
    try {
      await markBackupDone(repo, thaiIsoDate());
    } catch {
      setBackupNote('ได้ไฟล์แล้ว แต่จดวันที่ไม่สำเร็จ แถบนี้อาจยังขึ้นอยู่');
      return;
    }
    await refresh();
    restoreFocus(null); // แถบหายไปแล้ว: คืนโฟกัสคีย์บอร์ดให้เนื้อหาหลัก ไม่ให้หลุดไป body
  };
  const snoozeReminder = async () => {
    setBackupNote('');
    try {
      await snoozeBackupReminder(repo, thaiIsoDate());
    } catch (e) {
      setBackupNote(friendlyError(e, 'ลองอีกครั้ง'));
      return;
    }
    await refresh();
    restoreFocus(null);
  };

  return (
    <Shell
      accountName={username}
      onSignOut={() => void signOut()}
      current={view}
      onNavigate={setView}
      onAdd={openAdd}
      status={integrity ? <IntegrityStatus report={integrity} /> : null}
      menuNames={state.settings.menuNames}
      brand={state.settings.brand}
      onSaveMenuName={saveMenuName}
      onSaveBrand={saveBrand}
    >
      <Header
        ledger={state.ledger}
        onAdd={openAdd}
        onQuickSaved={(entry) => saved(entry)}
        onStale={() => void refresh()}
        onScan={(file) => void scanSlip(file)}
        scanning={scanning !== null}
      />

      {integrity && <IntegrityBanner report={integrity} />}

      {/* เนื้อหาของหน้า (display: contents ไม่เปลี่ยนเลย์เอาต์) ใช้ตัดสินว่าผู้ใช้โฟกัสในหน้าแล้วหรือยัง ตอนเปลี่ยนหน้า */}
      <div id="view-root" style={{ display: 'contents' }}>
      <ErrorBoundary resetKey={view}>
      <Suspense fallback={<ViewLoading />}>
      {view === 'today' ? (
        <Today
          ledger={state.ledger}
          onAdd={openAdd}
          onOpenLedger={() => setView('ledger')}
          finance={{ bills: state.bills, settings: state.settings }}
          onOpenBills={() => setView('bills')}
          onOpenPortfolio={() => setView('portfolio')}
          onOpenRetirement={() => setView('retirement')}
          onOpenAveraging={() => setView('averaging')}
          onOpenTax={() => setView('tax')}
          today={today}
          backup={{ onDownload: () => void downloadFromReminder(), onSnooze: () => void snoozeReminder(), note: backupNote }}
          onCashFlowView={saveCashFlowView}
        />
      ) : view === 'account' ? (
        <AccountView onReset={() => void reset()} brand={state.settings.brand} onWalletsChanged={() => void refresh()} onBackedUp={() => void refresh()} />
      ) : view === 'averaging' ? (
        <AveragingView />
      ) : view === 'retirement' ? (
        <RetirementView today={today} />
      ) : view === 'tax' ? (
        <TaxView portfolio={(fill, current) => <TaxPortfolioLink onFill={fill} current={current} />} />
      ) : view === 'portfolio' ? (
        <InvestMode today={today} accounts={accounts} entries={state.ledger.entries} wallets={walletOptions(accounts).map((a) => ({ id: a.id, name: a.name }))} onLedgerChanged={() => void refresh()} onOpenRetirement={() => setView('retirement')} />
      ) : view === 'bills' ? (
        <BillsView
          bills={state.bills}
          settings={state.settings}
          snapshot={state.snapshot}
          today={today}
          onAdd={() => setDialog({ mode: 'bill' })}
          onEdit={(bill) => setDialog({ mode: 'bill', editing: bill })}
          onDelete={removeBill}
          onPay={(row) => setDialog({ mode: 'pay', row })}
          onCancelPay={cancelPaymentOfBill}
          onUnarchive={unarchiveBill}
          onSaveSettings={async (settings, baseline) => {
            try {
              // เขียนเฉพาะคีย์ของฟอร์ม (ไม่แตะแผน DCA/รายชื่อเกษียณ/ป้ายภาษี) แบบ compare-and-set กับค่าที่ฟอร์มแสดงอยู่
              await repo.updateSettings(FORM_SETTINGS_KEYS, () => formSettingsPatch(settings), { baseline });
            } finally {
              await refresh(); // ชนกับแท็บอื่นก็โหลดค่าล่าสุดมาแสดง
            }
          }}
          onClearSnapshot={clearSnapshot}
        />
      ) : (
        <LedgerView
          ledger={state.ledger}
          onAdd={openAdd}
          onEdit={(entry) => setDialog({ mode: 'edit', entry })}
          onDelete={remove}
          onCancelPayment={cancelPaymentOfEntry}
          settings={state.settings}
          onOpenBills={() => setView('bills')}
          lastSave={lastSave}
        />
      )}
      </Suspense>
      </ErrorBoundary>
      </div>

      {dialog?.mode === 'bill' && (
        <BillDialog
          key={dialog.editing?.id ?? 'new-bill'}
          accounts={accounts}
          {...(dialog.editing ? { editing: dialog.editing } : {})}
          today={today}
          onClose={() => setDialog(null)}
          onSaved={billSaved}
        />
      )}

      {dialog?.mode === 'pay' && (
        <PayBillDialog
          key={dialog.row.bill.id}
          row={dialog.row}
          accounts={accounts}
          today={today}
          onClose={() => setDialog(null)}
          onPaid={billPaid}
        />
      )}

      {dialog && dialog.mode !== 'bill' && dialog.mode !== 'pay' && (
        <AddEntryDialog
          key={dialog.mode === 'edit' ? dialog.entry.id : dialog.mode === 'scan' ? 'scan' : 'add'}
          accounts={accounts}
          entries={state.ledger.entries}
          scan={dialog.mode === 'scan' ? dialog.draft : undefined}
          editing={dialog.mode === 'edit' ? dialog.entry : undefined}
          onClose={() => setDialog(null)}
          onSaved={saved}
          onStale={() => void refresh()}
          space={spaceDialog}
          onAttachSlip={(file) => {
            setDialog(null);
            void scanSlip(file);
          }}
          onManageCategories={() => {
            setDialog(null);
            setView('account');
          }}
        />
      )}

      {scanning && <ScanStatus progress={scanning.progress} phase={scanning.phase} />}

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <p>ปล่อยรูปสลิปที่นี่เพื่อสแกน</p>
        </div>
      )}

      {toast && (
        <Toast
          key={toastSeq}
          message={toast.message}
          actionLabel={toast.undo ? 'เลิกทำ' : undefined}
          onAction={toast.undo ? () => void toast.undo?.() : undefined}
          onDismiss={() => setToast(null)}
          tone={toast.tone}
          onHold={setToastHeld}
        />
      )}
    </Shell>
  );
}
