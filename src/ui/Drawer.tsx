import { useState } from 'react';
import { readDrawerCollapsed, storeDrawerCollapsed } from '../app/drawerPref';
import { isDesktopScreen, toggleThemeChoice } from '../app/theme';
import { useThemeChoice } from './useThemeChoice';

export interface DrawerItem<Id extends string> {
  id: Id;
  label: string;
  /** path ของไอคอนเส้น 24x24 */
  icon: string;
  /** หมวดที่พักไว้ (ป้าย "พักไว้" · ยังเปิดได้ตามเดิม) */
  paused?: boolean;
}

export interface DrawerGroup<Id extends string> {
  title: string;
  items: readonly DrawerItem<Id>[];
}

interface Props<Id extends string> {
  groups: readonly DrawerGroup<Id>[];
  current: Id;
  onSelect: (id: Id) => void;
  accountName?: string;
  /** เปิดหน้า "โปรไฟล์และการตั้งค่า" */
  onProfile?: () => void;
  profileActive?: boolean;
  onSignOut?: () => void;
}

/** คำอธิบายป้าย "พักไว้" (ภาษาผู้ใช้ ไม่ใช่ศัพท์นักพัฒนา) */
const PAUSED_NOTE = 'ยังใช้ได้ตามปกติ ช่วงนี้ยังไม่มีของใหม่';

const ICON = {
  collapse: 'M11 17l-5-5 5-5M18 17l-5-5 5-5',
  expand: 'M13 17l5-5-5-5M6 17l5-5-5-5',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  sun: 'M12 4V2M12 22v-2M4.9 4.9 3.5 3.5M20.5 20.5l-1.4-1.4M4 12H2M22 12h-2M4.9 19.1l-1.4 1.4M20.5 3.5l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  signOut: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
};

function Icon({ path }: { path: string }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

/**
 * เมนู Drawer ซ้าย (home v2 · เจ้าของอนุมัติ 4 ธ.ค. 2569 · docs/design/home-v2/README.md): จอ ≥1024px เท่านั้น (CSS ซ่อนที่แคบกว่า มือถือใช้เมนูเดิม)
 * - กว้าง 248px · ย่อเหลือ 72px (ไอคอนอย่างเดียว ชื่อยังอยู่สำหรับโปรแกรมอ่านจอ + title ตอนชี้) · จำสถานะในเครื่อง
 * - กลุ่มเมนู · ป้าย "พักไว้" ที่หมวดลงทุน (ยังเปิดได้) · หน้าปัจจุบัน aria-current="page"
 * - ล่างสุด: ธีม (สลับมืด/สว่าง ตรงกับหน้าโปรไฟล์) · โปรไฟล์และการตั้งค่า · ออกจากระบบ
 * - วาดก่อนเนื้อหาในต้นไม้ ลำดับ Tab ตรงกับที่เห็น (เมนูอยู่ซ้ายสุด)
 */
export function Drawer<Id extends string>({ groups, current, onSelect, accountName, onProfile, profileActive, onSignOut }: Props<Id>) {
  const [collapsed, setCollapsed] = useState(() => readDrawerCollapsed());
  const theme = useThemeChoice();
  const [themeNote, setThemeNote] = useState('');
  const name = accountName ?? 'บัญชีของคุณ';
  const label = (text: string) => <span className={collapsed ? 'sr-only' : 'drawer-label'}>{text}</span>;

  const toggle = () => {
    setCollapsed((c) => {
      storeDrawerCollapsed(!c);
      return !c;
    });
  };

  const flipTheme = async () => {
    setThemeNote('');
    setThemeNote(await theme.pick(toggleThemeChoice(theme.resolved, isDesktopScreen())));
  };

  return (
    <nav id="drawer-nav" className={collapsed ? 'drawer drawer-narrow' : 'drawer'} aria-label="เมนูหลัก">
      <div className="drawer-head">
        <div className="drawer-brand">
          <span className="drawer-logo" aria-hidden="true">
            ฿
          </span>
          {label('Money Buddy')}
        </div>
        <button type="button" className="drawer-item drawer-toggle" aria-controls="drawer-nav" aria-expanded={!collapsed} aria-label="ย่อหรือขยายเมนู" title={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'} onClick={toggle}>
          <Icon path={collapsed ? ICON.expand : ICON.collapse} />
        </button>
      </div>

      {groups.map((g, gi) => (
        <div key={g.title} className="drawer-group" role="group" aria-labelledby={`drawer-group-${gi}`}>
          <div id={`drawer-group-${gi}`} className={collapsed ? 'sr-only' : 'drawer-heading'}>
            {g.title}
          </div>
          {collapsed && gi > 0 ? <div className="drawer-sep" aria-hidden="true" /> : null}
          {g.items.map((item) => {
            const active = item.id === current;
            return (
              <button
                key={item.id}
                type="button"
                className={active ? 'drawer-item drawer-item-active' : 'drawer-item'}
                aria-current={active ? 'page' : undefined}
                aria-describedby={item.paused ? 'drawer-paused-note' : undefined}
                title={collapsed ? (item.paused ? `${item.label} (พักไว้: ${PAUSED_NOTE})` : item.label) : item.paused ? `พักไว้: ${PAUSED_NOTE}` : undefined}
                onClick={() => onSelect(item.id)}
              >
                <Icon path={item.icon} />
                {label(item.label)}
                {item.paused && !collapsed ? (
                  <span className="drawer-badge" aria-hidden="true">
                    พักไว้
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
      <span id="drawer-paused-note" className="sr-only">
        พักไว้: {PAUSED_NOTE}
      </span>

      <div className="drawer-foot">
        <button type="button" className="drawer-item" title={collapsed ? `ธีม: ${theme.resolved === 'dark' ? 'มืด' : 'สว่าง'}` : undefined} aria-describedby="drawer-theme-hint" onClick={() => void flipTheme()}>
          <Icon path={theme.resolved === 'dark' ? ICON.moon : ICON.sun} />
          {label(`ธีม: ${theme.resolved === 'dark' ? 'มืด' : 'สว่าง'}`)}
        </button>
        <span id="drawer-theme-hint" className="sr-only">
          กดเพื่อสลับเป็นสี{theme.resolved === 'dark' ? 'สว่าง' : 'มืด'}
        </span>
        {/* กล่องสถานะอยู่ตลอด (โปรแกรมอ่านจอจึงอ่านข้อความที่เพิ่งขึ้น) · ตอนย่อซ่อนเป็น sr-only ไม่ให้ข้อความถูกบีบ */}
        <div role="status" className={collapsed || !themeNote ? 'sr-only' : 'drawer-note'}>
          {themeNote}
        </div>
        <button type="button" className={profileActive ? 'drawer-item drawer-item-active drawer-profile' : 'drawer-item drawer-profile'} aria-current={profileActive ? 'page' : undefined} title={collapsed ? 'โปรไฟล์และการตั้งค่า' : undefined} onClick={onProfile}>
          <span className="drawer-avatar" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase() || '?'}
          </span>
          <span className={collapsed ? 'sr-only' : 'drawer-profile-text'}>
            <span className="drawer-profile-name">{name}</span>
            <span className="drawer-profile-sub">โปรไฟล์และการตั้งค่า</span>
          </span>
        </button>
        {onSignOut ? (
          <button type="button" className="drawer-item" title={collapsed ? 'ออกจากระบบ' : undefined} onClick={onSignOut}>
            <Icon path={ICON.signOut} />
            {label('ออกจากระบบ')}
          </button>
        ) : null}
      </div>
    </nav>
  );
}
