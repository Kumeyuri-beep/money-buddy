import { useContext, useEffect, useRef, useState } from 'react';
import { compareLegacy, deleteLegacyData, deleteReady, LegacyChangedError, legacyBackup, readLegacy, type LegacyComparison, type LegacyData } from '../app/localLegacy';
import { useAccount } from './AuthContext';
import { saveJson } from './backup';
import { restoreFocus } from './focus';
import { LegacyDepsContext } from './RepositoryContext';
import { usePasswordPrompt } from './PasswordPrompt';
import { useRepository } from './RepositoryContext';

/** การ์ดในหน้าโปรไฟล์: แสดงเฉพาะเมื่อเบราว์เซอร์นี้มีข้อมูลเก่าที่ผู้ใช้คนนี้ลบได้ */
export function LegacyDataCard() {
  const { userId } = useAccount();
  const { db } = useContext(LegacyDepsContext);
  const [data, setData] = useState<LegacyData | null>(null);
  const [open, setOpen] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const doneRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    // อ่านฐานในเครื่องไม่ได้ (เช่น โหมดส่วนตัวบางแบบ) = ไม่แสดงการ์ด ไม่มีอะไรถูกลบ
    readLegacy(db, userId)
      .then((d) => !cancelled && setData(d))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [db, userId]);

  useEffect(() => {
    if (deleted) doneRef.current?.focus();
  }, [deleted]);

  if (!data && !deleted) return null;
  return (
    <section className="solid card account-privacy legacy-card" aria-labelledby="legacy-title">
      <h2 id="legacy-title" ref={doneRef} tabIndex={-1}>
        ข้อมูลเก่าในเครื่องนี้
      </h2>
      {data ? (
        <>
          <p>
            เบราว์เซอร์นี้ยังเก็บข้อมูลจากช่วงก่อนใช้บัญชีออนไลน์ แอปไม่ลบให้เอง ถ้าจะลบ ระบบจะเทียบกับบนเว็บและให้ดาวน์โหลดสำรองก่อน
            <br />
            <strong>ไม่กระทบข้อมูลบนเว็บ</strong>
          </p>
          <div className="actions">
            <button className="btn btn-ghost" type="button" onClick={() => setOpen(true)}>
              ลบข้อมูลเก่าในเครื่องนี้
            </button>
          </div>
        </>
      ) : null}
      <div role="status" className="auth-ok">
        {deleted ? 'ลบข้อมูลเก่าในเครื่องนี้แล้ว ข้อมูลบนเว็บอยู่ครบ' : ''}
      </div>
      {open && data ? (
        <LegacyDeleteDialog
          local={data}
          onClose={() => setOpen(false)}
          onDeleted={() => {
            setOpen(false);
            setData(null);
            setDeleted(true);
          }}
        />
      ) : null}
    </section>
  );
}

function LegacyDeleteDialog({ local, onClose, onDeleted }: { local: LegacyData; onClose: () => void; onDeleted: () => void }) {
  const { userId, username } = useAccount();
  const { db, checkPassword } = useContext(LegacyDepsContext);
  const repo = useRepository();
  const requestPassword = usePasswordPrompt();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [report, setReport] = useState<LegacyComparison | 'loading' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [backup, setBackup] = useState<{ filename: string; fingerprint: string } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const removeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => restoreFocus(opener);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setReport('loading');
    Promise.all([repo.loadLedger(), repo.loadBills()])
      .then(([ledger, bills]) => !cancelled && setReport(compareLegacy(local, { ...ledger, bills })))
      .catch(() => !cancelled && setReport('error'));
    return () => {
      cancelled = true;
    };
  }, [repo, local, attempt]);

  const compared = typeof report === 'object';
  const downloaded = backup !== null;
  const ready = deleteReady({ compared, downloaded, acknowledged });
  const lacking = [!compared && 'เทียบกับบนเว็บ', !downloaded && 'ดาวน์โหลดสำรอง', !acknowledged && 'ติ๊กช่องยืนยัน'].filter(Boolean).join(', ');

  const download = async () => {
    setError('');
    try {
      const file = await legacyBackup(db);
      saveJson(file.json, file.filename);
      setBackup(file);
    } catch {
      setError('ดาวน์โหลดสำรองไม่สำเร็จ ยังไม่ได้ลบอะไร ลองอีกครั้ง');
    }
  };

  const remove = async () => {
    if (!ready || busy || !backup) return;
    setError('');
    const password = await requestPassword('ลบข้อมูลเก่าที่เก็บในเบราว์เซอร์นี้ถาวร ข้อมูลบนเว็บไม่ถูกลบ', 'ลบข้อมูลเก่า');
    // หน้าต่างรหัสผ่านซ้อนอยู่บนหน้าต่างนี้: ปิดแล้วพาโฟกัสกลับปุ่มลบเสมอ
    window.setTimeout(() => removeRef.current?.focus(), 0);
    if (password === null) return;
    setBusy(true);
    const result = await checkPassword(username, password, userId);
    if (!result.ok) {
      setBusy(false);
      setError(`ยังไม่ได้ลบอะไร · ${result.message}`);
      return;
    }
    try {
      await deleteLegacyData(db, userId, backup.fingerprint);
      onDeleted();
    } catch (e) {
      setBusy(false);
      if (e instanceof LegacyChangedError) setBackup(null);
      setError(e instanceof LegacyChangedError ? 'ข้อมูลในเครื่องเปลี่ยนหลังดาวน์โหลด จึงยังไม่ได้ลบ ดาวน์โหลดสำรองใหม่อีกครั้ง' : 'ลบไม่สำเร็จ ข้อมูลในเครื่องยังอยู่ครบ ลองอีกครั้ง');
    }
  };

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="entry-dialog"
      aria-labelledby="legacy-dialog-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="entry-form">
        <h2 id="legacy-dialog-title">ลบข้อมูลเก่าในเครื่องนี้</h2>
        <p>ลบเฉพาะข้อมูลที่เก็บในเบราว์เซอร์นี้ ข้อมูลบนเว็บยังอยู่ครบ</p>
        <p role="status" className={compared ? 'sr-only' : 'muted'}>
          {report === 'loading' ? 'กำลังเทียบกับข้อมูลบนเว็บ…' : typeof report === 'object' ? `เทียบเสร็จแล้ว รายการที่ไม่พบบนเว็บ ${report.missing} ข้อมูลไม่ตรง ${report.different}` : ''}
        </p>
        {report === 'loading' ? null : report === 'error' ? (
          <>
            <p role="alert" className="form-error">
              อ่านข้อมูลบนเว็บไม่ได้ จึงยังลบไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่
            </p>
            <button className="btn btn-ghost" type="button" onClick={() => setAttempt((n) => n + 1)}>
              ลองอีกครั้ง
            </button>
          </>
        ) : (
          <>
            {local.accounts.length + local.entries.length + local.bills.length === 0 ? <p>เหลือเพียงสำเนาเก่าที่แอปเก็บไว้ก่อนอัปเดต</p> : null}
            <table className="legacy-table" aria-label="จำนวนข้อมูลในเครื่องเทียบกับบนเว็บ">
              <thead>
                <tr>
                  <th scope="col">ข้อมูล</th>
                  <th scope="col">ในเครื่องนี้</th>
                  <th scope="col">บนเว็บ</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['รายการ', report.entries],
                    ['กระเป๋าและหมวด', report.accounts],
                    ['บิล', report.bills],
                  ] as const
                ).map(([label, n]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{n.local.toLocaleString('th-TH')}</td>
                    <td>{n.web.toLocaleString('th-TH')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="migrate-list">
              <li>รายการในเครื่องที่ไม่พบบนเว็บ: <strong>{report.missing.toLocaleString('th-TH')}</strong></li>
              <li>พบแต่ข้อมูลไม่ตรง: <strong>{report.different.toLocaleString('th-TH')}</strong></li>
            </ul>
            {report.missing > 0 || report.different > 0 || report.accounts.local > report.accounts.web || report.bills.local > report.bills.web ? (
              <p className="slip-warn" role="alert">
                บางอย่างในเครื่องไม่มีบนเว็บหรือไม่ตรง ลบแล้วจะเหลืออยู่แค่ในไฟล์สำรองที่คุณดาวน์โหลด
              </p>
            ) : null}
            <p className="muted small">การเทียบรายตัวดูเฉพาะรายการ (วันที่ จำนวนเงิน หมายเหตุ) กระเป๋า หมวด และบิลเทียบแค่จำนวน</p>
          </>
        )}
        <div className="actions">
          <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void download()}>
            ดาวน์โหลดสำรองข้อมูลในเครื่อง
          </button>
        </div>
        <div role="status" className="auth-ok">
          {backup ? `สั่งดาวน์โหลด ${backup.filename} แล้ว เปิดโฟลเดอร์ดาวน์โหลดดูว่ามีไฟล์จริงก่อนลบ` : ''}
        </div>
        <label className="migrate-check">
          <input type="checkbox" checked={acknowledged} disabled={busy} onChange={(e) => setAcknowledged(e.target.checked)} />
          <span>ฉันเห็นไฟล์สำรองแล้ว และเข้าใจว่าลบแล้วเอาคืนไม่ได้</span>
        </label>
        {!ready ? (
          <p id="legacy-reason" className="muted small">
            ยังลบไม่ได้ เหลือ: {lacking}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>
            ยกเลิก
          </button>
          <button ref={removeRef} type="button" className="btn btn-danger" aria-disabled={!ready || busy} aria-describedby={ready ? undefined : 'legacy-reason'} onClick={() => void remove()}>
            {busy ? 'กำลังลบ…' : 'ลบข้อมูลในเครื่อง'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
