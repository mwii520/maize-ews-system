/*
 * (tabs)/history.tsx - readings over time and the alert log.
 * ================================================================
 * Split into two sections, reached with a segmented control:
 *
 *   Readings   a filterable chart (range + risk level) with the
 *              raw rows underneath, so the chart is never a mystery
 *   Alerts     the full log, newest first, each one resolvable
 *              in place - resolving records your name on the alert
 *
 * The readings are fetched on demand (they are not part of the
 * 5-second poll) and cached per filter in `page`.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, RefreshControl, ScrollView,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useSession } from '../../ctx';
import { useLiveData } from '../../data';
import { history as historyApi, live as liveApi } from '../../api';
import { ScreenHeader } from '../../components/Header';
import { Sparkline } from '../../components/Sparkline';
import { Card, EmptyState, Pill, StatTile } from '../../components/Card';
import { Banner } from '../../components/Fields';
import { COLORS, FONT, RADIUS, RISK, SHADOW, STATUS } from '../../theme';

const RANGES = [
  { key: '1', label: 'Last 50', limit: 50 },
  { key: '3', label: 'Last 120', limit: 120 },
  { key: '4', label: 'Last 300', limit: 300 },
];
const RISKS = [null, 'NORMAL', 'WARNING', 'HIGH'];
const MODES = ['readings', 'alerts'];

export default function History() {
  const { session, server } = useSession();
  const live = useLiveData();

  const [mode, setMode] = useState('readings');
  const [range, setRange] = useState(RANGES[1]);
  const [risk, setRisk] = useState(null);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (manual) => {
    if (!session) return;
    if (manual) setRefreshing(true); else setLoading(true);
    try {
      const query = `?limit=${range.limit}`
        + (risk ? `&risk=${encodeURIComponent(risk)}` : '');
      const r = await historyApi.list(server, session, query);
      setRows(r.rows);
      setTotal(r.total);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session, server, range, risk]);

  useEffect(() => { load(false); }, [load]);

  /* ---- alerts ---- */
  const [busyAlert, setBusyAlert] = useState(null);
  const [alertError, setAlertError] = useState(null);

  async function resolve(alertId, status) {
    setBusyAlert(alertId);
    setAlertError(null);
    try {
      await liveApi.resolveAlert(server, session, { alert_id: alertId, status });
      await live.refresh();
    } catch (e) {
      setAlertError(e.message);
    } finally {
      setBusyAlert(null);
    }
  }

  const stats = statsFrom(rows);
  const alerts = live.alerts || [];

  return (
    <View style={s.root}>
      <ScreenHeader
        title="History"
        subtitle={mode === 'readings'
          ? `${total} readings recorded`
          : `${alerts.length} alerts logged`}
      />

      <View style={s.body}>
        <View style={s.segment}>
          {MODES.map((m) => (
            <TouchableOpacity
              key={m}
              style={[s.segmentBtn, mode === m && s.segmentOn]}
              onPress={() => setMode(m)}
            >
              <Ionicons
                name={m === 'readings' ? 'stats-chart' : 'notifications-outline'}
                size={15}
                color={mode === m ? COLORS.onDark : COLORS.textSoft}
              />
              <Text style={[s.segmentText, mode === m && s.segmentTextOn]}>
                {m === 'readings' ? 'Readings' : 'Alerts'}
                {m === 'alerts' && live.alerts.filter((a) => a.status === 'ACTIVE').length
                  ? ` (${live.alerts.filter((a) => a.status === 'ACTIVE').length})`
                  : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {mode === 'readings' ? (
          <ScrollView
            contentContainerStyle={s.scroll}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => load(true)}
                tintColor={COLORS.primary}
              />
            }
          >
            <Banner message={error} />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.filters}
            >
              {RANGES.map((r) => (
                <TouchableOpacity
                  key={r.key}
                  style={[s.filter, range.key === r.key && s.filterOn]}
                  onPress={() => setRange(r)}
                >
                  <Text style={[s.filterText, range.key === r.key && s.filterTextOn]}>
                    {r.label}
                  </Text>
                </TouchableOpacity>
              ))}
              <View style={s.filterGap} />
              {RISKS.map((r) => (
                <TouchableOpacity
                  key={r || 'all'}
                  style={[s.filter, risk === r && s.filterOn]}
                  onPress={() => setRisk(r)}
                >
                  <Text style={[s.filterText, risk === r && s.filterTextOn]}>
                    {r ? RISK[r].label : 'Any risk'}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {loading ? (
              <View style={s.center}>
                <ActivityIndicator color={COLORS.primary} size="large" />
                <Text style={s.centerText}>Loading readings…</Text>
              </View>
            ) : rows.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Ionicons name="document-text-outline" size={34} color={COLORS.textFaint} />}
                  title="No readings match"
                  subtitle="Widen the range or clear the risk filter."
                />
              </Card>
            ) : (
              <>
                <Card>
                  <View style={s.chartHead}>
                    <Text style={s.chartTitle}>MQ-135 raw count</Text>
                    <Text style={s.chartMeta}>
                      {rows.length ? new Date(rows[0].recorded_at).toLocaleString() : ''}
                    </Text>
                  </View>
                  <Sparkline
                    values={rows.slice(0, 120).reverse().map((r) => r.co2_ppm)}
                    color={COLORS.primary}
                    height={120}
                  />
                </Card>

                <Card style={{ marginTop: 12 }}>
                  <Text style={s.chartTitle}>Temperature (°C)</Text>
                  <Sparkline
                    values={rows.slice(0, 120).reverse().map((r) => r.temperature_c)}
                    color={COLORS.accent}
                    height={90}
                  />
                  <View style={{ height: 14 }} />
                  <Text style={s.chartTitle}>Humidity (% RH)</Text>
                  <Sparkline
                    values={rows.slice(0, 120).reverse().map((r) => r.humidity_rh)}
                    color="#3C7DBF"
                    height={90}
                  />
                </Card>

                <View style={s.statRow}>
                  <View style={s.statBox}>
                    <StatTile
                      label="Average gas reading"
                      value={Math.round(stats.avgCo2)}
                      unit="raw"
                    />
                  </View>
                  <View style={s.statBox}>
                    <StatTile
                      label="Peak gas reading"
                      value={stats.maxCo2}
                      unit="raw"
                      tone={stats.maxCo2 >= 5000 ? COLORS.high : undefined}
                    />
                  </View>
                </View>

                <Text style={s.listHead}>
                  Newest readings ({rows.length} of {total})
                </Text>
                {rows.map((r) => (
                  <Card key={r.reading_id} style={s.row}>
                    <View style={s.rowLeft}>
                      <Text style={s.rowValue}>{r.co2_ppm} raw</Text>
                      <Text style={s.rowMeta}>
                        {r.temperature_c}°C · {r.humidity_rh}% RH · {r.device || r.device_id}
                      </Text>
                      <Text style={s.rowTime}>
                        {new Date(r.recorded_at).toLocaleString()}
                      </Text>
                    </View>
                    <Pill kind={r.risk_level} />
                  </Card>
                ))}
                <View style={{ height: 24 }} />
              </>
            )}
          </ScrollView>
        ) : (
          <ScrollView
            contentContainerStyle={s.scroll}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={live.refreshing}
                onRefresh={live.refresh}
                tintColor={COLORS.primary}
              />
            }
          >
            <Banner message={alertError || live.error} />

            {alerts.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Ionicons name="notifications-off-outline" size={34} color={COLORS.normal} />}
                  title="No alerts yet"
                  subtitle="Every threshold crossing is logged here with who resolved it."
                />
              </Card>
            ) : (
              alerts.map((a) => {
                const tone = STATUS[a.status] || STATUS.ACTIVE;
                const busy = busyAlert === a.alert_id;
                return (
                  <Card key={a.alert_id} style={s.alertCard} accent={tone.color}>
                    <View style={s.alertTop}>
                      <Text style={s.alertTitle} numberOfLines={2}>
                        {a.rule_fired || a.reason || 'Threshold crossed'}
                      </Text>
                      <Pill kind={a.status} />
                    </View>
                    <Text style={s.alertBody}>
                      {a.message || a.detail || 'A reading left the safe band.'}
                    </Text>
                    <Text style={s.alertMeta}>
                      {a.device ? `${a.device} · ` : ''}
                      {new Date(a.created_at).toLocaleString()}
                    </Text>
                    {a.resolved_by_name ? (
                      <Text style={s.alertResolved}>
                        Resolved by {a.resolved_by_name}
                        {a.resolved_note ? ` - ${a.resolved_note}` : ''}
                      </Text>
                    ) : null}
                    {a.status === 'ACTIVE' ? (
                      <View style={s.alertActions}>
                        <TouchableOpacity
                          style={[s.alertBtn, s.alertBtnPrimary]}
                          disabled={busy}
                          onPress={() => resolve(a.alert_id, 'CONFIRMED')}
                        >
                          <Text style={s.alertBtnTextPrimary}>
                            {busy ? 'Saving…' : 'Confirm'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[s.alertBtn, s.alertBtnGhost]}
                          disabled={busy}
                          onPress={() => resolve(a.alert_id, 'FALSE_ALARM')}
                        >
                          <Text style={s.alertBtnTextGhost}>False alarm</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </Card>
                );
              })
            )}
            <View style={{ height: 24 }} />
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function statsFrom(rows) {
  if (!rows.length) return { avgCo2: 0, maxCo2: 0 };
  const co2 = rows.map((r) => r.co2_ppm);
  return {
    avgCo2: co2.reduce((a, b) => a + b, 0) / co2.length,
    maxCo2: Math.max(...co2),
  };
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.primaryDark },
  body: { flex: 1, backgroundColor: COLORS.bg, paddingTop: 14 },
  scroll: { paddingHorizontal: 16, paddingBottom: 12 },

  segment: {
    flexDirection: 'row',
    marginHorizontal: 16,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.pill,
    padding: 4,
    marginBottom: 12,
  },
  segmentBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 6,
    paddingVertical: 9, borderRadius: RADIUS.pill,
  },
  segmentOn: { backgroundColor: COLORS.primary },
  segmentText: { ...FONT.small, color: COLORS.textSoft },
  segmentTextOn: { color: COLORS.onDark, fontWeight: '700' },

  filters: { paddingVertical: 4, gap: 8, paddingRight: 8 },
  filterGap: { width: 6 },
  filter: {
    paddingHorizontal: 13, paddingVertical: 7,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border,
  },
  filterOn: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  filterText: { ...FONT.tiny, color: COLORS.textSoft },
  filterTextOn: { color: COLORS.primary, fontWeight: '700' },

  center: { alignItems: 'center', paddingVertical: 50 },
  centerText: { ...FONT.small, color: COLORS.textSoft, marginTop: 10 },

  chartHead: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 10, gap: 10,
  },
  chartTitle: { ...FONT.h3, color: COLORS.text },
  chartMeta: { ...FONT.tiny, color: COLORS.textFaint, flexShrink: 1, textAlign: 'right' },

  statRow: { flexDirection: 'row', gap: 12, marginTop: 12 },
  statBox: { flex: 1 },

  listHead: {
    ...FONT.h3, color: COLORS.text,
    marginTop: 20, marginBottom: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 10 },
  rowLeft: { flex: 1 },
  rowValue: { ...FONT.h3, color: COLORS.text },
  rowMeta: { ...FONT.small, color: COLORS.textSoft, marginTop: 3 },
  rowTime: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 5 },

  alertCard: { marginBottom: 10 },
  alertTop: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', gap: 10, marginBottom: 6,
  },
  alertTitle: { ...FONT.h3, color: COLORS.text, flex: 1 },
  alertBody: { ...FONT.body, color: COLORS.textSoft, lineHeight: 20 },
  alertMeta: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 8 },
  alertResolved: { ...FONT.tiny, color: COLORS.primary, marginTop: 6 },

  alertActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  alertBtn: {
    flex: 1, paddingVertical: 10, borderRadius: RADIUS.md,
    alignItems: 'center',
  },
  alertBtnPrimary: { backgroundColor: COLORS.primary },
  alertBtnGhost: { borderWidth: 1.5, borderColor: COLORS.border },
  alertBtnTextPrimary: { ...FONT.small, color: COLORS.onDark, fontWeight: '700' },
  alertBtnTextGhost: { ...FONT.small, color: COLORS.textSoft, fontWeight: '700' },
});
