// The backend runs beside the dashboard unless VITE_API_URL says otherwise.
const backend = import.meta.env.VITE_API_URL || `${window.location.protocol}//${window.location.hostname}:8000`;

export const API_BASE = backend.replace(/\/$/, '');
export const WS_URL = `${API_BASE.replace(/^http/, 'ws')}/ws`;
