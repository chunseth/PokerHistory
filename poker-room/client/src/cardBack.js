import { useEffect, useState } from 'react';

// The picture you see on face-down cards (other players' hands). It lives in
// this browser only, so each player picks their own.
const KEY = 'felt.cardBack';

// The Card Room's designs, free to use here. A saved skin is stored as
// "skin:<id>"; an uploaded picture is stored as a data URL.
export const CARD_SKINS = [
  { id: 'red', name: 'Red' },
  { id: 'blue', name: 'Blue' },
  { id: 'green', name: 'Felt' },
  { id: 'plaid', name: 'Plaid' },
  { id: 'camo', name: 'Camo' },
  { id: 'denim', name: 'Denim' },
  { id: 'wreath', name: 'Midwinter Wreath' },
  { id: 'stained', name: 'Stained Glass' },
  { id: 'botanical', name: 'Botanical Engraving' },
  { id: 'circuit', name: 'Circuit Board' },
  { id: 'mosaic', name: 'Moorish Mosaic' },
  { id: 'checker', name: 'Checkerboard' },
  { id: 'marble', name: 'Black Marble' },
  { id: 'orange', name: 'Chunkford' },
  { id: 'night', name: 'Midnight' },
  { id: 'knit', name: 'Fair Isle' },
  { id: 'koi', name: 'Koi Pond' },
  { id: 'gold', name: 'Gold' },
  { id: 'sakura', name: 'Cherry Blossom' },
  { id: 'meadow', name: 'Wildflower Meadow' },
  { id: 'iris', name: 'Art Nouveau Iris' },
  { id: 'garden', name: 'Night Garden' },
  { id: 'holo', name: 'Holo' },
];
const SKIN_IDS = new Set(CARD_SKINS.map((s) => s.id));
export const skinValue = (id) => `skin:${id}`;
export const skinId = (value) => (value && value.startsWith('skin:') ? value.slice(5) : '');

// Turn a saved value into an image URL for CSS (empty means the house design).
export function backImage(value) {
  if (!value) return '';
  const id = skinId(value);
  if (id) return SKIN_IDS.has(id) ? `${import.meta.env.BASE_URL}backs/back-${id}.svg` : '';
  return value;
}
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
