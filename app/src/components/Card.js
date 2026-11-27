/*
 * Card.js - the small building blocks every screen is made of.
 */

import React from 'react';
import {
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';

import { COLORS, FONT, RADIUS, RISK, SHADOW, STATUS } from '../theme';

/* A white, rounded, gently raised surface. */
export function Card({ children = undefined, style = undefined, accent = undefined }) {
  return (
    <View style={[s.card, accent ? { borderLeftWidth: 4, borderLeftColor: accent } : null, style]}>
      {children}
    </View>
  );
}

/* Section heading with an optional action on the right. */
export function SectionTitle({ title = undefined, action = undefined, onAction = undefined }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.section}>{title}</Text>
      {action ? (
        <TouchableOpacity onPress={onAction} hitSlop={{ top: 8, bottom: 8 }}>
          <Text style={s.sectionAction}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/**
 * Rounded status chip.
 * kind: a risk level (NORMAL/WARNING/HIGH), an alert status
 * (ACTIVE/CONFIRMED/FALSE_ALARM) or { color, soft, label }.
 */
export function Pill({ kind = undefined, label = undefined, style = undefined }) {
  const tone = (kind && (RISK[kind] || STATUS[kind])) ||
    kind || { color: COLORS.primary, soft: COLORS.primaryLight };
  return (
    <View style={[s.pill, { backgroundColor: tone.soft }, style]}>
      <View style={[s.pillDot, { backgroundColor: tone.color }]} />
      <Text style={[s.pillText, { color: tone.color }]}>
        {label || tone.label || kind}
      </Text>
    </View>
  );
}

/* A metric in the dashboard grid: icon, big number, label. */
export function StatTile({ icon = undefined, label = undefined, value = undefined, unit = undefined, tone = undefined, footer = undefined }) {
  const color = tone || COLORS.primary;
  return (
    <View style={s.tile}>
      <View style={[s.tileIcon, { backgroundColor: tone ? color + '1A' : COLORS.primaryLight }]}>
        {icon}
      </View>
      <Text style={s.tileValue} numberOfLines={1}>
        {value}
        {unit ? <Text style={s.tileUnit}>{' '}{unit}</Text> : null}
      </Text>
      <Text style={s.tileLabel} numberOfLines={1}>{label}</Text>
      {footer ? <Text style={s.tileFooter} numberOfLines={1}>{footer}</Text> : null}
    </View>
  );
}

/* Nothing to show yet - keeps screens from looking broken. */
export function EmptyState({ icon = undefined, title = undefined, subtitle = undefined }) {
  return (
    <View style={s.empty}>
      {icon}
      <Text style={s.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={s.emptySub}>{subtitle}</Text> : null}
    </View>
  );
}

/* A single row of text with a muted caption underneath. */
export function InfoRow({ label = undefined, value = undefined, last = undefined }) {
  return (
    <View style={[s.infoRow, last && s.infoRowLast]}>
      <Text style={s.infoLabel}>{label}</Text>
      <Text style={s.infoValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: 16,
    ...SHADOW.card,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 20,
  },
  section: { ...FONT.h2, color: COLORS.text },
  sectionAction: { ...FONT.small, color: COLORS.primary },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  pillDot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  pillText: { ...FONT.tiny, textTransform: 'uppercase', letterSpacing: 0.5 },

  tile: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: 14,
    width: '48%',
    marginBottom: 12,
    ...SHADOW.card,
  },
  tileIcon: {
    width: 34, height: 34, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', marginBottom: 10,
  },
  tileValue: { ...FONT.metric, color: COLORS.text },
  tileUnit: { ...FONT.body, fontWeight: '600', color: COLORS.textSoft },
  tileLabel: { ...FONT.small, color: COLORS.textSoft, marginTop: 2 },
  tileFooter: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 6 },

  empty: { alignItems: 'center', paddingVertical: 34, paddingHorizontal: 24 },
  emptyTitle: { ...FONT.h3, color: COLORS.text, marginTop: 12, textAlign: 'center' },
  emptySub: { ...FONT.small, color: COLORS.textSoft, marginTop: 6, textAlign: 'center' },

  infoRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: COLORS.border,
    gap: 12,
  },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { ...FONT.body, color: COLORS.textSoft },
  infoValue: { ...FONT.body, color: COLORS.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
