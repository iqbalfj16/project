import { useEffect, useState } from 'react';

const AVATAR_STORAGE_PREFIX = 'financehub_profile_avatar_v1_';
const AVATAR_CHANGE_EVENT = 'financehub:avatar-changed';
const MAX_AVATAR_SOURCE_BYTES = 10 * 1024 * 1024; // 10 MB input file cap before resize
const TARGET_AVATAR_SIZE = 192;

function getAvatarStorageKey(uid: string): string {
  return `${AVATAR_STORAGE_PREFIX}${uid}`;
}

export function loadLocalProfileAvatar(uid: string): string {
  if (!uid || typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(getAvatarStorageKey(uid)) ?? '';
  } catch {
    return '';
  }
}

export function saveLocalProfileAvatar(uid: string, dataUrl: string): void {
  if (!uid || typeof localStorage === 'undefined') return;
  const trimmed = dataUrl.trim();
  try {
    if (trimmed) {
      localStorage.setItem(getAvatarStorageKey(uid), trimmed);
    } else {
      localStorage.removeItem(getAvatarStorageKey(uid));
    }
  } catch {
    throw new Error('Penyimpanan lokal penuh. Gunakan gambar dengan ukuran lebih kecil.');
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_CHANGE_EVENT, { detail: { uid } }));
  }
}

export function clearLocalProfileAvatar(uid: string): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(getAvatarStorageKey(uid));
  } catch {
    // Ignore storage unavailability
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_CHANGE_EVENT, { detail: { uid } }));
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Berkas bukan gambar yang valid atau rusak.'));
    img.src = src;
  });
}

/**
 * Center-crops and compresses an uploaded image File or data URL into a crisp 192x192 square JPEG/WebP avatar.
 * Stored locally per user UID so Firestore documents never contain base64 image blobs.
 */
export async function compressAvatarSourceToDataUrl(source: File | string): Promise<string> {
  let rawSrc: string;
  if (typeof source === 'string') {
    rawSrc = source.trim();
    if (!rawSrc.startsWith('data:image/')) {
      throw new Error('Format gambar tidak didukung.');
    }
  } else {
    if (!source.type.startsWith('image/')) {
      throw new Error('Pilih berkas gambar (PNG, JPG, atau WebP).');
    }
    if (source.size > MAX_AVATAR_SOURCE_BYTES) {
      throw new Error('Ukuran berkas gambar maksimal 10 MB.');
    }
    rawSrc = await readBlobAsDataUrl(source);
  }

  const img = await loadImageElement(rawSrc);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('Dimensi gambar tidak valid.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_AVATAR_SIZE;
  canvas.height = TARGET_AVATAR_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Perangkat tidak mendukung pengolahan gambar lokal.');
  }

  const side = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - side) / 2);
  const sy = Math.floor((srcHeight - side) / 2);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_AVATAR_SIZE, TARGET_AVATAR_SIZE);

  const webp = canvas.toDataURL('image/webp', 0.84);
  if (webp.startsWith('data:image/webp') && webp.length <= 120_000) {
    return webp;
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}

/**
 * React hook returning the active display photo (custom uploaded file avatar takes priority over remote URL).
 */
export function useResolvedProfilePhoto(uid: string | undefined, remotePhotoUrl?: string): string {
  const safeUid = uid ?? '';
  const [prevUid, setPrevUid] = useState(safeUid);
  const [localAvatar, setLocalAvatar] = useState<string>(() =>
    safeUid ? loadLocalProfileAvatar(safeUid) : ''
  );

  if (safeUid !== prevUid) {
    setPrevUid(safeUid);
    setLocalAvatar(safeUid ? loadLocalProfileAvatar(safeUid) : '');
  }

  useEffect(() => {
    if (!safeUid || typeof window === 'undefined') return;

    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ uid?: string }>).detail;
      if (!detail?.uid || detail.uid === safeUid) {
        setLocalAvatar(loadLocalProfileAvatar(safeUid));
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === getAvatarStorageKey(safeUid)) {
        setLocalAvatar(loadLocalProfileAvatar(safeUid));
      }
    };

    window.addEventListener(AVATAR_CHANGE_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(AVATAR_CHANGE_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, [safeUid]);

  return localAvatar || (remotePhotoUrl ?? '');
}
