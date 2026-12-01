/**
 * Custom Pickleball SVG Icon Set — Bính Dần Pickleball
 * Replaces generic emojis with crisp vector icons tailored to Pickleball.
 */

export const Icons = {
  // Perforated 40-hole Pickleball
  pickleball(size = 18, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="2" />
      <circle cx="9" cy="8.5" r="1.25" fill="currentColor" />
      <circle cx="15" cy="8.5" r="1.25" fill="currentColor" />
      <circle cx="12" cy="12" r="1.35" fill="currentColor" />
      <circle cx="8" cy="14" r="1.25" fill="currentColor" />
      <circle cx="16" cy="14" r="1.25" fill="currentColor" />
      <circle cx="12" cy="16.8" r="1.15" fill="currentColor" />
    </svg>`;
  },

  // Pickleball Paddle + Ball (Matches / Schedule)
  paddle(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="2.5" width="11.5" height="14" rx="4.5" stroke="currentColor" stroke-width="1.9" />
      <line x1="9.75" y1="16.5" x2="9.75" y2="21.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" />
      <circle cx="18.2" cy="17.2" r="3.6" stroke="currentColor" stroke-width="1.7" />
      <circle cx="17.3" cy="16.4" r="0.7" fill="currentColor" />
      <circle cx="19.1" cy="17.8" r="0.7" fill="currentColor" />
    </svg>`;
  },

  // Referee Whistle (Referee Mode / Officiate)
  whistle(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 10.5H13.5C16.8 10.5 19.5 13 19.5 16C19.5 18.8 17.2 21 14.3 21C11.7 21 9.6 19.2 9.2 16.8L3 14.2V10.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
      <circle cx="14.5" cy="16" r="1.6" fill="currentColor" />
      <path d="M10.5 7.5V4.5M14.5 7.5L16.2 5M6.5 7.5L4.8 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>`;
  },

  // Live Court Broadcast (Spectator Live Tab)
  liveCourt(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" stroke="currentColor" stroke-width="1.8" />
      <line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="1.8" stroke-dasharray="2 2" />
      <line x1="8.5" y1="5" x2="8.5" y2="19" stroke="currentColor" stroke-width="1.4" opacity="0.65" />
      <line x1="15.5" y1="5" x2="15.5" y2="19" stroke="currentColor" stroke-width="1.4" opacity="0.65" />
      <circle cx="5.5" cy="15" r="1.5" fill="#FBBF24" />
      <circle cx="18.5" cy="9" r="1.5" fill="#22D3EE" />
    </svg>`;
  },

  // Tournament Bracket Tree (Sơ đồ cây)
  bracket(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 5H8V10H3M3 14H8V19H3M8 7.5H13V16.5H8M13 12H21" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="20" cy="12" r="2" fill="currentColor" />
    </svg>`;
  },

  // Trophy / Standings
  trophy(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 4H17V10C17 12.8 14.8 15 12 15C9.2 15 7 12.8 7 10V4Z" stroke="currentColor" stroke-width="1.9" />
      <path d="M7 6H4.5C4.5 9.2 5.6 10.8 7 11M17 6H19.5C19.5 9.2 18.4 10.8 17 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <path d="M12 15V19M8.5 19H15.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>`;
  },

  // Teams / Athletes
  teams(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" stroke="currentColor" stroke-width="1.9" />
      <path d="M3.5 19C3.5 15.8 6 13.8 9 13.8C12 13.8 14.5 15.8 14.5 19" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
      <circle cx="16.5" cy="9" r="2.5" stroke="currentColor" stroke-width="1.8" />
      <path d="M16 14C18.5 14.2 20.5 16 20.5 18.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>`;
  },

  // Admin Shield Control
  admin(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3L4.5 6.2V11.8C4.5 16.5 7.7 20.2 12 21.5C16.3 20.2 19.5 16.5 19.5 11.8V6.2L12 3Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
      <path d="M9 12.2L11 14.2L15.2 9.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>`;
  },

  // Rulebook / Regulations
  rules(size = 20, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 4.5C5 3.7 5.7 3 6.5 3H18.5V19.5H6.5C5.7 19.5 5 20.2 5 21V4.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
      <path d="M5 19.5C5 18.5 5.8 17.8 6.8 17.8H18.5" stroke="currentColor" stroke-width="1.7" />
      <line x1="8.8" y1="8" x2="15" y2="8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <line x1="8.8" y1="12" x2="14" y2="12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>`;
  },

  // Coin Toss icon
  coin(size = 18, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" stroke="currentColor" stroke-width="2" />
      <circle cx="12" cy="12" r="6.2" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.2 2" />
      <path d="M9.5 10.5L12 8.2L14.5 10.5L13.5 14.5H10.5L9.5 10.5Z" fill="currentColor" />
    </svg>`;
  },

  // Swap / Flip Ends
  swap(size = 16, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 9H19M19 9L15.5 5.5M20 15H5M5 15L8.5 18.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>`;
  },

  // Undo
  undo(size = 17, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8 7L3.5 11.5L8 16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M4 11.5H14.5C17.8 11.5 20.5 14 20.5 17C20.5 18.3 20 19.3 19.2 20" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>`;
  },

  // Stopwatch / Timeout
  timer(size = 17, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="13.5" r="7.5" stroke="currentColor" stroke-width="1.9" />
      <path d="M12 13.5V9.5M9.5 3.5H14.5M12 3.5V6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </svg>`;
  },

  // Sun (Outdoor Mode)
  sun(size = 17, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="2" />
      <path d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7 7M17 17L18.7 18.7M18.7 5.3L17 7M7 17L5.3 18.7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </svg>`;
  },

  // Key / Auth
  key(size = 16, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="8.5" cy="12" r="4.2" stroke="currentColor" stroke-width="2" />
      <path d="M12.7 12H21M18 12V15.2M15 12V14.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    </svg>`;
  },

  // Volume On/Off
  volume(on = true, size = 17) {
    if (!on) {
      return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 9.5H8L13 5V19L8 14.5H4V9.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
        <path d="M16.5 9.5L21 14M21 9.5L16.5 14" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      </svg>`;
    }
    return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 9.5H8L13 5V19L8 14.5H4V9.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
      <path d="M16.5 8.5C18 10.2 18 13.8 16.5 15.5M19.2 6C21.8 9.2 21.8 14.8 19.2 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
    </svg>`;
  },

  // Flag (Forfeit)
  flag(size = 16, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 3.5V21M5 4.5H17.5L15 9.5L17.5 14.5H5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
    </svg>`;
  },

  // Clipboard / Log
  log(size = 16, cls = '') {
    return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="5" y="4" width="14" height="17" rx="2.5" stroke="currentColor" stroke-width="1.9" />
      <path d="M9 9H15M9 13H15M9 17H12.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>`;
  },
};
