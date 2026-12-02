/** Shared look. High contrast, large type, and big targets for motor and vision needs. */
export const colors = {
  bg: '#F4F6FA',
  surface: '#FFFFFF',
  text: '#101828',
  muted: '#475467',
  border: '#D0D5DD',
  primary: '#1F5FCC',
  primaryText: '#FFFFFF',
  danger: '#B42318',
  focus: '#F79009',
  bar: '#101828',
  barText: '#FFFFFF',
};

/** Minimum touch target (WCAG 2.2 AAA is 44pt; AAC users often need more). */
export const minTarget = 56;

/**
 * Tile colours, loosely following the Fitzgerald key that many AAC users
 * already know, so carers can colour-code word types.
 */
export const tilePalette: { name: string; value: string | null }[] = [
  { name: 'White', value: null },
  { name: 'Yellow (people)', value: '#FFF1A8' },
  { name: 'Green (actions)', value: '#CFEFCB' },
  { name: 'Blue (describing)', value: '#CFE3FF' },
  { name: 'Orange (things)', value: '#FFDDB8' },
  { name: 'Pink (social)', value: '#FBD3E6' },
  { name: 'Purple (folders)', value: '#E3D7F7' },
  { name: 'Red (stop/urgent)', value: '#FFC9C2' },
];

export const paletteColor = (name: string) =>
  tilePalette.find((p) => p.name.startsWith(name))?.value ?? null;
