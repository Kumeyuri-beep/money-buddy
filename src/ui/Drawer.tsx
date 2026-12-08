import { useRef, useState, type KeyboardEvent } from 'react';
import type { BrandInput } from '../app/brandEdit';
import { readDrawerCollapsed, storeDrawerCollapsed } from '../app/drawerPref';
import { isDesktopScreen, toggleThemeChoice } from '../app/theme';
import { BRAND_COLORS, DEFAULT_BRAND, resolveBrand, type BrandColor, type BrandSettings, type MenuNames } from '../domain/bills/brandSettings';
import { useThemeChoice } from './useThemeChoice';
import type { UserImage } from '../storage/userImages';
import { ImageFileButton } from './userImages/ImageFileButton';
import { UserImageCanvas } from './userImages/UserImageCanvas';
import { useUserImages } from './userImages/UserImagesContext';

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
  /** ชื่อเมนูที่ผู้ใช้แก้เอง (คีย์ = รหัสหน้า) · ไม่ตั้ง = ชื่อเดิม */
  menuNames?: MenuNames;
  /** ชื่อแอป/โลโก้ที่ผู้ใช้ตั้งเอง · ไม่ตั้ง = Money Buddy / ฿ / ม่วง */
  brand?: BrandSettings;
  /** บันทึกชื่อเมนู (ว่างหรือเท่าชื่อเดิม = กลับชื่อเดิม) · คืนข้อความปัญหา หรือ null เมื่อสำเร็จ · ไม่ส่ง = แก้ไม่ได้ */
  onSaveMenuName?: (id: Id, text: string, defaultLabel: string) => Promise<string | null>;
  /** บันทึกชื่อแอปและโลโก้ (null = กลับค่าเดิม) · คืนข้อความปัญหา หรือ null เมื่อสำเร็จ */
  onSaveBrand?: (input: BrandInput | null) => Promise<string | null>;
}

/** คำอธิบายป้าย "พักไว้" (ภาษาผู้ใช้ ไม่ใช่ศัพท์นักพัฒนา) */
const PAUSED_NOTE = 'ยังใช้ได้ตามปกติ ช่วงนี้ยังไม่มีของใหม่';

const ICON = {
  collapse: 'M11 17l-5-5 5-5M18 17l-5-5 5-5',
  expand: 'M13 17l5-5-5-5M6 17l5-5-5-5',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  sun: 'M12 4V2M12 22v-2M4.9 4.9 3.5 3.5M20.5 20.5l-1.4-1.4M4 12H2M22 12h-2M4.9 19.1l-1.4 1.4M20.5 3.5l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  signOut: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
};

/** ชื่อสีโลโก้ภาษาไทย (ตามลำดับ BRAND_COLORS) */
const COLOR_NAMES: Record<BrandColor, string> = { violet: 'ม่วง', blue: 'น้ำเงิน', teal: 'เขียวหัวเป็ด', orange: 'ส้ม', pink: 'ชมพู' };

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
/**
 * ช่องแก้ชื่อเมนูแทนที่ปุ่มเมนู: Enter บันทึก · Esc ยกเลิก · ว่าง = ชื่อเดิม (ตามสเปก home v2) · มีปุ่มบันทึก/ยกเลิกให้ผู้ใช้เมาส์
 * ระหว่างบันทึกใช้ readOnly/aria-disabled แทน disabled (disabled ทำให้โฟกัสหลุดไปที่ body) · มีปัญหา = โฟกัสกลับที่ช่อง
 */
function MenuNameEditor({ shown, defaultLabel, onSave, onDone }: { shown: string; defaultLabel: string; onSave: (text: string) => Promise<string | null>; onDone: () => void }) {
  const [text, setText] = useState(shown);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const p = await onSave(text);
    setBusy(false);
    if (p) {
      setProblem(p);
      inputRef.current?.focus();
    } else onDone();
  };
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDone();
    }
  };
  return (
    <div className="drawer-edit-box" role="group" aria-label={`แก้ชื่อเมนู ${defaultLabel}`} onKeyDown={onKey}>
      <input
        ref={inputRef}
        className="drawer-edit-input"
        value={text}
        autoFocus
        maxLength={80}
        readOnly={busy}
        aria-label={`ชื่อเมนู ${defaultLabel}`}
        aria-describedby="drawer-edit-hint"
        aria-invalid={problem ? true : undefined}
        aria-errormessage={problem ? 'drawer-edit-problem' : undefined}
        onChange={(e) => {
          setText(e.target.value);
          setProblem('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void save();
          }
        }}
      />
      <span id="drawer-edit-hint" className="drawer-edit-hint">
        Enter บันทึก · Esc ยกเลิก · เว้นว่าง = ชื่อเดิม ({defaultLabel})
      </span>
      {problem ? (
        <span id="drawer-edit-problem" role="alert" className="drawer-edit-problem">
          {problem}
        </span>
      ) : null}
      <div className="drawer-form-actions">
        <button type="button" className="btn btn-primary" aria-disabled={busy || undefined} onClick={() => void save()}>
          บันทึก
        </button>
        <button type="button" className="btn" aria-disabled={busy || undefined} onClick={() => { if (!busy) onDone(); }}>
          ยกเลิก
        </button>
      </div>
    </div>
  );
}

/** แผงแก้ชื่อแอปและโลโก้ (ดินสอที่หัว Drawer) · ชื่อแท็บเบราว์เซอร์คงที่ "Money Buddy" ไม่เปลี่ยนตาม */
function BrandEditor({ brand, onSave, onDone }: { brand: Required<BrandSettings>; onSave: (input: BrandInput | null) => Promise<string | null>; onDone: () => void }) {
  const [appName, setAppName] = useState(brand.appName);
  const [logoText, setLogoText] = useState(brand.logoText);
  const [logoColor, setLogoColor] = useState<BrandColor>(brand.logoColor);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const store = useUserImages();
  /** รูปโลโก้ที่เลือกไว้แต่ยังไม่บันทึก · 'remove' = จะลบรูปตอนกดบันทึก */
  const [pending, setPending] = useState<UserImage | 'remove' | null>(null);
  const shownLogo = pending === 'remove' ? undefined : (pending ?? store?.images.logo);
  const [preparing, setPreparing] = useState(false);
  const pickRef = useRef<HTMLButtonElement>(null);
  const appRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  /** ข้อความปัญหาขึ้นต้นด้วยชื่อช่อง (brandPatch) ใช้ผูกกับช่องที่ผิด */
  const badLogo = problem.startsWith('ตัวอักษรโลโก้');
  const badApp = problem.startsWith('ชื่อแอป');
  /** บันทึกชื่อ/สีก่อนเสมอ (ค่าผิดหรือบันทึกไม่ได้จะไม่แตะรูป) แล้วค่อยรูป */
  const apply = async (input: BrandInput | null): Promise<string | null> => {
    let namesSaved = false;
    try {
      const problem = await onSave(input);
      if (problem) return problem;
      namesSaved = true;
      if (input === null) {
        if (store?.images.logo) await store.remove('logo'); // "ค่าเดิม" ลบรูปด้วย
      } else if (pending === 'remove') await store?.remove('logo');
      else if (pending) await store?.save(pending);
      return null;
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : 'บันทึกไม่สำเร็จ ลองอีกครั้ง';
      return namesSaved ? `บันทึกชื่อและสีแล้ว แต่รูปโลโก้ไม่สำเร็จ: ${why}` : `รูปโลโก้: ${why}`;
    }
  };
  const run = async (input: BrandInput | null) => {
    if (busy || preparing) return;
    setBusy(true);
    const p = await apply(input);
    setBusy(false);
    if (p) {
      setProblem(p);
      if (p.startsWith('ตัวอักษรโลโก้')) logoRef.current?.focus();
      else if (p.startsWith('ชื่อแอป')) appRef.current?.focus();
    } else onDone();
  };
  const field = (bad: boolean) => ({
    'aria-invalid': bad || undefined,
    'aria-describedby': bad ? 'drawer-brand-problem' : undefined,
  });
  return (
    <form
      className="drawer-brand-form"
      aria-label="ชื่อแอปและโลโก้"
      onSubmit={(e) => {
        e.preventDefault();
        void run({ appName, logoText, logoColor });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }
      }}
    >
      <label className="drawer-field">
        <span>ชื่อแอป (ไม่เกิน 20 ตัว)</span>
        <input ref={appRef} className="drawer-edit-input" value={appName} autoFocus maxLength={80} readOnly={busy} {...field(badApp)} onChange={(e) => { setAppName(e.target.value); setProblem(''); }} />
      </label>
      <label className="drawer-field">
        <span>ตัวอักษรโลโก้ (1–2 ตัว)</span>
        <input ref={logoRef} className="drawer-edit-input" value={logoText} maxLength={8} readOnly={busy} {...field(badLogo)} onChange={(e) => { setLogoText(e.target.value); setProblem(''); }} />
      </label>
      <fieldset className="drawer-colors">
        <legend>สีโลโก้</legend>
        {BRAND_COLORS.map((c) => (
          <label key={c} className="drawer-swatch" title={COLOR_NAMES[c]}>
            <input type="radio" name="drawer-logo-color" value={c} checked={logoColor === c} onChange={() => { if (!busy) setLogoColor(c); }} />
            <span className="drawer-swatch-dot" data-color={c} aria-hidden="true" />
            <span className="sr-only">{COLOR_NAMES[c]}</span>
          </label>
        ))}
      </fieldset>
      {store ? (
        <div className="drawer-field" role="group" aria-label="รูปโลโก้">
          <span>รูปโลโก้ (ใช้แทนตัวอักษร)</span>
          <div className="drawer-logo-pick">
            <span className="drawer-logo" data-color={logoColor} aria-hidden="true">
              <UserImageCanvas image={shownLogo} fallback={logoText} />
            </span>
            <ImageFileButton buttonRef={pickRef} onWorking={setPreparing} label={shownLogo ? 'เลือกรูปใหม่' : 'เลือกรูป'} ariaLabel={shownLogo ? 'เลือกรูปใหม่ สำหรับโลโก้' : 'เลือกรูปโลโก้'} busy={busy} onProblem={setProblem} onPicked={(image) => setPending({ slot: 'logo', ...image })} />
            {shownLogo ? (
              <button type="button" className="btn" aria-label="ลบรูปโลโก้" aria-disabled={busy || undefined} onClick={() => {
                if (busy) return;
                setPending(store.images.logo ? 'remove' : null);
                requestAnimationFrame(() => pickRef.current?.focus()); // ปุ่มนี้กำลังจะหาย
              }}>
                ลบรูป
              </button>
            ) : null}
          </div>
          <span className="drawer-edit-hint" role="status">
            {pending === 'remove' ? 'จะลบรูปเมื่อกดบันทึก' : pending ? 'ตัวอย่าง ยังไม่บันทึก กดบันทึกด้านล่าง' : 'PNG, JPG, WebP · ตัดเป็นสี่เหลี่ยมจากกลางรูป'}
          </span>
        </div>
      ) : null}
      <p className="drawer-edit-hint">ชื่อแท็บเบราว์เซอร์ยังเป็น "Money Buddy" เสมอ</p>
      {problem ? (
        <p id="drawer-brand-problem" role="alert" className="drawer-edit-problem">
          {problem}
        </p>
      ) : null}
      <div className="drawer-form-actions">
        <button type="submit" className="btn btn-primary" aria-disabled={busy || preparing || undefined}>
          บันทึก
        </button>
        <button type="button" className="btn" aria-disabled={busy || preparing || undefined} aria-describedby="drawer-brand-default" onClick={() => void run(null)}>
          ค่าเดิม
        </button>
        <button type="button" className="btn" aria-disabled={busy || undefined} onClick={() => { if (!busy) onDone(); }}>
          ยกเลิก
        </button>
      </div>
      <span id="drawer-brand-default" className="drawer-edit-hint">
        ค่าเดิม = {DEFAULT_BRAND.appName} ตัวอักษร {DEFAULT_BRAND.logoText} สีม่วง{store ? ' ลบรูปโลโก้' : ''} และบันทึกทันที
      </span>
    </form>
  );
}

export function Drawer<Id extends string>({ groups, current, onSelect, accountName, onProfile, profileActive, onSignOut, menuNames, brand, onSaveMenuName, onSaveBrand }: Props<Id>) {
  const [collapsed, setCollapsed] = useState(() => readDrawerCollapsed());
  const [editing, setEditing] = useState<Id | null>(null);
  const [editingBrand, setEditingBrand] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const shownBrand = resolveBrand(brand);
  const userImages = useUserImages()?.images;
  const nameOf = (id: Id, fallback: string) => (menuNames as Partial<Record<string, string>> | undefined)?.[id] ?? fallback;
  /** ปิดช่องแก้แล้วคืนโฟกัสให้ปุ่มดินสอเดิม */
  const focusLater = (selector: string) => requestAnimationFrame(() => navRef.current?.querySelector<HTMLElement>(selector)?.focus());
  const theme = useThemeChoice();
  const [themeNote, setThemeNote] = useState('');
  const name = accountName ?? 'บัญชีของคุณ';
  const label = (text: string) => <span className={collapsed ? 'sr-only' : 'drawer-label'}>{text}</span>;

  const toggle = () => {
    // ย่อ/ขยายระหว่างแก้ชื่อ = ปิดช่องแก้ (ไม่ให้ช่องโผล่เองตอนขยายกลับ)
    setEditing(null);
    setEditingBrand(false);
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
    <nav ref={navRef} id="drawer-nav" className={collapsed ? 'drawer drawer-narrow' : 'drawer'} aria-label="เมนูหลัก">
      <div className="drawer-head">
        <div className="drawer-brand">
          <span className="drawer-logo" data-color={shownBrand.logoColor} aria-hidden="true">
            <UserImageCanvas image={userImages?.logo} fallback={shownBrand.logoText} />
          </span>
          <span className={collapsed ? 'sr-only' : 'drawer-label'} title={collapsed ? undefined : shownBrand.appName}>
            {shownBrand.appName}
          </span>
          {onSaveBrand && !collapsed && !editingBrand ? (
            <button type="button" className="drawer-edit" data-edit="brand" aria-label="แก้ชื่อแอปและโลโก้" title="แก้ชื่อแอปและโลโก้" onClick={() => {
                setEditing(null);
                setEditingBrand(true);
              }}>
              <Icon path={ICON.pencil} />
            </button>
          ) : null}
        </div>
        <button type="button" className="drawer-item drawer-toggle" aria-controls="drawer-nav" aria-expanded={!collapsed} aria-label="ย่อหรือขยายเมนู" title={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'} onClick={toggle}>
          <Icon path={collapsed ? ICON.expand : ICON.collapse} />
        </button>
      </div>
      {editingBrand && onSaveBrand && !collapsed ? (
        <BrandEditor
          brand={shownBrand}
          onSave={onSaveBrand}
          onDone={() => {
            setEditingBrand(false);
            focusLater('[data-edit="brand"]');
          }}
        />
      ) : null}

      {groups.map((g, gi) => (
        <div key={g.title} className="drawer-group" role="group" aria-labelledby={`drawer-group-${gi}`}>
          <div id={`drawer-group-${gi}`} className={collapsed ? 'sr-only' : 'drawer-heading'}>
            {g.title}
          </div>
          {collapsed && gi > 0 ? <div className="drawer-sep" aria-hidden="true" /> : null}
          {g.items.map((item) => {
            const active = item.id === current;
            const shown = nameOf(item.id, item.label);
            if (editing === item.id && onSaveMenuName && !collapsed) {
              return (
                <MenuNameEditor
                  key={item.id}
                  shown={shown}
                  defaultLabel={item.label}
                  onSave={(text) => onSaveMenuName(item.id, text, item.label)}
                  onDone={() => {
                    setEditing(null);
                    focusLater(`[data-edit="${item.id}"]`);
                  }}
                />
              );
            }
            return (
              <div key={item.id} className="drawer-row">
              <button
                type="button"
                className={active ? 'drawer-item drawer-item-active' : 'drawer-item'}
                aria-current={active ? 'page' : undefined}
                aria-describedby={item.paused ? 'drawer-paused-note' : undefined}
                title={item.paused ? `${shown} (พักไว้: ${PAUSED_NOTE})` : shown}
                onClick={() => onSelect(item.id)}
              >
                <Icon path={item.icon} />
                {label(shown)}
                {item.paused && !collapsed ? (
                  <span className="drawer-badge" aria-hidden="true">
                    พักไว้
                  </span>
                ) : null}
              </button>
              {onSaveMenuName && !collapsed ? (
                <button type="button" className="drawer-edit" data-edit={item.id} aria-label={`แก้ชื่อเมนู ${shown}`} title="แก้ชื่อเมนู" onClick={() => {
                  setEditingBrand(false);
                  setEditing(item.id);
                }}>
                  <Icon path={ICON.pencil} />
                </button>
              ) : null}
              </div>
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
            <UserImageCanvas image={userImages?.avatar} fallback={name.trim().charAt(0).toUpperCase() || '?'} />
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
