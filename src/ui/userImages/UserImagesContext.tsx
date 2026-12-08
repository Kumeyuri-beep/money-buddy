import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ImageSlot, UserImage, UserImageStore } from '../../storage/userImages';

export type UserImages = Partial<Record<ImageSlot, UserImage>>;

export interface UserImagesValue {
  images: UserImages;
  status: 'loading' | 'ok' | 'error';
  /** โยน error (ข้อความภาษาไทย) เมื่อบันทึกไม่ได้ · สำเร็จแล้วหน้าจออัปเดตทันที */
  save(image: UserImage): Promise<void>;
  remove(slot: ImageSlot): Promise<void>;
}

/** null = ไม่มีที่เก็บรูป (โหมดข้อมูลในเครื่อง) หน้าจอซ่อนส่วนอัปโหลดและใช้ตัวอักษรตามเดิม */
const UserImagesContext = createContext<UserImagesValue | null>(null);

export const useUserImages = (): UserImagesValue | null => useContext(UserImagesContext);

/** รูปอยู่ในหน่วยความจำเท่านั้น ไม่ลง localStorage/IndexedDB · เปลี่ยน store (เปลี่ยนบัญชี) = เริ่มใหม่ */
export function UserImagesProvider({ store, children }: { store: UserImageStore; children: ReactNode }) {
  const [state, setState] = useState<{ store: UserImageStore; images: UserImages; status: UserImagesValue['status'] }>({ store, images: {}, status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ store, images: {}, status: 'loading' });
    store
      .load()
      .then((list) => !cancelled && setState({ store, images: Object.fromEntries(list.map((i) => [i.slot, i])), status: 'ok' }))
      .catch(() => !cancelled && setState({ store, images: {}, status: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [store]);

  const value = useMemo<UserImagesValue>(() => {
    const fresh = state.store === store;
    const change = (slot: ImageSlot, image: UserImage | undefined) =>
      setState((s) => (s.store === store ? { ...s, images: { ...s.images, [slot]: image } } : s));
    return {
      images: fresh ? state.images : {},
      status: fresh ? state.status : 'loading',
      async save(image) {
        await store.save(image);
        change(image.slot, image);
      },
      async remove(slot) {
        await store.remove(slot);
        change(slot, undefined);
      },
    };
  }, [state, store]);

  return <UserImagesContext.Provider value={value}>{children}</UserImagesContext.Provider>;
}
