/*
 * Fields.js - the inputs used by sign-in and the store editor.
 */

import React, { useState } from 'react';
import {
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';

import { COLORS, FONT, RADIUS } from '../theme';

/**
 * Rounded, labelled text field.
 * secure makes it a password box with a show/hide toggle.
 */
export function Field({
  label = undefined,
  value = undefined,
  onChangeText = undefined,
  placeholder = undefined,
  secure = undefined,
  autoCapitalize = undefined,
  keyboardType = undefined,
  editable = true,
  hint = undefined,
  ...rest,
}) {
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  const isSecure = secure && !shown;

  return (
    <View style={s.wrap}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={[s.box, focused && s.boxFocused, !editable && s.boxOff]}>
        <TextInput
          style={s.input}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.textFaint}
          secureTextEntry={isSecure}
          autoCapitalize={autoCapitalize || 'none'}
          autoCorrect={false}
          keyboardType={keyboardType}
          editable={editable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...rest}
        />
        {secure ? (
          <TouchableOpacity onPress={() => setShown((v) => !v)} hitSlop={8}>
            <Text style={s.toggle}>{shown ? 'Hide' : 'Show'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

/** Full-width, rounded, high-contrast call to action. */
export function Button({
  label = undefined,
  onPress = undefined,
  loading = undefined,
  variant = 'primary',
  disabled = undefined,
  small = undefined,
  style = undefined,
}) {
  const off = disabled || loading;
  const bg = variant === 'primary' ? COLORS.primary
    : variant === 'danger' ? COLORS.high
    : COLORS.surface;
  const fg = variant === 'ghost' ? COLORS.primary : COLORS.onDark;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={off}
      style={[
        s.btn,
        small && s.btnSmall,
        { backgroundColor: bg },
        variant === 'outline' && s.btnOutline,
        off && s.btnOff,
        style,
      ]}
    >
      <Text style={[s.btnLabel, { color: fg }, variant === 'outline' && { color: COLORS.primary }]}>
        {loading ? 'Please wait…' : label}
      </Text>
    </TouchableOpacity>
  );
}

/** The red/amber strip that explains why a request failed. */
export function Banner({
  message = undefined,
  tone = 'error',
}) {
  if (!message) return null;
  const bad = tone === 'error';
  return (
    <View style={[s.banner, { backgroundColor: bad ? '#FBE6E3' : '#FCF2D9' }]}>
      <Text style={[s.bannerText, { color: bad ? COLORS.high : '#8A6100' }]}>
        {message}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: 14 },
  label: { ...FONT.small, color: COLORS.textSoft, marginBottom: 6 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
  },
  boxFocused: { borderColor: COLORS.primary, backgroundColor: COLORS.surface },
  boxOff: { opacity: 0.6 },
  input: {
    flex: 1,
    ...FONT.body,
    color: COLORS.text,
    paddingVertical: 13,
    fontSize: 15,
  },
  toggle: { ...FONT.tiny, color: COLORS.primary, marginLeft: 8 },
  hint: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 5 },

  btn: {
    borderRadius: RADIUS.md,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSmall: { paddingVertical: 10, paddingHorizontal: 16 },
  btnOutline: { borderWidth: 1.5, borderColor: COLORS.primary },
  btnOff: { opacity: 0.55 },
  btnLabel: { ...FONT.h3, fontSize: 15 },

  banner: {
    borderRadius: RADIUS.md,
    padding: 12,
    marginBottom: 14,
  },
  bannerText: { ...FONT.small, lineHeight: 18 },
});
