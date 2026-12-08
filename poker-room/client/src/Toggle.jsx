import React from 'react';

// On/off switch with a label and an optional hint line.
export default function Toggle({ label, hint, checked, onChange, children }) {
  return (
    <div className="setting">
      <label className="switch-row">
        <span className="setting-text">
          <span>{label}</span>
          {hint && <span className="faint small">{hint}</span>}
        </span>
        <span className="switch">
          <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
          <span className="switch-track" aria-hidden="true" />
        </span>
      </label>
      {checked && children && <div className="setting-more">{children}</div>}
    </div>
  );
}
