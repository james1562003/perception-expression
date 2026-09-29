const pad = (n: number) => String(n).padStart(2, "0");
export const mmss = (ms: number) => `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}`;
export const hhmmss = (ms: number) =>
  `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}`;
export const clock = () => new Date().toTimeString().slice(0, 8);
