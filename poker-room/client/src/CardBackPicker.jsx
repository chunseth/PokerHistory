import React, { useRef, useState } from 'react';
import { CardBack } from './Card.jsx';
import { prepareCardBack, saveCardBack, useCardBack } from './cardBack.js';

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
        <p className="muted small">Shown on other players' face-down cards. Only you see your choice.</p>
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
          {preview && (
            <button type="button" className="text-btn" onClick={() => setPreview('')}>
              Use the house design
            </button>
          )}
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
