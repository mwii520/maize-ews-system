/*
 * Sparkline.js - a dependency-free trend chart.
 * ================================================================
 * Draws a value series as straight segments with a dot on the newest
 * point. Everything is laid out in pixel space once the container
 * width is known (onLayout), so segments keep their true angle
 * whatever the screen width - no charting library to version-match
 * against Expo SDK 58.
 */

import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { COLORS, RADIUS } from '../theme';

/*
 * values  oldest first, newest last
 * color   stroke colour
 * height  box height in dp
 * fill    show the baseline rule
 */
export function Sparkline({
  values = [],
  color = COLORS.primary,
  height = 90,
  fill = true,
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });

  const clean = useMemo(
    () => values.filter((v) => typeof v === 'number' && !isNaN(v)),
    [values],
  );

  const segments = useMemo(() => {
    const { w, h } = size;
    if (w < 2 || clean.length < 2) return [];
    const pad = 6;
    const min = Math.min(...clean);
    const max = Math.max(...clean);
    const span = (max - min) || 1;
    const pts = clean.map((v, i) => ({
      x: pad + (i / (clean.length - 1)) * (w - pad * 2),
      y: pad + (1 - (v - min) / span) * (h - pad * 2),
    }));
    const out = [];
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1];
      const b = pts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      out.push({
        key: i,
        left: (a.x + b.x) / 2 - len / 2,
        top: (a.y + b.y) / 2 - 1.5,
        width: len,
        angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      });
    }
    return { segs: out, last: pts[pts.length - 1], first: pts[0] };
  }, [clean, size]);

  const onLayout = (e) => {
    const { width, height: h } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 0.5 || Math.abs(h - size.h) > 0.5)
      setSize({ w: width, h });
  };

  const segs = segments.segs || [];

  return (
    <View style={[s.box, { height }]} onLayout={onLayout}>
      {fill ? <View style={s.baseline} /> : null}
      {segs.map((g) => (
        <View
          key={g.key}
          style={[s.seg, {
            left: g.left,
            top: g.top,
            width: g.width,
            transform: [{ rotate: `${g.angle}deg` }],
          }]}
        />
      ))}
      {segments.last ? (
        <View
          style={[s.dot, {
            left: segments.last.x - 5,
            top: segments.last.y - 5,
            borderColor: color,
          }]}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { width: '100%', position: 'relative' },
  baseline: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    height: 1, backgroundColor: COLORS.border,
  },
  seg: {
    position: 'absolute',
    height: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primary,
  },
  dot: {
    position: 'absolute',
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 3,
  },
});
