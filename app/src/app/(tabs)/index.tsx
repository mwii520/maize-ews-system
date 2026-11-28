/*
 * (tabs)/index.tsx - Dashboard.
 * ================================================================
 * The screen you land on: what the stores are doing right now.
 *
 *   gradient header  - greeting, last-seen time, overall risk
 *   stack selector   - "All stacks" plus one chip per stack, so a
 *                      manager can look at a single stack
 *   metric grid      - MQ-135 gas index, temperature, humidity, fan state
 *   trend            - the selected stack's recent MQ-135 curve
 *   active alerts    - newest first, each with its risk pill
 *
 * Everything comes from <DataProvider>, which polls every 5 s, so
 * this screen never owns its own timer.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useSession } from '../../ctx';
import { useCurrentReading, useLiveData } from '../../data';
import { stores as storesApi, history as historyApi } from '../../api';
import AdminDashboard from '../../components/AdminDashboard';
import { DashboardHeader } from '../../components/Header';
import { Sparkline } from '../../components/Sparkline';
import {
  Card, EmptyState, Pill, SectionTitle, StatTile,
} from '../../components/Card';
import { Banner } from '../../components/Fields';
import { COLORS, FONT, RADIUS, RISK, SHADOW } from '../../theme';

const RULES_FALLBACK = { co2_warn: 1000, co2_high: 5000, temp_high: 30, rh_high: 70 };

export default function Dashboard() {
  const { user } = useSession();
  /* The administrator has no stack to watch, so their landing screen
     is the client-monitoring view. Managers keep the readings
     dashboard below. */
  if (user && user.role === 'ADMIN') return <AdminDashboard />;
  return <StoreDashboard />;
}

function StoreDashboard() {
  const router = useRouter();
  const { user, session, server } = useSession();
  const data = useLiveData();
  const reading = useCurrentReading();

  const [storeData, setStoreData] = useState(null);
  const [trend, setTrend] = useState([]);

  /* The stack selector needs the store list, which the live poller
     does not carry. Load it once per session, then keep it fresh
     whenever the profile screen edits it (a focus re-mount). */
  useEffect(() => {
    let alive = true;
    if (!session) return undefined;
    storesApi.list(server, session)
      .then((r) => { if (alive) setStoreData(r); })
      .catch(() => { /* non-fatal: selector shows "All stacks" only */ });
    return () => { alive = false; };
  }, [session, server]);

  /* The trend for whichever stack is selected. */
  useEffect(() => {
    let alive = true;
    if (!session) return undefined;
    const query = data.tab === 'all'
      ? '?limit=40&active_only=1'
      : `?limit=40&active_only=1&stack_id=${encodeURIComponent(data.tab)}`;
    historyApi.list(server, session, query)
      .then((r) => { if (alive) setTrend(r.rows.slice().reverse()); })
      .catch(() => { if (alive) setTrend([]); });
    return () => { alive = false; };
  }, [session, server, data.tab, data.updatedAt]);

  const rules = { ...RULES_FALLBACK, ...(data.rules || {}) };
  const risk = (reading && reading.risk_level) || 'NO_DATA';
  const tone = RISK[risk] || RISK.NO_DATA;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);

  const lastSeen = useMemo(() => {
    if (!data.updatedAt) return 'connecting…';
    const secs = Math.round((now - new Date(data.updatedAt).getTime()) / 1000);
    if (secs < 8) return 'live';
    if (secs < 60) return `${secs}s ago`;
    return `${Math.round(secs / 60)}m ago`;
  }, [data.updatedAt, now]);

  const fanOn = data.treat && data.treat.length
    ? false
    : (data.rules && data.rules.fan_state === 1);

  const stacks = useMemo(() => {
    if (!storeData) return [];
    return storeData.stores.flatMap((st) => st.stacks.map((sk) => ({
      id: sk.stack_id,
      key: String(sk.stack_id),
      label: `${st.name} / ${sk.label}`,
      short: sk.label,
    })));
  }, [storeData]);

  const activeAlerts = data.alerts.filter((a) => a.status === 'ACTIVE').slice(0, 5);

  return (
    <View style={s.root}>
      <DashboardHeader
        eyebrow={greeting()}
        title={`Hello, ${(user && user.full_name) || (user && user.username) || 'there'}`}
        subtitle={data.error ? 'Having trouble reaching the server' : `Updated ${lastSeen}`}
      >
        <View style={s.riskRow}>
          <View style={s.riskBadge}>
            <Text style={s.riskValue}>{reading ? reading.co2_ppm : '—'}</Text>
            <Text style={s.riskUnit}>MQ-135 raw counts</Text>
          </View>
          <View style={[s.riskPill, { backgroundColor: 'rgba(255,255,255,0.16)' }]}>
            <View style={[s.riskDot, { backgroundColor: tone.color }]} />
            <Text style={s.riskPillText}>{tone.label}</Text>
          </View>
        </View>
      </DashboardHeader>

      <ScrollView
        style={s.body}
        contentContainerStyle={s.bodyContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={data.refreshing}
            onRefresh={data.refresh}
            tintColor={COLORS.primary}
          />
        }
      >
        <Banner message={data.error} tone="warning" />

        {stacks.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chips}
          >
            <TouchableOpacity
              style={[s.chip, data.tab === 'all' && s.chipOn]}
              onPress={() => data.setTab('all')}
            >
              <Text style={[s.chipText, data.tab === 'all' && s.chipTextOn]}>
                All stacks
              </Text>
            </TouchableOpacity>
            {stacks.map((st) => (
              <TouchableOpacity
                key={st.key}
                style={[s.chip, data.tab === st.key && s.chipOn]}
                onPress={() => data.setTab(st.key)}
              >
                <Text style={[s.chipText, data.tab === st.key && s.chipTextOn]} numberOfLines={1}>
                  {st.short}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}

        {data.tab !== 'all' && !reading ? (
          <Card style={s.noReading}>
            <Ionicons name="information-circle-outline" size={20} color={COLORS.warning} />
            <Text style={s.noReadingText}>
              No live reading from this stack yet. Each room has one SHT31 for
              room temperature and humidity, but this prototype currently has
              only one MQ-135 on Stack A plus one store-air reference MQ-135.
              Only Stack A can show a stack gas reading until another MQ-135 is
              fitted.
            </Text>
          </Card>
        ) : null}

        <View style={s.grid}>
          <StatTile
            icon={<Ionicons name="thermometer-outline" size={18} color={COLORS.primary} />}
            label="Temperature"
            value={reading ? reading.temperature_c : '—'}
            unit="°C"
            tone={reading && reading.temperature_c >= rules.temp_high ? COLORS.high : undefined}
            footer={`high ≥ ${rules.temp_high}°C`}
          />
          <StatTile
            icon={<Ionicons name="water-outline" size={18} color={COLORS.primary} />}
            label="Humidity"
            value={reading ? reading.humidity_rh : '—'}
            unit="% RH"
            tone={reading && reading.humidity_rh >= rules.rh_high ? COLORS.warning : undefined}
            footer={`high ≥ ${rules.rh_high}%`}
          />
          <StatTile
            icon={<Ionicons name="cloud-outline" size={18} color={COLORS.primary} />}
            label="Gas trend"
            value={trend.length
              ? Math.round(mean(trend.map((r) => r.co2_ppm)))
              : '—'}
            unit="raw avg"
            footer={`last ${Math.min(40, trend.length)} readings`}
          />
          <StatTile
            icon={<Ionicons name={fanOn ? 'snow' : 'moon-outline'} size={18} color={COLORS.primary} />}
            label="Extraction fan"
            value={fanOn ? 'ON' : 'OFF'}
            tone={fanOn ? COLORS.warning : undefined}
            footer={data.treat.length ? 'alerting paused' : 'auto control'}
          />
        </View>

        <SectionTitle
          title="MQ-135 gas trend"
          action="Full history"
          onAction={() => router.push('/(tabs)/history')}
        />
        <Card>
          <Sparkline
            values={trend.map((r) => r.co2_ppm)}
            color={tone.color}
            height={110}
          />
          <View style={s.trendFoot}>
            <Text style={s.trendLabel}>
              {trend.length ? `${trend.length} readings` : 'Waiting for readings'}
            </Text>
            <Pill kind={risk} />
          </View>
        </Card>

        <SectionTitle
          title="Active alerts"
          action="See all"
          onAction={() => router.push('/(tabs)/history')}
        />
        {activeAlerts.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Ionicons name="checkmark-circle-outline" size={34} color={COLORS.normal} />}
              title="Nothing needs attention"
              subtitle="Alerts appear here the moment a stack crosses a threshold."
            />
          </Card>
        ) : (
          activeAlerts.map((a) => (
            <Card key={a.alert_id} style={s.alert} accent={tone.color}>
              <View style={s.alertTop}>
                <Text style={s.alertTitle}>{a.rule_fired || a.reason || 'Threshold crossed'}</Text>
                <Pill kind={a.status === 'ACTIVE' ? 'ACTIVE' : 'CONFIRMED'} />
              </View>
              <Text style={s.alertBody}>
                {a.message || a.detail || 'A reading left the safe band.'}
              </Text>
              <Text style={s.alertMeta}>
                {a.device ? `${a.device} · ` : ''}
                {timeAgo(a.created_at, now)}
              </Text>
            </Card>
          ))
        )}

        <View style={{ height: 24 }} />
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* small helpers                                                        */
/* ------------------------------------------------------------------ */

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function mean(list) {
  if (!list.length) return 0;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

function timeAgo(iso, now = Date.now()) {
  if (!iso) return '';
  const secs = Math.round((now - new Date(iso).getTime()) / 1000);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.primaryDark },
  body: { flex: 1, backgroundColor: COLORS.bg },
  bodyContent: { paddingHorizontal: 16, paddingTop: 16 },

  riskRow: { flexDirection: 'row', alignItems: 'center', marginTop: 18, gap: 14 },
  riskBadge: { flex: 1 },
  riskValue: { fontSize: 40, fontWeight: '800', color: COLORS.onDark, letterSpacing: -1.5 },
  riskUnit: { ...FONT.small, color: COLORS.onDarkSoft, marginTop: -2 },
  riskPill: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 9, borderRadius: RADIUS.pill,
  },
  riskDot: { width: 9, height: 9, borderRadius: 5, marginRight: 8 },
  riskPillText: { ...FONT.small, color: COLORS.onDark, fontWeight: '700' },

  chips: { paddingVertical: 4, gap: 8, paddingRight: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border, ...SHADOW.card,
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { ...FONT.small, color: COLORS.textSoft },
  chipTextOn: { color: COLORS.onDark, fontWeight: '700' },

  noReading: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    marginTop: 12,
  },
  noReadingText: { ...FONT.small, color: COLORS.textSoft, flex: 1, lineHeight: 18 },

  grid: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between',
    marginTop: 14,
  },

  trendFoot: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginTop: 12,
  },
  trendLabel: { ...FONT.small, color: COLORS.textSoft },

  alert: { marginBottom: 10 },
  alertTop: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 10, marginBottom: 6,
  },
  alertTitle: { ...FONT.h3, color: COLORS.text, flex: 1 },
  alertBody: { ...FONT.body, color: COLORS.textSoft, lineHeight: 20 },
  alertMeta: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 8 },
});
