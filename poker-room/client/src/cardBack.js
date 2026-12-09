import { useEffect, useState } from 'react';

// The picture you see on face-down cards (other players' hands). It lives in
// this browser only, so each player picks their own.
const KEY = 'felt.cardBack';
const EVENT = 'felt:cardback';

export const loadCardBack = () => {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
};

export function saveCardBack(dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(KEY, dataUrl);
    else localStorage.removeItem(KEY);
  } catch {
    throw new Error('That picture is too large to save. Try a smaller one.');
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useCardBack() {
  const [back, setBack] = useState(loadCardBack);
  useEffect(() => {
    const on = () => setBack(loadCardBack());
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on);
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener('storage', on);
    };
  }, []);
  return back;
}

// Crop the upload to the card's 5:7 shape and shrink it so it fits in
// localStorage and draws quickly at every table size.
export function prepareCardBack(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Choose an image file (PNG, JPG, WebP or GIF).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const W = 250;
      const H = 350;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      const scale = Math.max(W / img.width, H / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file could not be read as an image.'));
    };
    img.src = url;
  });
}
