import { useRef, useState } from 'react';
import { resolveBrand, type BrandSettings } from '../../domain/bills/brandSettings';
import { fromBase64 } from '../../app/userImage';
import type { UserImage } from '../../storage/userImages';
import { saveBlob } from '../backup';
import { ImageFileButton } from './ImageFileButton';
import { UserImageCanvas } from './UserImageCanvas';
import { useUserImages } from './UserImagesContext';

const download = (image: UserImage, name: string) =>
  saveBlob(new Blob([fromBase64(image.data)], { type: image.mime }), `money-buddy-${name}.${image.mime === 'image/webp' ? 'webp' : 'jpg'}`);

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'ทำไม่สำเร็จ ลองอีกครั้ง');

/** การ์ดรูปในหน้าโปรไฟล์ (บนคอมเท่านั้น) · โลโก้เปลี่ยนจากหัวเมนูซ้าย ที่นี่ดาวน์โหลดและลบได้ */
export function UserImagesCard({ username, brand }: { username: string; brand?: BrandSettings }) {
  const store = useUserImages();
  const [pending, setPending] = useState<UserImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const pickRef = useRef<HTMLButtonElement>(null);
  const [logoNote, setLogoNote] = useState('');
  const [logoProblem, setLogoProblem] = useState('');
  const logoStatusRef = useRef<HTMLDivElement>(null);
  if (!store) return null;
  const { avatar, logo } = store.images;
  const shown = pending ?? avatar;
  const shownBrand = resolveBrand(brand);
  /** "ยังไม่มี" พูดได้เมื่อโหลดสำเร็จเท่านั้น */
  const none = (text: string) => (store.status === 'ok' ? text : store.status === 'loading' ? '(กำลังโหลด…)' : '');
  /** ปุ่มที่กดหายไปหลังทำเสร็จ: คืนโฟกัสให้ปุ่มเลือกรูป */
  const backToPick = () => requestAnimationFrame(() => pickRef.current?.focus());
  const run = async (task: () => Promise<void>, done: string) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    setNote('');
    try {
      await task();
      setPending(null);
      setNote(done);
      backToPick();
    } catch (e) {
      setProblem(errorText(e));
    }
    setBusy(false);
  };

  const removeLogo = async () => {
    if (busy) return;
    setBusy(true);
    setLogoProblem('');
    setLogoNote('');
    try {
      await store.remove('logo');
      setLogoNote('ลบรูปโลโก้แล้ว');
      requestAnimationFrame(() => logoStatusRef.current?.focus()); // ปุ่มที่กดหายไป
    } catch (e) {
      setLogoProblem(errorText(e));
    }
    setBusy(false);
  };

  return (
    <section className="solid card user-image-card" aria-labelledby="user-images-title">
      <h2 id="user-images-title">รูปโปรไฟล์และโลโก้</h2>
      <p className="muted small">รับรูป PNG, JPG หรือ WebP ไม่เกิน 10 MB · แอปตัดเป็นสี่เหลี่ยมจากกลางรูปและย่อในเครื่องก่อนบันทึก ข้อมูลที่ติดมากับรูป เช่น พิกัดที่ถ่าย ถูกตัดทิ้ง</p>
      {store.status === 'error' ? (
        <p className="slip-warn" role="status">
          โหลดรูปที่บันทึกไว้ไม่ได้ จึงแสดงตัวอักษรแทน ลองโหลดหน้าใหม่
        </p>
      ) : null}
      <div className="user-image-row">
        <span className="user-image-preview user-image-round">
          <UserImageCanvas image={shown} fallback={<span aria-hidden="true">{username.trim().charAt(0).toUpperCase() || '?'}</span>} />
        </span>
        <div>
          <p>
            <strong>รูปโปรไฟล์</strong> <span className="muted small">{pending ? '(ตัวอย่าง ยังไม่บันทึก)' : avatar ? '' : none('(ยังไม่มี ใช้ตัวอักษร)')}</span>
          </p>
          <div className="actions">
            {pending ? (
              <button type="button" className="btn btn-primary" aria-disabled={busy || undefined} onClick={() => void run(() => store.save(pending), 'บันทึกรูปโปรไฟล์แล้ว')}>
                บันทึกรูป
              </button>
            ) : null}
            <ImageFileButton buttonRef={pickRef} label={avatar || pending ? 'เลือกรูปใหม่' : 'เลือกรูป'} ariaLabel={avatar || pending ? 'เลือกรูปใหม่ สำหรับรูปโปรไฟล์' : 'เลือกรูปโปรไฟล์'} busy={busy} onProblem={setProblem} onPicked={(image) => { setNote('เลือกรูปแล้ว ยังไม่บันทึก กด "บันทึกรูป"'); setPending({ slot: 'avatar', ...image }); }} />
            {pending ? (
              <button type="button" className="btn btn-ghost" aria-disabled={busy || undefined} onClick={() => { if (busy) return; setPending(null); setProblem(''); setNote(''); backToPick(); }}>
                ยกเลิก
              </button>
            ) : avatar ? (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => download(avatar, 'profile')}>
                  ดาวน์โหลดรูป
                </button>
                <button type="button" className="btn btn-ghost" aria-disabled={busy || undefined} onClick={() => void run(() => store.remove('avatar'), 'ลบรูปโปรไฟล์แล้ว')}>
                  ลบรูป
                </button>
              </>
            ) : null}
          </div>
          {problem ? (
            <p role="alert" className="auth-error">
              {problem}
            </p>
          ) : null}
          <div role="status" className="auth-ok">
            {note}
          </div>
        </div>
      </div>
      <div className="user-image-row">
        <span className="user-image-preview user-image-brand" data-color={shownBrand.logoColor}>
          <UserImageCanvas image={logo} fallback={<span aria-hidden="true">{shownBrand.logoText}</span>} />
        </span>
        <div>
          <p>
            <strong>โลโก้แอป</strong> <span className="muted small">{logo ? '' : none('(ยังไม่มีรูป ใช้ตัวอักษร)')}</span>
          </p>
          <p className="muted small">เปลี่ยนโลโก้ได้จากปุ่มดินสอที่หัวเมนูซ้าย · ไอคอนแอปบนเครื่องและแท็บเบราว์เซอร์ไม่เปลี่ยน</p>
          {logo ? (
            <div className="actions">
              <button type="button" className="btn btn-ghost" onClick={() => download(logo, 'logo')}>
                ดาวน์โหลดโลโก้
              </button>
              <button type="button" className="btn btn-ghost" aria-disabled={busy || undefined} onClick={() => void removeLogo()}>
                ลบโลโก้
              </button>
            </div>
          ) : null}
          {logoProblem ? (
            <p role="alert" className="auth-error">
              {logoProblem}
            </p>
          ) : null}
          <div role="status" className="auth-ok" tabIndex={-1} ref={logoStatusRef}>
            {logo ? '' : logoNote}
          </div>
        </div>
      </div>
    </section>
  );
}
