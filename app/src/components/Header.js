/*
 * Header.js - the gradient slab that opens every screen.
 * ======================================================
 * Two variants:
 *   DashboardHeader  a tall hero with greeting, risk headline and
 *                    a row of quick metrics
 *   ScreenHeader     a shorter title bar for History and Profile
 * Both sit under the safe area and take children for extra content.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS, FONT, RADIUS, SHADOW } from '../theme';

const BASE = [COLORS.primary, COLORS.primaryDark];

export function DashboardHeader({
  eyebrow = undefined,
  title = undefined,
  subtitle = undefined,
  children = undefined,
}) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={BASE}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[s.wrap, { paddingTop: insets.top + 16 }]}
    >
      <View style={s.headRow}>
        <View style={{ flex: 1 }}>
          {eyebrow ? <Text style={s.eyebrow}>{eyebrow}</Text> : null}
          <Text style={s.title}>{title}</Text>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
        <View style={s.badge}>
          <Text style={s.badgeText}>EWS</Text>
        </View>
      </View>
      {children}
    </LinearGradient>
  );
}

export function ScreenHeader({
  title = undefined,
  subtitle = undefined,
  right = undefined,
}) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={BASE}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[s.wrap, s.screen, { paddingTop: insets.top + 12 }]}
    >
      <View style={s.headRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{title}</Text>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
      {null}
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  wrap: {
    paddingHorizontal: 20,
    paddingBottom: 22,
    borderBottomLeftRadius: RADIUS.xl,
    borderBottomRightRadius: RADIUS.xl,
    ...SHADOW.raised,
  },
  screen: { paddingBottom: 20, borderBottomLeftRadius: RADIUS.lg, borderBottomRightRadius: RADIUS.lg },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  eyebrow: {
    ...FONT.tiny, color: COLORS.onDarkSoft, textTransform: 'uppercase',
    letterSpacing: 1.2, marginBottom: 4,
  },
  title: { ...FONT.h1, color: COLORS.onDark },
  subtitle: { ...FONT.small, color: COLORS.onDarkSoft, marginTop: 4 },

  badge: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  badgeText: { ...FONT.tiny, color: COLORS.onDark, letterSpacing: 1.5 },
});
