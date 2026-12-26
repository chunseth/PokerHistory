import React, { useRef, useState } from 'react';
import { CardBack } from './Card.jsx';
import { CARD_SKINS, prepareCardBack, saveCardBack, skinValue, useCardBack } from './cardBack.js';

// Pick the picture shown on everyone else's face-down cards.
export default function CardBackPicker({ onClose }) {
  const current = useCardBack();
  const [preview, setPreview] = useState(current);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  async function choose(file) {
    setError('');
    try {
      setPreview(await prepareCardBack(file));
    } catch (e) {
      setError(e.message);
    }
  }

  function save() {
    try {
      saveCardBack(preview);
      onClose();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="panel narrow back-picker" role="dialog" aria-label="Card back" onClick={(e) => e.stopPropagation()}>
        <h3>Card back</h3>
        <p className="muted small">Everyone at the table sees the design you pick on your face-down cards. Every design is free. A picture you upload is only shown to you, on players who haven't picked a design.</p>
        <div
          className="back-stage"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choose(e.dataTransfer.files[0]);
          }}
        >
          <CardBack size="xl" image={preview} className="tilt-l" />
          <CardBack size="xl" image={preview} className="tilt-r" />
        </div>
        <div className="skin-grid" role="radiogroup" aria-label="Card designs">
          <button
            type="button"
            role="radio"
            aria-checked={!preview}
            className={`skin-choice ${!preview ? 'on' : ''}`}
            onClick={() => setPreview('')}
          >
            <CardBack size="sm" image="" />
            <span>House</span>
          </button>
          {CARD_SKINS.map((skin) => {
            const value = skinValue(skin.id);
            const on = preview === value;
            return (
              <button
                key={skin.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`skin-choice ${on ? 'on' : ''}`}
                onClick={() => setPreview(value)}
              >
                <CardBack size="sm" image={value} />
                <span>{skin.name}</span>
              </button>
            );
          })}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            choose(e.target.files[0]);
            e.target.value = '';
          }}
        />
        <div className="picker-row">
          <button type="button" className="ghost" onClick={() => fileRef.current?.click()}>
            Upload image
          </button>
          <span className="muted small">or use your own picture</span>
        </div>
        {error && <div className="error small">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={save} disabled={preview === current}>
            Save card back
          </button>
        </div>
      </div>
    </div>
  );
}
