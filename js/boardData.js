/**
 * Board geometry, coordinate mapping (10x10 boustrophedon 1..100),
 * Snakes & Ladders presets, and 8 high-contrast Monopoly-inspired 3D token profiles.
 */
(function (global) {
  const BOARD_SIZE = 20; // 20x20 world units
  const TILE_SIZE = BOARD_SIZE / 10; // 2.0 units per tile
  const BOARD_SURFACE_Y = 0.35; // top surface height of tiles

  const BOARD_PRESETS = {
    classic: {
      name: 'Classic Royal',
      ladders: [
        { from: 4, to: 25 },
        { from: 13, to: 46 },
        { from: 33, to: 49 },
        { from: 42, to: 63 },
        { from: 50, to: 69 },
        { from: 62, to: 81 },
        { from: 74, to: 92 },
        { from: 85, to: 96 }
      ],
      snakes: [
        { from: 27, to: 5, color: '#e11d48', stripe: '#fda4af', name: 'Crimson Viper' },
        { from: 40, to: 3, color: '#059669', stripe: '#a7f3d0', name: 'Emerald Boa' },
        { from: 43, to: 18, color: '#d97706', stripe: '#fde68a', name: 'Golden Cobra' },
        { from: 54, to: 31, color: '#7c3aed', stripe: '#ddd6fe', name: 'Royal Python' },
        { from: 66, to: 45, color: '#0284c7', stripe: '#bae6fd', name: 'Sapphire Adder' },
        { from: 76, to: 58, color: '#db2777', stripe: '#fbcfe8', name: 'Ruby Mamba' },
        { from: 89, to: 53, color: '#0d9488', stripe: '#99f6e4', name: 'Jade Serpent' },
        { from: 99, to: 41, color: '#b91c1c', stripe: '#fca5a5', name: 'Emperor Dragon-Snake' }
      ]
    },
    turbo: {
      name: 'High Stakes',
      ladders: [
        { from: 2, to: 23 },
        { from: 8, to: 34 },
        { from: 20, to: 41 },
        { from: 28, to: 55 },
        { from: 39, to: 60 },
        { from: 51, to: 72 },
        { from: 64, to: 83 },
        { from: 71, to: 91 },
        { from: 80, to: 95 }
      ],
      snakes: [
        { from: 17, to: 6, color: '#059669', stripe: '#a7f3d0', name: 'Emerald Boa' },
        { from: 32, to: 11, color: '#d97706', stripe: '#fde68a', name: 'Golden Cobra' },
        { from: 47, to: 26, color: '#7c3aed', stripe: '#ddd6fe', name: 'Royal Python' },
        { from: 56, to: 36, color: '#0284c7', stripe: '#bae6fd', name: 'Sapphire Adder' },
        { from: 62, to: 19, color: '#e11d48', stripe: '#fda4af', name: 'Crimson Viper' },
        { from: 74, to: 52, color: '#0d9488', stripe: '#99f6e4', name: 'Jade Serpent' },
        { from: 87, to: 48, color: '#db2777', stripe: '#fbcfe8', name: 'Ruby Mamba' },
        { from: 93, to: 68, color: '#ea580c', stripe: '#fed7aa', name: 'Amber Viper' },
        { from: 97, to: 77, color: '#9333ea', stripe: '#e9d5ff', name: 'Amethyst Cobra' },
        { from: 99, to: 29, color: '#b91c1c', stripe: '#fca5a5', name: 'Emperor Serpent' }
      ]
    }
  };

  // High-contrast crisp SVG silhouettes matching the 8 3D figurines
  const TOKEN_TYPES = [
    {
      id: 'tophat',
      label: 'Top Hat',
      icon: '🎩',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M8 21h16v3H8z"/><path d="M10 8h12l-1 11H11z"/><rect x="10.5" y="16" width="11" height="2.6" fill="#fde047"/><rect x="5" y="22" width="22" height="3.2" rx="1.6"/></svg>'
    },
    {
      id: 'crown',
      label: 'Royal Crown',
      icon: '👑',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M4 23l2-13 6 5 4-8 4 8 6-5 2 13z"/><rect x="5" y="24" width="22" height="3" rx="1.5" fill="#fde047"/><circle cx="16" cy="6" r="2" fill="#fde047"/><circle cx="6" cy="9" r="1.8" fill="#fde047"/><circle cx="26" cy="9" r="1.8" fill="#fde047"/></svg>'
    },
    {
      id: 'rocket',
      label: 'Rocket',
      icon: '🚀',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M16 3c4 4 5 10 5 15l-5 3-5-3c0-5 1-11 5-15z"/><path d="M11 16l-5 5 4 2 2-3zM21 16l5 5-4 2-2-3z" fill="#fde047"/><circle cx="16" cy="12" r="2.3" fill="#0f172a"/><path d="M13 22l3 6 3-6z" fill="#fb923c"/></svg>'
    },
    {
      id: 'car',
      label: 'Race Car',
      icon: '🏎️',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M5 18l3-6h11l4 4 4 1v4H5z"/><circle cx="10" cy="22" r="3.2" fill="#111827" stroke="#fff" stroke-width="1.4"/><circle cx="23" cy="22" r="3.2" fill="#111827" stroke="#fff" stroke-width="1.4"/><path d="M10 13h7l3 3H9z" fill="#fde047"/></svg>'
    },
    {
      id: 'knight',
      label: 'Knight',
      icon: '♞',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M9 26h14v-3H9zm2-4c0-5 2-8 4-10l-3-1 1-4 4-3 2 2c4 1 6 5 5 9l-5 1c-1 2 0 4 2 6z"/><circle cx="16.5" cy="9.5" r="1.3" fill="#0f172a"/></svg>'
    },
    {
      id: 'gem',
      label: 'Crystal Gem',
      icon: '💎',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><polygon points="16,3 26,13 16,28 6,13"/><polygon points="16,3 21,13 16,28 11,13" fill="rgba(255,255,255,0.35)"/><line x1="6" y1="13" x2="26" y2="13" stroke="#fde047" stroke-width="1.6"/></svg>'
    },
    {
      id: 'robot',
      label: 'Mecha Bot',
      icon: '🤖',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><rect x="15" y="3" width="2" height="4" fill="#fde047"/><circle cx="16" cy="3" r="1.8" fill="#fde047"/><rect x="7" y="7" width="18" height="12" rx="3"/><rect x="9.5" y="10.5" width="13" height="4.5" rx="1.5" fill="#22d3ee"/><rect x="9" y="20" width="14" height="7" rx="2"/></svg>'
    },
    {
      id: 'trophy',
      label: 'Trophy Cup',
      icon: '🏆',
      svg: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M9 6h14v7c0 4.5-3 7.5-7 7.5S9 17.5 9 13z"/><path d="M9 8H5c0 4 2 6 4 6M23 8h4c0 4-2 6-4 6" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="14" y="20" width="4" height="4" fill="#fde047"/><rect x="10" y="24" width="12" height="3.2" rx="1.2" fill="#fde047"/></svg>'
    }
  ];

  // Distinct, vivid high-contrast player colors (no two close shades)
  const PLAYER_COLORS = [
    '#2563eb', // P1: Vivid Cobalt Blue
    '#dc2626', // P2: Bright Crimson Red
    '#16a34a', // P3: Vivid Emerald
    '#eab308', // P4: Bright Gold Yellow
    '#9333ea', // P5: Royal Purple
    '#06b6d4', // P6: Electric Cyan
    '#ea580c', // P7: Blaze Orange
    '#db2777'  // P8: Hot Magenta
  ];

  /** Convert tile number (1..100) to grid { row, col } */
  function tileToGrid(tileNum) {
    const idx = Math.max(0, Math.min(99, tileNum - 1));
    const row = Math.floor(idx / 10);
    const offsetInRow = idx % 10;
    const col = row % 2 === 0 ? offsetInRow : 9 - offsetInRow;
    return { row, col };
  }

  /** Convert tile number (1..100) to 3D world center { x, y, z } */
  function tileToWorld(tileNum) {
    if (tileNum <= 0) {
      return {
        x: -BOARD_SIZE / 2 - 1.35,
        y: BOARD_SURFACE_Y,
        z: BOARD_SIZE / 2 - TILE_SIZE * 0.5
      };
    }
    const { row, col } = tileToGrid(tileNum);
    const x = -BOARD_SIZE / 2 + (col + 0.5) * TILE_SIZE;
    const z = BOARD_SIZE / 2 - (row + 0.5) * TILE_SIZE;
    return { x, y: BOARD_SURFACE_Y, z };
  }

  global.BoardData = {
    BOARD_SIZE,
    TILE_SIZE,
    BOARD_SURFACE_Y,
    BOARD_PRESETS,
    TOKEN_TYPES,
    PLAYER_COLORS,
    tileToGrid,
    tileToWorld
  };
})(window);
