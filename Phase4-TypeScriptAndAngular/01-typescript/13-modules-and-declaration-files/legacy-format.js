// legacy-format.js: plain JavaScript with no types, like an old internal library.
// Its types live next to it in legacy-format.d.ts.

export const UNITS = ["B", "KB", "MB", "GB"];

export function formatBytes(bytes, decimals = 1) {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 ? 0 : decimals)} ${UNITS[unit]}`;
}

export default function slugify(text) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
