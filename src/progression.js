export const MAX_UPGRADE_LEVEL = 5;
export const VOXEL_GRID = 12;

export function explorePayout({ won, kills }) {
  const safeKills = Math.max(0, Math.floor(kills) || 0);
  return won ? 150 + safeKills * 10 : 25 + safeKills * 5;
}

export function battlePayout(won) {
  return won ? 100 : 20;
}

export function upgradeCost(level) {
  return 60 * (level + 1);
}

export function canUpgrade(level) {
  return level < MAX_UPGRADE_LEVEL;
}

export function upgradeMultipliers(level) {
  const clamped = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.floor(level) || 0));
  return { power: 1 + 0.06 * clamped, speed: 1 + 0.04 * clamped };
}

export function sellValue(level) {
  return 80 + Math.max(0, Math.floor(level) || 0) * 40;
}

// Keeps the best `limit` entries. `better(a, b)` returns true when a should rank above b.
export function insertRanked(list, entry, better, limit = 200) {
  const next = [...list, entry].sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
  return next.slice(0, limit);
}

export const fastestClearBetter = (a, b) => a.seconds < b.seconds;
export const mostWinsBetter = (a, b) => a.wins > b.wins;

export function addWinToTally(tally, name) {
  const key = String(name || "Pilot").trim().slice(0, 16) || "Pilot";
  return { ...tally, [key]: (tally[key] || 0) + 1 };
}

export function tallyToRanking(tally, limit = 200) {
  return Object.entries(tally)
    .map(([name, wins]) => ({ name, wins }))
    .sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name))
    .slice(0, limit);
}

// Maps an RGB pixel grid to a VOXEL_GRID square of hex colours. Transparent cells become null.
export function voxelizePixels(rgba, width, height, grid = VOXEL_GRID) {
  const voxels = [];
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      const sx = Math.min(width - 1, Math.floor(((col + 0.5) / grid) * width));
      const sy = Math.min(height - 1, Math.floor(((row + 0.5) / grid) * height));
      const offset = (sy * width + sx) * 4;
      const alpha = rgba[offset + 3];
      if (alpha < 128) {
        voxels.push(null);
        continue;
      }
      const hex = [rgba[offset], rgba[offset + 1], rgba[offset + 2]]
        .map((channel) => channel.toString(16).padStart(2, "0"))
        .join("");
      voxels.push(`#${hex}`);
    }
  }
  return voxels;
}
