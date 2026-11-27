/*
 * Sheet.js - the modal used to add and edit stores and stacks.
 * ================================================================
 * A bottom sheet built on React Native's Modal so it behaves the
 * same on iOS, Android and web: dimmed backdrop, rounded top, an
 * optional Delete behind a second confirmation tap.
 */

import React from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';

import { COLORS, FONT, RADIUS, SHADOW } from '../theme';
import { Button } from './Fields';

export function Sheet({
  visible = undefined,
  title = undefined,
  subtitle = undefined,
  onClose = undefined,
  children = undefined,
  footer = undefined,
  danger = undefined,
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : undefined}
    >
      <Pressable style={s.backdrop} onPress={onClose} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={s.anchor}
      >
        <View style={s.sheet}>
          <View style={s.grabber} />
          <View style={s.head}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{title}</Text>
              {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Text style={s.close}>Close</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>

          {danger ? (
            <TouchableOpacity style={s.danger} onPress={danger.onPress}>
              <Text style={s.dangerText}>{danger.label}</Text>
            </TouchableOpacity>
          ) : null}

          {footer ? <View style={s.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Two-up button row used inside sheets. */
export function SheetActions({
  onCancel = undefined,
  onCancelLabel = undefined,
  onConfirm = undefined,
  confirmLabel = undefined,
  loading = undefined,
}) {
  return (
    <View style={s.actions}>
      <View style={s.action}>
        <Button label={onCancelLabel || 'Cancel'} variant="outline" onPress={onCancel} />
      </View>
      <View style={s.action}>
        <Button label={confirmLabel} onPress={onConfirm} loading={loading} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: COLORS.overlay },
  anchor: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 26,
    maxHeight: '88%',
    ...SHADOW.raised,
  },
  grabber: {
    alignSelf: 'center', width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border, marginBottom: 12,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 14, gap: 10 },
  title: { ...FONT.h2, color: COLORS.text },
  subtitle: { ...FONT.small, color: COLORS.textSoft, marginTop: 3 },
  close: { ...FONT.small, color: COLORS.primary, paddingTop: 4 },

  danger: {
    marginTop: 4, alignItems: 'center', paddingVertical: 10,
    borderRadius: RADIUS.md, backgroundColor: '#FBE6E3',
  },
  dangerText: { ...FONT.small, color: COLORS.high },

  footer: { marginTop: 16 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1 },
});
