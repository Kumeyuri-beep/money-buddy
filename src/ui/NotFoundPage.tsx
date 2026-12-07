import { useEffect } from 'react';

/** URL ที่ไม่มีอยู่ (เจ้าของสั่ง 7 ธ.ค. 2569) · ลิงก์ธรรมดาโหลดหน้าหลักใหม่ ไม่ต้องล็อกอินเพื่อเห็นหน้านี้ */
export function NotFoundPage() {
  useEffect(() => {
    document.title = 'ไม่พบหน้านี้ - Money Buddy';
  }, []);
  return (
    <main className="auth-page">
      <section className="solid card auth-card">
        <h1>ไม่พบหน้านี้</h1>
        <p className="muted">ที่อยู่ที่เปิดไม่มีในเว็บนี้ อาจพิมพ์ผิดหรือเป็นลิงก์เก่า ข้อมูลของคุณไม่ได้รับผลกระทบ</p>
        <div className="actions">
          <a className="btn btn-primary" href="/">
            กลับหน้าหลัก
          </a>
        </div>
      </section>
    </main>
  );
}
