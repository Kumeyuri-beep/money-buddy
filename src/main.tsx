import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isKnownPath } from './app/route';
import { App } from './ui/App';
import { AuthGate } from './ui/AuthGate';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { NotFoundPage } from './ui/NotFoundPage';
// ฟอนต์ IBM Plex Sans Thai โหลดจากโดเมนเอง (แพ็กเกจ @fontsource) ไม่เรียก Google Fonts
// ใช้ไฟล์รวมต่อน้ำหนัก (400.css ฯลฯ) ที่มี unicode-range: เบราว์เซอร์ดาวน์โหลดเฉพาะชุดอักษรที่หน้าใช้จริง
// ห้ามใช้ thai-400.css/latin-400.css แยกชุด: ไม่มี unicode-range จึงทับกัน อักษรไทยจะตกไปฟอนต์ระบบ
import '@fontsource/ibm-plex-sans-thai/400.css';
import '@fontsource/ibm-plex-sans-thai/500.css';
import '@fontsource/ibm-plex-sans-thai/600.css';
import '@fontsource/ibm-plex-sans-thai/700.css';
import './ui/styles.css';
import { startLiquidGlass } from './ui/liquidGlass';

startLiquidGlass();

const root = document.getElementById('root');
if (!root) throw new Error('ไม่พบ #root');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary root>
      {/* URL ที่ไม่มีอยู่: ไม่ต้องล็อกอินหรืออ่านข้อมูลอะไรเลย */}
      {isKnownPath(window.location.pathname) ? (
        <AuthGate>
          <App />
        </AuthGate>
      ) : (
        <NotFoundPage />
      )}
    </ErrorBoundary>
  </StrictMode>,
);
