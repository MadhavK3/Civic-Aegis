import React from 'react';

export const CodeInput: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({ label, value, onChange }) => (
  <label className="nk-field">
    <span>{label}</span>
    <input
      className="nk-input"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="\d{6}"
      maxLength={6}
      required
    />
  </label>
);
