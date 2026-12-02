import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Board } from '../data/models';
import { SPACING_PX, clampColumns } from '../lib/gridLayout';
import { colors } from '../lib/theme';

type Props = {
  layout: Pick<Board, 'columns' | 'rows' | 'spacing'>;
  /** Size of the little screen, in points. */
  width: number;
  height: number;
};

/**
 * A small drawing of a phone screen with the board's grid on it, so a carer
 * can see the shape of a layout before trying it. A scrolling board shows
 * square tiles running off the bottom.
 */
export const GridPreview = memo(function GridPreview({ layout, width, height }: Props) {
  const cols = clampColumns(layout.columns);
  // Scale the gap down with the drawing (a phone grid is roughly 360pt wide).
  const gap = Math.max(1, Math.round((SPACING_PX[layout.spacing] * width) / 360));
  const inner = width - 4; // border
  const innerH = height - 4;
  const tileW = (inner - gap * (cols + 1)) / cols;
  const rows = layout.rows ?? Math.ceil((innerH - gap) / (tileW + gap));
  const tileH = layout.rows ? (innerH - gap * (rows + 1)) / rows : tileW;
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push(
        <View
          key={`${r}-${c}`}
          style={[
            styles.cell,
            {
              left: gap + c * (tileW + gap),
              top: gap + r * (tileH + gap),
              width: Math.max(1, tileW),
              height: Math.max(1, tileH),
            },
          ]}
        />,
      );
    }
  }
  return (
    <View
      style={[styles.screen, { width, height }]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {cells}
    </View>
  );
});

const styles = StyleSheet.create({
  screen: {
    borderWidth: 2,
    borderColor: colors.text,
    borderRadius: 8,
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  cell: {
    position: 'absolute',
    borderRadius: 3,
    backgroundColor: '#B2C7EC',
  },
});
