const svg = (body, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  text: svg('<path d="M3.5 5V3.5h9V5M8 3.5v9M6.5 12.5h3"/>'),
  image: svg('<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1"/><path d="m3 11.5 3-3 2 2 2.5-2.5 3 3"/>'),
  svg: svg('<path d="M3 13c0-5 3-10 5-10s5 5 5 10"/><circle cx="3" cy="13" r="1"/><circle cx="13" cy="13" r="1"/><circle cx="8" cy="3" r="1"/>'),
  box: svg('<rect x="3" y="3" width="10" height="10" rx="1"/>'),
  eye: svg('<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.8"/>'),
  eyeOff: svg('<path d="M2.5 2.5l11 11M6.6 4C7 3.7 7.5 3.5 8 3.5c4 0 6.5 4.5 6.5 4.5s-.7 1.300-2 2.5M10 11.900c-.6.4-1.300.6-2 .6C4 12.5 1.5 8 1.5 8s.9-1.600 2.5-2.900"/>'),
  lock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>'),
  unlock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.800-1"/>'),
  undo: svg('<path d="M6 3.5 3 6.5l3 3"/><path d="M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7"/>'),
  redo: svg('<path d="m10 3.5 3 3-3 3"/><path d="M13 6.5H6.5a3.5 3.5 0 0 0 0 7H9"/>'),
  alignLeft: svg('<path d="M2.5 4h11M2.5 8h7M2.5 12h9"/>'),
  alignCenter: svg('<path d="M2.5 4h11M4.5 8h7M3.5 12h9"/>'),
  alignRight: svg('<path d="M2.5 4h11M6.5 8h7M4.5 12h9"/>'),
  alignJustify: svg('<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>'),
  rotation: svg('<path d="M3 13V4M3 13h9"/><path d="M3 7.5a5.5 5.5 0 0 1 5.5 5.5"/>'),
  opacity: svg('<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11M8 5l4.5-1M8 8h5.5M8 11l4.5 1" stroke-width="1"/>'),
  letterSpacing: svg('<path d="M2.5 3v10M13.5 3v10M5.5 11l2.5-6 2.5 6M6.300 9h3.400"/>'),
  lineHeight: svg('<path d="M2.5 2.5h11M2.5 13.5h11M5.5 11l2.5-6 2.5 6M6.300 9h3.400"/>'),
  export: svg('<path d="M8 10V2.5M5 5.5l3-3 3 3M3 9.5v3a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3"/>'),
};
