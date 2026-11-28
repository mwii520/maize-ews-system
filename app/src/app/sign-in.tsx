/*
 * sign-in.tsx - create an account or sign in.
 * ================================================================
 * One screen with two modes, switched by the link at the bottom.
 * The server address lives here too because it is the only place a
 * phone with no session can be pointed at the right laptop.
 */

import React, { useState } from 'react';
import {
  KeyboardAvoidingView, Platform, ScrollView, StyleSheet,
  Text, TouchableOpacity, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '../ctx';
import { auth } from '../api';
import { Button, Banner, Field } from '../components/Fields';
import { COLORS, FONT, RADIUS, SHADOW } from '../theme';

export default function SignIn() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signIn, server, setServer } = useSession();

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [stores, setStores] = useState('1');
  const [stacks, setStacks] = useState('1');
  const [address, setAddress] = useState(server);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const isRegister = mode === 'register';

  async function submit() {
    setError(null);
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    if (isRegister && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    let storeTotal = 0;
    let stackTotal = 0;
    if (isRegister) {
      if (!location.trim()) {
        setError('Enter your location so the administrator knows where your stores are.');
        return;
      }
      storeTotal = Number(stores);
      stackTotal = Number(stacks);
      if (!Number.isInteger(storeTotal) || storeTotal < 0 || storeTotal > 100) {
        setError('Number of stores must be a whole number from 0 to 100.');
        return;
      }
      if (!Number.isInteger(stackTotal) || stackTotal < 0 || stackTotal > 2000) {
        setError('Number of stacks must be a whole number from 0 to 2000.');
        return;
      }
      if (stackTotal > 0 && storeTotal === 0) {
        setError('Add at least one store if you have stacks.');
        return;
      }
    }

    setBusy(true);
    try {
      const result = isRegister
        ? await auth.register(address, {
          username: username.trim(),
          password,
          full_name: fullName.trim() || null,
          phone: phone.trim() || null,
          location: location.trim(),
          stores: storeTotal,
          stacks: stackTotal,
        })
        : await auth.login(address, { username: username.trim(), password });
      await signIn(result, address);
      setDone(true);
      router.replace('/(tabs)');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={s.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <LinearGradient
          colors={[COLORS.primary, COLORS.primaryDark]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.hero, { paddingTop: insets.top + 34 }]}
        >
          <View style={s.logo}>
            <Ionicons name="leaf" size={30} color={COLORS.primaryDark} />
          </View>
          <Text style={s.brand}>Maize EWS</Text>
          <Text style={s.tagline}>
            Early warning for grain stores - gas, humidity and
            temperature, watched stack by stack.
          </Text>
        </LinearGradient>

        <View style={s.card}>
          <View style={s.switch}>
            {['login', 'register'].map((m) => (
              <TouchableOpacity
                key={m}
                style={[s.switchBtn, mode === m && s.switchOn]}
                onPress={() => { setMode(m); setError(null); }}
                activeOpacity={0.8}
              >
                <Text style={[s.switchText, mode === m && s.switchTextOn]}>
                  {m === 'login' ? 'Sign in' : 'Create account'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Banner message={error} />

          <Field
            label="Username"
            value={username}
            onChangeText={setUsername}
            placeholder="e.g. mwiza"
            autoCapitalize="none"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            secure
          />

          {isRegister ? (
            <>
              <Field
                label="Full name (optional)"
                value={fullName}
                onChangeText={setFullName}
                placeholder="e.g. Mwiza Phiri"
                autoCapitalize="words"
              />
              <Field
                label="Phone (optional)"
                value={phone}
                onChangeText={setPhone}
                placeholder="e.g. 0977 000 000"
                keyboardType="phone-pad"
                autoCapitalize="none"
              />
              <Field
                label="Location *"
                value={location}
                onChangeText={setLocation}
                placeholder="e.g. Lwanyonyi, Mukono"
                autoCapitalize="words"
                hint="Village, town or district - shown to the administrator."
              />
              <View style={s.countRow}>
                <View style={s.countCol}>
                  <Field
                    label="Stores *"
                    value={stores}
                    onChangeText={setStores}
                    placeholder="1"
                    keyboardType="number-pad"
                  />
                </View>
                <View style={s.countCol}>
                  <Field
                    label="Stacks *"
                    value={stacks}
                    onChangeText={setStacks}
                    placeholder="1"
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <Text style={s.countHint}>
                We create these stores and stacks for you. You can rename them
                or add more in Profile later.
              </Text>
            </>
          ) : null}

          <Button
            label={isRegister ? 'Create account' : 'Sign in'}
            onPress={submit}
            loading={busy || done}
          />

          <TouchableOpacity
            style={s.link}
            onPress={() => {
              setMode(isRegister ? 'login' : 'register');
              setError(null);
            }}
          >
            <Text style={s.linkText}>
              {isRegister
                ? 'Already have an account? Sign in'
                : 'New here? Create an account'}
            </Text>
          </TouchableOpacity>

          <View style={s.serverBox}>
            <Text style={s.serverLabel}>Server address</Text>
            <Field
              value={address}
              onChangeText={setAddress}
              placeholder="http://192.168.0.10:3000"
              autoCapitalize="none"
              keyboardType="url"
              hint="Where the backend runs - your laptop's IPv4 plus port 3000."
            />
            <Button
              label="Use this address"
              variant="outline"
              small
              onPress={async () => { await setServer(address); }}
            />
          </View>
        </View>

        <Text style={s.foot}>
          Demo accounts: admin / admin123, mwiza / mwiza123
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  scroll: { flexGrow: 1, backgroundColor: COLORS.bg },
  hero: {
    paddingHorizontal: 26,
    paddingBottom: 60,
    borderBottomLeftRadius: RADIUS.xl,
    borderBottomRightRadius: RADIUS.xl,
    ...SHADOW.raised,
  },
  logo: {
    width: 54, height: 54, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 16,
  },
  brand: { ...FONT.h1, fontSize: 30, color: COLORS.onDark },
  tagline: {
    ...FONT.body, color: COLORS.onDarkSoft, marginTop: 8, lineHeight: 21,
  },

  card: {
    backgroundColor: COLORS.surface,
    marginHorizontal: 16,
    marginTop: -34,
    borderRadius: RADIUS.xl,
    padding: 20,
    ...SHADOW.card,
  },
  switch: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.pill,
    padding: 4,
    marginBottom: 18,
  },
  switchBtn: { flex: 1, paddingVertical: 9, borderRadius: RADIUS.pill, alignItems: 'center' },
  switchOn: { backgroundColor: COLORS.surface, ...SHADOW.card },
  switchText: { ...FONT.small, color: COLORS.textSoft },
  switchTextOn: { color: COLORS.primary, fontWeight: '700' },

  link: { alignItems: 'center', marginTop: 14 },
  linkText: { ...FONT.small, color: COLORS.primary },

  countRow: { flexDirection: 'row', gap: 12 },
  countCol: { flex: 1 },
  countHint: {
    ...FONT.tiny, color: COLORS.textFaint,
    marginTop: -4, marginBottom: 14, lineHeight: 16,
  },

  serverBox: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  serverLabel: {
    ...FONT.tiny, color: COLORS.textFaint,
    textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8,
  },

  foot: {
    ...FONT.tiny, color: COLORS.textFaint,
    textAlign: 'center', marginVertical: 18, paddingHorizontal: 24,
  },
});
