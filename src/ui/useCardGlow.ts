import type { PointerEvent } from 'react';

/** เอียงสูงสุด (องศา) ตามสเปก home v2 */
export const MAX_TILT_DEG = 4;

/**
 * มุมเอียงจากตำแหน่งเมาส์ในการ์ด (0..1 ทั้งสองแกน · กลางการ์ด = ไม่เอียง) · ไม่เกิน ±MAX_TILT_DEG · ค่าหน้าตาเท่านั้น ไม่ใช่เงิน
 * เมาส์ด้านบน → ขอบบนยกขึ้นหาผู้ใช้ (rotateX บวก) · เมาส์ด้านขวา → ขอบขวายก (rotateY บวก)
 */
export function tiltFor(fx: number, fy: number, max = MAX_TILT_DEG): { rx: number; ry: number } {
  const clamp = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5));
  const round = (v: number) => Math.round(v * 100) / 100 + 0; // + 0 กัน -0
  return { rx: round((0.5 - clamp(fy)) * 2 * max), ry: round((clamp(fx) - 0.5) * 2 * max) };
}

const finePointer = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const reducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * เอฟเฟกต์การ์ด home v2 (เฉพาะคอมที่มีเมาส์): แสงตามเมาส์ + ขอบเรือง (CSS ใช้ --mx/--my) และเอียง 3 มิติ (--rx/--ry) เฉพาะการ์ดสรุป
 * จอสัมผัส/ไม่มีเมาส์ = ไม่ทำอะไร · ลดการเคลื่อนไหว = ไม่เอียง (แสงยังตามเมาส์ได้ เพราะไม่ใช่การเคลื่อนไหวของการ์ด)
 * เขียน CSS variable ตรงบน element ไม่ re-render React ต่อการขยับเมาส์
 */
export function cardGlowHandlers(tilt: boolean) {
  return {
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== 'mouse' || !finePointer()) return;
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const fx = (e.clientX - r.left) / r.width;
      const fy = (e.clientY - r.top) / r.height;
      el.style.setProperty('--mx', `${Math.round(fx * r.width)}px`);
      el.style.setProperty('--my', `${Math.round(fy * r.height)}px`);
      el.dataset.glow = '';
      if (tilt && !reducedMotion()) {
        const { rx, ry } = tiltFor(fx, fy);
        el.style.setProperty('--rx', `${rx}deg`);
        el.style.setProperty('--ry', `${ry}deg`);
      }
    },
    onPointerLeave(e: PointerEvent<HTMLElement>) {
      const el = e.currentTarget;
      delete el.dataset.glow;
      el.style.removeProperty('--rx');
      el.style.removeProperty('--ry');
    },
  };
}
