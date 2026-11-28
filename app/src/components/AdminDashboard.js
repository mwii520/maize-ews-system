/*
 * AdminDashboard.js - the administrator's home screen.
 * ================================================================
 * A store manager lands on the readings dashboard. The administrator
 * has no stack of their own to watch, so this screen answers a
 * different question: who is using the system, how many stores and
 * stacks do they have, and what is their current risk level?
 *
 * The data comes from /api/admin/clients, which is ADMIN-only and is
 * built directly from users + stores + stacks + readings. It works
 * even when the admin account owns no store at all.
 *
 *   header       client / store / stack totals
 *   summary      clients, stores, stacks, active alerts
 *   client cards one per account, sorted by risk, expandable to show
 *                every store and its own risk level
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, RefreshControl, ScrollView, StyleSheet,
  Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useSession } from '../ctx';
import { admin as adminApi } from '../api';
import { DashboardHeader } from './Header';
import {
  Card, EmptyState, Pill, SectionTitle, StatTile,
} from './Card';
import { Banner } from './Fields';
import { COLORS, FONT, RADIUS, RISK } from '../theme';

export default function AdminDashboard() {
  const { session, server } = useSession();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [updatedLabel, setUpdatedLabel] = useState(null);
  const [expanded, setExpanded] = useState(null);

  const load = useCallback(async (manual = false) => {
    if (!session) return;
    if (manual) setRefreshing(true);
    try {
      const result = await adminApi.clients(server, session);
      setData(result);
      setError(null);
      setUpdatedLabel(new Date().toLocaleTimeString([], {
        hour: '2-digit', minute: '2-digit',
      }));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session, server]);

  /* Poll often enough to feel live, but this is a monitoring list,
     not the 5-second stack dashboard. */
  useEffect(() => {
    let stopped = false;
    const tick = async () => { if (!stopped) await load(); };
    tick();
    const id = setInterval(tick, 15000);
    return () => { stopped = true; clearInterval(id); };
  }, [load]);

  const totals = (data && data.totals) || {};
  const clients = (data && data.clients) || [];
  const lastSeen = updatedLabel || 'connecting…';

  if (loading && !data) {
    return (
      <View style={s.root}>
        <DashboardHeader
          eyebrow="Administrator"
          title="Client monitoring"
          subtitle="Loading the accounts using the system…"
        />
        <View style={s.center}>
          <ActivityIndicator color={COLORS.primary} size="large" />
        </View>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <DashboardHeader
        eyebrow="Administrator"
        title="Client monitoring"
        subtitle={`${totals.clients || 0} clients · ${totals.stores || 0} stores · updated ${lastSeen}`}
      >
        <View style={s.heroRow}>
          <View style={s.heroStat}>
            <Text style={s.heroValue}>{totals.clients ?? '—'}</Text>
            <Text style={s.heroLabel}>clients</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroValue}>{totals.stores ?? '—'}</Text>
            <Text style={s.heroLabel}>stores</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroValue}>{totals.stacks ?? '—'}</Text>
            <Text style={s.heroLabel}>stacks</Text>
          </View>
        </View>
      </DashboardHeader>

      <ScrollView
        style={s.body}
        contentContainerStyle={s.bodyContent}
        showsVerticalScrollIndicator={false}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={COLORS.primary}
          />
        )}
      >
        <Banner message={error} tone="warning" />

        <View style={s.grid}>
          <StatTile
            icon={<Ionicons name="people-outline" size={18} color={COLORS.primary} />}
            label="Clients"
            value={totals.clients ?? '—'}
            footer="registered accounts"
          />
          <StatTile
            icon={<Ionicons name="business-outline" size={18} color={COLORS.primary} />}
            label="Stores"
            value={totals.stores ?? '—'}
            footer="across all clients"
          />
          <StatTile
            icon={<Ionicons name="layers-outline" size={18} color={COLORS.primary} />}
            label="Stacks"
            value={totals.stacks ?? '—'}
            footer="monitored stacks"
          />
          <StatTile
            icon={<Ionicons name="notifications-outline" size={18} color={COLORS.primary} />}
            label="Active alerts"
            value={totals.active_alerts ?? '—'}
            tone={totals.active_alerts ? COLORS.high : undefined}
            footer={totals.high_risk
              ? `${totals.high_risk} high-risk client${totals.high_risk === 1 ? '' : 's'}`
              : 'nothing high-risk'}
          />
        </View>

        <SectionTitle
          title={`Clients (${clients.length})`}
          action="Refresh"
          onAction={() => load(true)}
        />

        {clients.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Ionicons name="people-outline" size={34} color={COLORS.textFaint} />}
              title="No clients yet"
              subtitle="When someone creates an account from the sign-in screen, their location, stores, stacks and risk level appear here."
            />
          </Card>
        ) : (
          clients.map((client) => {
            const risk = client.risk_level || 'NO_DATA';
            const tone = RISK[risk] || RISK.NO_DATA;
            const open = expanded === client.user_id;
            return (
              <Card key={client.user_id} style={s.client} accent={tone.color}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setExpanded(open ? null : client.user_id)}
                >
                  <View style={s.clientTop}>
                    <View style={[s.avatar, { backgroundColor: tone.soft }]}>
                      <Text style={[s.avatarText, { color: tone.color }]}>
                        {initials(client.full_name || client.username)}
                      </Text>
                    </View>
                    <View style={s.clientName}>
                      <Text style={s.name} numberOfLines={1}>
                        {client.full_name || client.username}
                      </Text>
                      <Text style={s.meta} numberOfLines={1}>
                        @{client.username}
                        {' · '}
                        {client.location || 'Location not set'}
                      </Text>
                    </View>
                    <Pill kind={risk} />
                  </View>

                  <View style={s.clientStats}>
                    <ClientStat label="Stores" value={client.store_count} />
                    <ClientStat label="Stacks" value={client.stack_count} />
                    <ClientStat label="Devices" value={client.device_count} />
                    <ClientStat
                      label="Alerts"
                      value={client.active_alerts}
                      tone={client.active_alerts ? COLORS.high : undefined}
                    />
                  </View>

                  <View style={s.expandRow}>
                    <Text style={s.expandText}>
                      {open ? 'Hide stores' : `View ${client.store_count} store${client.store_count === 1 ? '' : 's'}`}
                    </Text>
                    <Ionicons
                      name={open ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={COLORS.primary}
                    />
                  </View>
                </TouchableOpacity>

                {open ? (
                  <View style={s.storeList}>
                    {client.stores.length === 0 ? (
                      <Text style={s.noStore}>
                        This client has not registered a store yet.
                      </Text>
                    ) : (
                      client.stores.map((store) => {
                        const storeRisk = store.risk_level || 'NO_DATA';
                        return (
                          <View key={store.store_id} style={s.storeRow}>
                            <View style={s.storeText}>
                              <Text style={s.storeName}>{store.name}</Text>
                              <Text style={s.storeMeta}>
                                {store.location || client.location || 'No location'}
                                {' · '}
                                {store.stack_count} stack{store.stack_count === 1 ? '' : 's'}
                                {' · '}
                                {store.device_count} device{store.device_count === 1 ? '' : 's'}
                              </Text>
                              <Text style={s.storeMeta}>
                                {store.active_alerts} active alert{store.active_alerts === 1 ? '' : 's'}
                                {' · '}
                                {store.last_reading_at
                                  ? `last reading ${timeAgo(store.last_reading_at)}`
                                  : 'no readings yet'}
                              </Text>
                            </View>
                            <Pill kind={storeRisk} />
                          </View>
                        );
                      })
                    )}
                  </View>
                ) : null}
              </Card>
            );
          })
        )}

        <Text style={s.foot}>
          This view is for administrators only. Managers see just their own
          stores and readings.
        </Text>
        <View style={{ height: 22 }} />
      </ScrollView>
    </View>
  );
}

function ClientStat({ label, value, tone = undefined }) {
  return (
    <View style={s.clientStat}>
      <Text style={[s.clientStatValue, tone ? { color: tone } : null]}>
        {value ?? 0}
      </Text>
      <Text style={s.clientStatLabel}>{label}</Text>
    </View>
  );
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  return parts.map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
}

function timeAgo(iso) {
  if (!iso) return '';
  const secs = Math.round((Date.now() - new Date(iso)) / 1000);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.primaryDark },
  body: { flex: 1, backgroundColor: COLORS.bg },
  bodyContent: { paddingHorizontal: 16, paddingTop: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },

  heroRow: {
    flexDirection: 'row', alignItems: 'center',
    marginTop: 18, paddingTop: 14,
    borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.18)',
  },
  heroStat: { flex: 1 },
  heroValue: { fontSize: 30, fontWeight: '800', color: COLORS.onDark, letterSpacing: -1 },
  heroLabel: { ...FONT.small, color: COLORS.onDarkSoft, marginTop: -1 },
  heroDivider: {
    width: 1, height: 34, backgroundColor: 'rgba(255,255,255,0.18)',
    marginHorizontal: 12,
  },

  grid: {
    flexDirection: 'row', flexWrap: 'wrap',
    justifyContent: 'space-between', marginTop: 2,
  },

  client: { marginBottom: 12 },
  clientTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { ...FONT.h3 },
  clientName: { flex: 1 },
  name: { ...FONT.h3, color: COLORS.text },
  meta: { ...FONT.tiny, color: COLORS.textSoft, marginTop: 3 },

  clientStats: {
    flexDirection: 'row', marginTop: 13,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md, paddingVertical: 9,
  },
  clientStat: { flex: 1, alignItems: 'center' },
  clientStatValue: { ...FONT.h3, color: COLORS.text },
  clientStatLabel: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 2 },

  expandRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: 11,
  },
  expandText: { ...FONT.small, color: COLORS.primary, fontWeight: '700' },

  storeList: {
    marginTop: 10, paddingTop: 4,
    borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  noStore: { ...FONT.small, color: COLORS.textFaint, paddingVertical: 10 },
  storeRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  storeText: { flex: 1 },
  storeName: { ...FONT.body, fontWeight: '700', color: COLORS.text },
  storeMeta: { ...FONT.tiny, color: COLORS.textSoft, marginTop: 3, lineHeight: 16 },

  foot: {
    ...FONT.tiny, color: COLORS.textFaint,
    textAlign: 'center', marginTop: 18, paddingHorizontal: 16, lineHeight: 16,
  },
});
