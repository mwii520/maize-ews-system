/*
 * _layout.tsx - the root layout: providers and route guards.
 * ============================================================
 * Two <Stack.Protected> groups follow the Expo Router
 * authentication guide (docs.expo.dev/router/advanced/authentication):
 *
 *   when={!session}   only /sign-in is reachable
 *   when={session}    only the tab group is reachable
 *
 * Visiting any other URL while signed out redirects to /sign-in, so
 * there is no half-rendered dashboard on a cold start.
 */

import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SessionProvider, useSession } from '../ctx';
import { DataProvider } from '../data';
import { COLORS } from '../theme';

function RootNavigator() {
  const { session, isLoading } = useSession();

  if (isLoading) {
    return (
      <View style={{
        flex: 1, alignItems: 'center', justifyContent: 'center',
        backgroundColor: COLORS.primaryDark,
      }}
      >
        <ActivityIndicator color={COLORS.onDark} size="large" />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: COLORS.bg },
        animation: 'fade_from_bottom',
      }}
    >
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>

      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <DataProvider>
          <StatusBar style="light" />
          <RootNavigator />
        </DataProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
