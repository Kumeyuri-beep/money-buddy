import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { checkLocalThai, installLocalThai, SPEECH_ERROR_TEXT, startListening, type Listener, type LocalState } from '../app/speech';

/**
 * ปุ่มไมค์ "พูดจด" ในหน้าต่างเพิ่มรายการ (R34)
 * - แบบในเครื่องก่อน (ไม่ส่งเสียงออกไป) · ไม่มีภาษาไทยในเครื่อง = ใช้บริการของเบราว์เซอร์ได้ แต่ต้องบอกก่อนเริ่มพูดทุกครั้ง
 * - แสดงข้อความที่ได้ยินสด แก้ได้ · กด "ใช้ข้อความนี้" ส่งกลับให้ฟอร์มตรวจ (ไม่บันทึกเอง)
 * - ไม่เก็บเสียง ไม่เก็บข้อความ ไม่ log · ปิดหน้าต่างเมื่อไรหยุดฟังทันที
 * คีย์ลัด Alt+M
 */
interface Props {
  /** ส่งข้อความให้ฟอร์ม · คืนข้อความผิดพลาด (แสดงในแผง) หรือ null เมื่อสำเร็จ */
  onApply: (text: string) => string | null;
}

type Phase = 'closed' | 'checking' | 'choose' | 'listening' | 'review';
type Mode = 'local' | 'server';

export const SERVER_WARNING = 'เสียงจะถูกส่งไปเซิร์ฟเวอร์ของผู้ผลิตเบราว์เซอร์ (เช่น Google, Microsoft หรือ Apple) เพื่อแปลงเป็นข้อความ · แอปนี้ไม่เก็บเสียงและไม่เก็บข้อความที่พูด';

export function VoiceInput({ onApply }: Props) {
  const titleId = useId();
  const [phase, setPhase] = useState<Phase>('closed');
  const [mode, setMode] = useState<Mode>('local');
  const [local, setLocal] = useState<LocalState>('unknown');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [installing, setInstalling] = useState(false);
  const listener = useRef<Listener | null>(null);
  const edited = useRef(false);
  const token = useRef(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const panelId = `${titleId}-panel`;

  const stopAll = useCallback(() => {
    listener.current?.abort();
    listener.current = null;
  }, []);

  const listen = useCallback(
    (m: Mode) => {
      stopAll();
      edited.current = false;
      setMode(m);
      setText('');
      setMessage('');
      const l = startListening(m === 'local', {
        onText: (t) => {
          if (!edited.current) setText(t);
        },
        onError: (kind) => {
          setMessage(SPEECH_ERROR_TEXT[kind]);
          setPhase('review');
        },
        onEnd: () => {
          listener.current = null;
          setPhase('review');
        },
      });
      if (!l) {
        setMessage(SPEECH_ERROR_TEXT.other);
        setPhase('review');
        return;
      }
      listener.current = l;
      setPhase('listening');
    },
    [stopAll],
  );

  const open = useCallback(async () => {
    const mine = (token.current += 1);
    setMessage('');
    setPhase('checking');
    const s = await checkLocalThai();
    if (token.current !== mine) return; // ปิดหรือเปิดใหม่ระหว่างตรวจ
    setLocal(s);
    if (s === 'available') listen('local');
    else setPhase('choose');
  }, [listen]);

  const close = useCallback(() => {
    token.current += 1;
    stopAll();
    setPhase('closed');
    setText('');
    setMessage('');
    triggerRef.current?.focus();
  }, [stopAll]);

  // ปิดหน้าต่างหรือถอดคอมโพเนนต์ = หยุดฟังทันที
  useEffect(() => {
    return () => {
      token.current += 1;
      stopAll();
    };
  }, [stopAll]);

  // Alt+M: เปิด/หยุดฟัง
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== 'KeyM') return;
      e.preventDefault();
      if (phaseRef.current === 'closed') void open();
      else if (phaseRef.current === 'listening') listener.current?.stop();
      else if (phaseRef.current === 'review' && textRef.current?.value.trim()) return; // กำลังตรวจ/แก้ข้อความ ไม่ปิดทิ้ง
      else close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  // ฟังจบแล้ว ย้ายโฟกัสไปช่องข้อความให้แก้ต่อได้ทันที
  useEffect(() => {
    if (phase === 'review') textRef.current?.focus();
  }, [phase]);

  const install = async () => {
    setInstalling(true);
    setMessage('');
    const ok = await installLocalThai();
    setInstalling(false);
    if (ok) {
      setLocal('available');
      listen('local');
    } else {
      setMessage('ติดตั้งภาษาไทยในเครื่องไม่สำเร็จ ใช้แบบส่งเสียงไปบริการของเบราว์เซอร์ หรือพิมพ์เอง');
    }
  };

  const apply = () => {
    const err = onApply(text);
    if (err) {
      setMessage(err);
      return;
    }
    close();
  };

  const status =
    phase === 'checking' ? 'กำลังตรวจเครื่อง…' : phase === 'listening' ? 'กำลังฟัง… พูดได้เลย' : phase === 'review' ? (message ? '' : 'หยุดฟังแล้ว ตรวจข้อความแล้วกดใช้ข้อความนี้') : '';

  return (
    <div className="voice">
      <button
        type="button"
        ref={triggerRef}
        className="btn btn-small voice-btn"
        aria-expanded={phase !== 'closed'}
        aria-controls={phase !== 'closed' ? panelId : undefined}
        aria-keyshortcuts="Alt+M"
        title="พูดแล้วเติมฟอร์มให้ตรวจ (Alt+M)"
        onClick={() => (phase === 'closed' ? void open() : close())}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="voice-icon">
          <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0M12 17v4" />
        </svg>
        พูดจด
      </button>
      {phase !== 'closed' && (
        <div
          id={panelId}
          className="voice-panel"
          role="group"
          aria-labelledby={titleId}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              // Esc ปิดเฉพาะแผงไมค์ ไม่ปิดทั้งหน้าต่าง (ข้อมูลที่กรอกไว้ไม่หาย)
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <p id={titleId} className="voice-title">
            พูดจดรายการ <span className="muted">เช่น "กาแฟ หกสิบห้า"</span>
          </p>
          <p className="voice-status" role="status">
            {status}
          </p>

          {phase === 'checking' && <p className="muted">กำลังตรวจว่าเครื่องแปลงเสียงภาษาไทยได้ไหม…</p>}

          {phase === 'choose' && (
            <div className="voice-choose">
              {local === 'downloadable' && (
                <div className="voice-row">
                  <p>ภาษาไทยสำหรับแปลงเสียงในเครื่องยังไม่ได้ติดตั้ง (ดาวน์โหลดครั้งเดียว ไม่ส่งเสียงออกนอกเครื่อง)</p>
                  <button type="button" className="btn btn-small" disabled={installing} onClick={() => void install()}>
                    {installing ? 'กำลังติดตั้ง…' : 'ติดตั้งภาษาไทยในเครื่อง'}
                  </button>
                </div>
              )}
              {local === 'downloading' && <p>กำลังดาวน์โหลดภาษาไทยในเครื่อง รอสักครู่แล้วกดปุ่มไมค์อีกครั้ง</p>}
              <div className="voice-warn" role="note">
                <p>
                  <strong>ก่อนเริ่มพูด:</strong> {SERVER_WARNING}
                </p>
                <button type="button" className="btn btn-small" onClick={() => listen('server')}>
                  เริ่มพูด (ส่งเสียงไปบริการของเบราว์เซอร์)
                </button>
              </div>
            </div>
          )}

          {(phase === 'listening' || phase === 'review') && (
            <div className="voice-live">
              <p className="muted voice-mode">{mode === 'local' ? 'แปลงเสียงในเครื่องนี้ ไม่ส่งเสียงออกไปที่ใด' : SERVER_WARNING}</p>
              <div className="field">
                <label htmlFor={`${titleId}-text`}>ข้อความที่ได้ยิน (แก้ได้)</label>
                <input
                  id={`${titleId}-text`}
                  ref={textRef}
                  type="text"
                  autoComplete="off"
                  value={text}
                  onChange={(e) => {
                    edited.current = true;
                    setText(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault(); // กัน Enter ไปส่งฟอร์มบันทึกรายการ
                      if (text.trim() !== '') apply();
                    }
                  }}
                />
              </div>
            </div>
          )}

          {message && (
            <p role="alert" className="form-error voice-error">
              {message}
            </p>
          )}

          <div className="voice-actions">
            {phase === 'listening' && (
              <button type="button" className="btn btn-small" onClick={() => listener.current?.stop()}>
                หยุดฟัง
              </button>
            )}
            {phase === 'review' && (
              <>
                <button type="button" className="btn btn-small btn-primary" disabled={text.trim() === ''} onClick={apply}>
                  ใช้ข้อความนี้
                </button>
                <button type="button" className="btn btn-small" onClick={() => (mode === 'local' ? listen('local') : setPhase('choose'))}>
                  พูดอีกครั้ง
                </button>
              </>
            )}
            <button type="button" className="btn btn-small btn-ghost" onClick={close}>
              ปิด
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
