/*
 * (tabs)/_layout.tsx - the three sections of the app.
 * ================================================================
 * Dashboard | History | Profile, with a badge on History whenever an
 * alert is still ACTIVE. Icons come from @expo/vector-icons so no
 * font has to be linked by hand.
 */

import React from 'react';
import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useActiveAlertCount } from '../../data';
import { useSession } from '../../ctx';
import { COLORS, FONT } from '../../theme';

const ICONS = {
  index: ['grid', 'grid-outline'],
  history: ['pulse', 'pulse-outline'],
  profile: ['person-circle', 'person-circle-outline'],
};

export default function TabsLayout() {
  const activeAlerts = useActiveAlertCount();
  const { user } = useSession();
  const isAdmin = !!user && user.role === 'ADMIN';

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textFaint,
        tabBarStyle: {
          height: Platform.OS === 'ios' ? 86 : 66,
          paddingTop: 8,
          paddingBottom: Platform.OS === 'ios' ? 28 : 10,
          backgroundColor: COLORS.surface,
          borderTopColor: COLORS.border,
        },
        tabBarLabelStyle: { ...FONT.tiny, marginTop: 2 },
        tabBarIcon: ({ color, focused }) => {
          const [on, off] = route.name === 'index' && isAdmin
            ? ['people', 'people-outline']
            : ICONS[route.name] || ICONS.index;
          return <Ionicons name={focused ? on : off} size={23} color={color} />;
        },
      })}
    >
      <Tabs.Screen
        name="index"
        options={{ title: isAdmin ? 'Clients' : 'Dashboard' }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: isAdmin ? 'All history' : 'History',
          tabBarBadge: activeAlerts || undefined,
          tabBarBadgeStyle: { backgroundColor: COLORS.high, fontSize: 11 },
        }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
