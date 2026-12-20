import type { ReactNode } from 'react';
import type { BrandInput } from '../app/brandEdit';
import type { BrandSettings, MenuNames } from '../domain/bills/brandSettings';
import { Drawer, type DrawerGroup } from './Drawer';
import { MobileNav } from './MobileNav';

export type ViewId = 'today' | 'ledger' | 'bills' | 'account' | 'averaging' | 'portfolio' | 'retirement' | 'tax';

interface ShellProps {
  children: ReactNode;
  /** แสดงเมนูหลักหรือไม่ (หน้าตั้งต้นไม่แสดง) */
  showNav?: boolean;
  current?: ViewId;
  onNavigate?: (view: ViewId) => void;
  /** สถานะท้ายแถบข้าง (ผลตรวจความถูกต้องของสมุดบัญชี) */
  status?: ReactNode;
  /** ปุ่มด้านล่างแถบข้าง */
  footer?: ReactNode;
  /** ชื่อผู้ใช้ที่ล็อกอินอยู่ (แสดงในการ์ดโปรไฟล์) */
  accountName?: string;
  /** ปุ่ม "ออกจากระบบ" ใต้การ์ดโปรไฟล์ (เห็นชัดในแถบเมนูทุกหน้า) */
  onSignOut?: () => void;
  /** เปิดช่องเพิ่มรายการ: แสดงเป็นรายการแรกในเมนู pop up บนมือถือ */
  onAdd?: () => void;
  /** ชื่อเมนู/ชื่อแอป/โลโก้ที่ผู้ใช้ตั้งเอง (ใช้ใน Drawer บนคอมเท่านั้น · มือถือยังใช้ชื่อเดิม) */
  menuNames?: MenuNames;
  brand?: BrandSettings;
  onSaveMenuName?: (id: ViewId, text: string, defaultLabel: string) => Promise<string | null>;
  onSaveBrand?: (input: BrandInput | null) => Promise<string | null>;
}

interface NavItem {
  id: ViewId;
  label: string;
  /** path ของไอคอนเส้น 24x24 */
  icon: string;
}

const NAV_MAIN: NavItem[] = [
  { id: 'today', label: 'ภาพรวม', icon: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z' },
  { id: 'ledger', label: 'รายรับ-รายจ่าย', icon: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4' },
  { id: 'bills', label: 'บิลและเป้า', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6' },
  { id: 'portfolio', label: 'พอร์ตการลงทุน', icon: 'M3 8h18v12H3zM8 8V5h8v3' },
];

const NAV_TOOLS: NavItem[] = [
  { id: 'retirement', label: 'วางแผนเกษียณ', icon: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z' },
  { id: 'tax', label: 'คำนวณภาษี', icon: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01' },
  { id: 'averaging', label: 'ถัวเฉลี่ยต้นทุน', icon: 'M3 7l6 6 4-4 8 8M21 11v6h-6' },
  { id: 'account', label: 'โปรไฟล์', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0' },
];

/** แถบล่างมือถือ (mobile-v1): 3 แท็บ + ปุ่ม + + "เพิ่มเติม" · รายการใน "เพิ่มเติม" ตรงกับ Drawer บนคอม (พอร์ต/ถัวเฉลี่ยพักไว้) */
const NAV_TABS: { id: ViewId; short: string; icon: string }[] = [
  { id: 'today', short: 'ภาพรวม', icon: NAV_MAIN[0]!.icon },
  { id: 'ledger', short: 'รายการ', icon: NAV_MAIN[1]!.icon },
  { id: 'bills', short: 'บิลและเป้า', icon: NAV_MAIN[2]!.icon },
];
const NAV_MORE: { id: ViewId; label: string; icon: string; paused?: boolean }[] = [
  { id: 'retirement', label: 'แผนเกษียณ', icon: NAV_TOOLS[0]!.icon },
  { id: 'tax', label: 'ภาษี', icon: NAV_TOOLS[1]!.icon },
  { id: 'portfolio', label: 'พอร์ต', icon: NAV_MAIN[3]!.icon, paused: true },
  { id: 'averaging', label: 'ถัวเฉลี่ย', icon: NAV_TOOLS[2]!.icon, paused: true },
  { id: 'account', label: 'โปรไฟล์และการตั้งค่า', icon: NAV_TOOLS[3]!.icon },
];

function Icon({ path }: { path: string }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/** เมนู Drawer บนคอม (home v2 · เจ้าของอนุมัติ 4 ธ.ค. 2569): 3 กลุ่ม · หมวดลงทุนพักไว้ (HANDOFF §150) · "โปรไฟล์" อยู่ท้าย Drawer */
const DRAWER_GROUPS: DrawerGroup<ViewId>[] = [
  { title: 'เงินประจำวัน', items: [NAV_MAIN[0]!, NAV_MAIN[1]!, NAV_MAIN[2]!] },
  { title: 'ลงทุน', items: [{ ...NAV_MAIN[3]!, paused: true }, { ...NAV_TOOLS[2]!, paused: true }] },
  { title: 'เครื่องมือ', items: [NAV_TOOLS[0]!, NAV_TOOLS[1]!] },
];

export function Shell({ children, showNav = true, current = 'today', onNavigate, status, footer, accountName, onSignOut, onAdd, menuNames, brand, onSaveMenuName, onSaveBrand }: ShellProps) {
  const renderItem = ({ id, label, icon }: NavItem) => {
    const active = id === current;
    return (
      <button
        key={id}
        className={active ? 'nav-item nav-item-active' : 'nav-item'}
        aria-current={active ? 'page' : undefined}
        onClick={() => onNavigate?.(id)}
      >
        <Icon path={icon} />
        {label}
      </button>
    );
  };

  return (
    <div className={showNav ? 'page page-drawer' : 'page'}>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        ข้ามไปเนื้อหาหลัก
      </a>
      {showNav && (
        <a
          className="skip-link skip-link-drawer"
          href="#drawer-nav"
          onClick={(e) => {
            e.preventDefault();
            document.querySelector<HTMLElement>('#drawer-nav [aria-current="page"]')?.focus();
          }}
        >
          ข้ามไปเมนู
        </a>
      )}
      {/* พื้นหลังออโรรา: ก้อนแสง CSS gradient ล้วน (ไม่มีรูป ไม่มี filter blur) ขยับช้ามากบนคอม · นิ่งบนมือถือ/ลดการเคลื่อนไหว */}
      <div className="aurora" aria-hidden="true">
        <span className="aurora-blob aurora-violet" />
        <span className="aurora-blob aurora-indigo" />
        <span className="aurora-blob aurora-gold" />
        <span className="aurora-blob aurora-plum" />
        <span className="aurora-ribbon" />
      </div>

      {/* Drawer อยู่ก่อนเนื้อหาในต้นไม้ (ลำดับ Tab ตรงกับที่เห็น: เมนูอยู่ซ้ายสุด) · position: fixed จึงไม่กระทบเลย์เอาต์ · ซ่อนที่ <1024px */}
      {showNav && (
        <Drawer
          groups={DRAWER_GROUPS}
          current={current}
          onSelect={(id) => onNavigate?.(id)}
          accountName={accountName}
          onProfile={() => onNavigate?.('account')}
          profileActive={current === 'account'}
          onSignOut={onSignOut}
          menuNames={menuNames}
          brand={brand}
          onSaveMenuName={onSaveMenuName}
          onSaveBrand={onSaveBrand}
        />
      )}

      <aside className={showNav ? 'glass-lite sidebar sidebar-has-drawer' : 'glass-lite sidebar'}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            MB
          </span>
          <div>
            <div className="brand-name">Money Buddy</div>
            <div className="muted brand-tagline">เกษียณเป็นเรื่องของคนวางแผน</div>
          </div>
        </div>
        {showNav && (
          <>
            <div className="profile">
              <span className="profile-avatar">
                <Icon path="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" />
              </span>
              <div>
                <div className="profile-name">{accountName ?? 'บัญชีของคุณ'}</div>
                <div className="muted profile-sub">ข้อมูลเก็บในบัญชีของคุณ</div>
              </div>
            </div>
            {onSignOut ? (
              <button className="btn btn-ghost nav-signout" onClick={onSignOut}>
                ออกจากระบบ
              </button>
            ) : null}
            <nav aria-label="เมนูหลัก">
              <div className="nav-label">เมนูหลัก</div>
              {NAV_MAIN.map(renderItem)}
              <div className="nav-label">เครื่องมือ</div>
              {NAV_TOOLS.map(renderItem)}
            </nav>
          </>
        )}
        <div className="sidebar-footer">
          {status}
          {footer}
        </div>
      </aside>

      <main id="main" className="content" tabIndex={-1}>
        {/* ป้ายสถานะตรวจบัญชีมุมขวาบนของเนื้อหา (เฉพาะคอม ≥1024px: แถบข้างเดิมถูกแทนด้วย Drawer จึงย้ายสถานะมาไว้ตรงนี้) */}
        {showNav && status ? <div className="status-row">{status}</div> : null}
        {children}
      </main>

      {showNav && (
        <MobileNav
          tabs={NAV_TABS.map(({ id, short, icon }) => ({ id, label: menuNames?.[id as keyof MenuNames] ?? short, icon }))}
          more={NAV_MORE}
          current={current}
          onSelect={(id) => onNavigate?.(id)}
          onAdd={onAdd}
          onSignOut={onSignOut}
        />
      )}
    </div>
  );
}
