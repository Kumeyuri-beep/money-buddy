/**
 * ชั้นห่อ Web Speech API (พูดจด) · ไม่มีสูตรเงิน
 *
 * - ใช้แบบ "ในเครื่อง" ก่อน (processLocally = true) ตรวจด้วย SpeechRecognition.available({ langs: ['th-TH'], processLocally: true })
 * - ไม่มีภาษาไทยในเครื่อง: ใช้แบบส่งเสียงไปบริการของเบราว์เซอร์ได้ แต่ UI ต้องบอกผู้ใช้ก่อนเริ่มพูดทุกครั้ง
 * - ไม่เก็บเสียง ไม่เขียนข้อความที่ได้ยินลง log หรือข้อความ error (R34.7)
 * - เขียนชนิดข้อมูลเองเพราะ lib.dom ของ TypeScript ยังไม่มี API นี้
 */

const LANG = 'th-TH';

export type LocalState = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unknown';

interface RecognitionResultAlt {
  transcript: string;
}
interface RecognitionResult {
  isFinal: boolean;
  0: RecognitionResultAlt;
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionCtor {
  new (): RecognitionLike;
  available?: (opts: { langs: string[]; processLocally: boolean }) => Promise<string>;
  install?: (opts: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
}

function ctor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** เบราว์เซอร์รองรับการรู้จำเสียงไหม (Firefox ไม่รองรับ = ซ่อนปุ่มไมค์) */
export function speechSupported(): boolean {
  return ctor() !== null;
}

/** ภาษาไทยในเครื่องใช้ได้ไหม · API ไม่มี (เบราว์เซอร์รุ่นเก่า) = 'unknown' ซึ่งถือเหมือนไม่มีในเครื่อง */
export async function checkLocalThai(): Promise<LocalState> {
  const C = ctor();
  if (!C || typeof C.available !== 'function') return 'unknown';
  try {
    const s = await C.available({ langs: [LANG], processLocally: true });
    return s === 'available' || s === 'downloadable' || s === 'downloading' || s === 'unavailable' ? s : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** ติดตั้งภาษาไทยในเครื่อง (ต้องเรียกจากการกดของผู้ใช้) */
export async function installLocalThai(): Promise<boolean> {
  const C = ctor();
  if (!C || typeof C.install !== 'function') return false;
  try {
    return await C.install({ langs: [LANG], processLocally: true });
  } catch {
    return false;
  }
}

export type SpeechErrorKind = 'denied' | 'no-speech' | 'no-mic' | 'network' | 'no-language' | 'other';

/** ข้อความผิดพลาดภาษาไทย (ไม่ใส่ข้อความที่ได้ยิน) */
export const SPEECH_ERROR_TEXT: Record<SpeechErrorKind, string> = {
  denied: 'ไม่ได้รับอนุญาตให้ใช้ไมค์ เปิดสิทธิ์ไมค์ของเว็บนี้ในเบราว์เซอร์ หรือพิมพ์เอง',
  'no-speech': 'ไม่ได้ยินเสียง ลองพูดใหม่',
  'no-mic': 'ไม่พบไมค์ในเครื่อง',
  network: 'เชื่อมต่อบริการแปลงเสียงของเบราว์เซอร์ไม่ได้ ลองใหม่หรือพิมพ์เอง',
  'no-language': 'เบราว์เซอร์นี้ไม่มีภาษาไทยสำหรับแปลงเสียงในเครื่อง ใช้แบบส่งเสียงไปบริการของเบราว์เซอร์ หรือพิมพ์เอง',
  other: 'แปลงเสียงไม่สำเร็จ ลองใหม่หรือพิมพ์เอง',
};

export function speechErrorKind(code: string): SpeechErrorKind {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'denied';
    case 'no-speech':
      return 'no-speech';
    case 'audio-capture':
      return 'no-mic';
    case 'network':
      return 'network';
    case 'language-not-supported':
      return 'no-language';
    default:
      return 'other';
  }
}

export interface ListenHandlers {
  /** ข้อความที่ได้ยินล่าสุดทั้งประโยค (interim ระหว่างพูด · final เมื่อจบ) */
  onText: (text: string, final: boolean) => void;
  onError: (kind: SpeechErrorKind) => void;
  onEnd: () => void;
}

export interface Listener {
  stop: () => void;
  abort: () => void;
}

/** เริ่มฟัง · local = ใช้แบบในเครื่อง (processLocally) · คืน null ถ้าเริ่มไม่ได้ */
export function startListening(local: boolean, h: ListenHandlers): Listener | null {
  const C = ctor();
  if (!C) return null;
  let rec: RecognitionLike;
  try {
    rec = new C();
  } catch {
    h.onError('other');
    return null;
  }
  rec.lang = LANG;
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  if (local) rec.processLocally = true;
  rec.onresult = (e) => {
    let text = '';
    let final = false;
    for (let i = 0; i < e.results.length; i += 1) {
      const r = e.results[i];
      if (r) {
        text += r[0].transcript;
        final = r.isFinal;
      }
    }
    h.onText(text.trim(), final);
  };
  rec.onerror = (e) => h.onError(speechErrorKind(e.error));
  rec.onend = () => h.onEnd();
  try {
    rec.start();
  } catch {
    h.onError('other');
    return null;
  }
  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        /* ปิดไปแล้ว */
      }
    },
    abort: () => {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* ปิดไปแล้ว */
      }
    },
  };
}
