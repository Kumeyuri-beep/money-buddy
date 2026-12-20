import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ThemeChoice } from '../app/theme';
import { useThemeChoice } from './useThemeChoice';

export interface MobileNavTab<Id extends string> {
  id: Id;
  label: string;
  icon: string;
}
export interface MobileMoreItem<Id extends string> {
  id: Id;
  label: string;
  icon: string;
  /** พักไว้: ยังใช้ได้ แต่ติดป้าย (ตรงกับ Drawer บนคอม) */
  paused?: boolean;
}

interface Props<Id extends string> {
  /** แท็บซ้าย 2 + ขวา 1 (ภาพรวม · รายการ · [+] · บิลและเป้า) */
  tabs: readonly MobileNavTab<Id>[];
  more: readonly MobileMoreItem<Id>[];
  current: Id;
  onSelect: (id: Id) => void;
  onAdd?: () => void;
  onSignOut?: () => void;
}

const PLUS_ICON = 'M12 5v14M5 12h14';
const MORE_ICON = 'M5 12h.01M12 12h.01M19 12h.01';
const CLOSE_ICON = 'M6 6l12 12M18 6L6 18';
const PAUSED_NOTE = 'ยังใช้ได้ตามปกติ ช่วงนี้ยังไม่มีของใหม่';
const SWIPE_CLOSE_PX = 80;
const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'ตามเครื่อง' },
  { value: 'dark', label: 'มืด' },
  { value: 'light', label: 'สว่าง' },
];

function Icon({ path }: { path: string }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/**
 * แถบเมนูล่างบนจอ <1024px (mobile-v1 · เจ้าของอนุมัติ 21 ธ.ค. 2569): ภาพรวม · รายการ · [+] · บิลและเป้า · เพิ่มเติม
 * "เพิ่มเติม" เปิดแผ่นจากล่าง (เกษียณ ภาษี พอร์ต ถัวเฉลี่ย ธีม โปรไฟล์ ออกจากระบบ) · ซ่อนบนคอม (CSS) · ไม่มีสูตรเงิน
 */
export function MobileNav<Id extends string>({ tabs, more, current, onSelect, onAdd, onSignOut }: Props<Id>) {
  const [open, setOpen] = useState(false);
  const [dragY, setDragY] = useState(0);
  const moreRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<number | null>(null);
  const { choice, pick } = useThemeChoice();
  const moreActive = more.some((m) => m.id === current);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setDragY(0);
    touchStart.current = null;
    if (restoreFocus) window.setTimeout(() => moreRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const active = sheetRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    (active ?? sheetRef.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) close(false);
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open, close]);

  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const nodes = Array.from(sheetRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (nodes.length === 0) return;
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !sheetRef.current?.contains(a))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (a === last || !sheetRef.current?.contains(a))) {
      e.preventDefault();
      first.focus();
    }
  };
  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStart.current = (sheetRef.current?.scrollTop ?? 0) > 0 ? null : (e.touches[0]?.clientY ?? null);
  };
  const onTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStart.current === null) return;
    const dy = (e.touches[0]?.clientY ?? touchStart.current) - touchStart.current;
    setDragY(dy > 0 ? dy : 0);
  };
  const onTouchEnd = () => {
    if (dragY > SWIPE_CLOSE_PX) close();
    else setDragY(0);
    touchStart.current = null;
  };

  const tab = (t: MobileNavTab<Id>) => {
    const active = t.id === current;
    return (
      <li key={t.id}>
        <button type="button" className={active ? 'mnav-tab mnav-tab-active' : 'mnav-tab'} aria-current={active ? 'page' : undefined} onClick={() => onSelect(t.id)}>
          <Icon path={t.icon} />
          <span>{t.label}</span>
        </button>
      </li>
    );
  };

  return (
    <>
      <nav className="mnav" aria-label="เมนูหลัก">
        <ul>
          {tabs.slice(0, 2).map(tab)}
          <li className="mnav-plus-cell">
            {onAdd && (
              <button type="button" className="mnav-plus" aria-label="เพิ่มรายการ" aria-haspopup="dialog" onClick={onAdd}>
                <Icon path={PLUS_ICON} />
              </button>
            )}
          </li>
          {tabs.slice(2).map(tab)}
          <li>
            <button
              ref={moreRef}
              type="button"
              className={moreActive ? 'mnav-tab mnav-tab-active' : 'mnav-tab'}
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={open ? 'mobile-more-sheet' : undefined}
              onClick={() => setOpen((v) => !v)}
            >
              <Icon path={MORE_ICON} />
              <span>เพิ่มเติม</span>
            </button>
          </li>
        </ul>
      </nav>
      {open &&
        createPortal(
          <>
            <div className="sheet-backdrop mnav-backdrop" onClick={() => close()} aria-hidden="true" />
            <div
              id="mobile-more-sheet"
              ref={sheetRef}
              className="sheet mnav-sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-more-title"
              style={dragY > 0 ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined}
              onKeyDown={trapTab}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
              <div className="sheet-handle" aria-hidden="true" />
              <div className="sheet-head">
                <h2 id="mobile-more-title">เพิ่มเติม</h2>
                <button type="button" className="sheet-close" aria-label="ปิดเมนู" onClick={() => close()}>
                  <Icon path={CLOSE_ICON} />
                </button>
              </div>
              <ul className="mnav-more-list">
                {more.map((m) => {
                  const active = m.id === current;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        className={active ? 'sheet-item mnav-more-item sheet-item-active' : 'sheet-item mnav-more-item'}
                        aria-current={active ? 'page' : undefined}
                        aria-describedby={m.paused ? 'mnav-paused-note' : undefined}
                        onClick={() => {
                          onSelect(m.id);
                          close();
                        }}
                      >
                        <Icon path={m.icon} />
                        <span>{m.label}</span>
                        {m.paused && <small className="mnav-paused">พักไว้</small>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <span id="mnav-paused-note" className="sr-only">
                พักไว้: {PAUSED_NOTE}
              </span>
              <fieldset className="mnav-theme">
                <legend>ธีม</legend>
                <div role="group" aria-label="ธีมสี">
                  {THEMES.map((t) => (
                    <button key={t.value} type="button" className="mnav-theme-btn" aria-pressed={choice === t.value} onClick={() => void pick(t.value)}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              {onSignOut && (
                <button
                  type="button"
                  className="btn btn-ghost mnav-signout"
                  onClick={() => {
                    close(false);
                    onSignOut();
                  }}
                >
                  ออกจากระบบ
                </button>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
