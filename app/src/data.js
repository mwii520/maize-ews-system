/*
 * data.js - the live readings, alerts, fan log and statistics.
 * ================================================================
 * One poller shared by the whole app instead of one per screen: the
 * dashboard, the tab badge and the history screen all see the same
 * data, and the laptop is only asked for it once every few seconds.
 *
 * `tab` is the device the tab bar selected:
 *   'all'  the newest reading of every device
 *   a number the reading from that stack's own node
 *
 * A 401 from any endpoint drops the session, so an expired token
 * returns the user to the sign-in screen instead of freezing.
 */

import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
} from 'react';

import { live } from './api';
import { useSession } from './ctx';

const DataContext = createContext(null);

const EMPTY = {
  latest: null,
  latestByDevice: [],
  alerts: [],
  fan: [],
  treat: [],
  stats: null,
  rules: null,
  error: null,
  loading: true,
  updatedAt: null,
};

const isError = (v) => v && typeof v === 'object' && '__error' in v;
const guard = (promise) => promise.catch((e) => ({ __error: e }));

export function DataProvider({ children }) {
  const { session, server, expire } = useSession();
  const [tab, setTab] = useState('all');
  const [data, setData] = useState(EMPTY);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async (opts = {}) => {
    if (!session) return;
    if (opts.manual) setRefreshing(true);

    const [latest, alerts, fan, treat, stats, rules] = await Promise.all([
      guard(live.latest(server, session)),
      guard(live.alerts(server, session, '?limit=60')),
      guard(live.fan(server, session)),
      guard(live.treat(server, session)),
      guard(live.stats(server, session)),
      guard(live.rules(server, session)),
    ]);

    const errors = [latest, alerts, fan, treat, stats, rules]
      .filter(isError).map((r) => r.__error);

    if (errors.some((e) => e.status === 401)) {
      if (opts.manual) setRefreshing(false);
      expire();
      return;
    }

    const unreachable = errors.find((e) => e.status === undefined);

    setData((prev) => ({
      latest: isError(latest) ? prev.latest : latest,
      latestByDevice: isError(latest) || !latest ? prev.latestByDevice
        : (Array.isArray(latest) ? latest : [latest]),
      alerts: isError(alerts) ? prev.alerts : alerts,
      fan: isError(fan) ? prev.fan : fan,
      treat: isError(treat) ? prev.treat : treat,
      stats: isError(stats) ? prev.stats : stats,
      rules: isError(rules) ? prev.rules : rules,
      error: unreachable
        ? unreachable.message
        : (errors.length ? errors[0].message : null),
      loading: false,
      updatedAt: new Date().toISOString(),
    }));
    if (opts.manual) setRefreshing(false);
  }, [session, server, expire]);

  useEffect(() => {
    if (!session) {
      setData(EMPTY);
      return undefined;
    }
    let stopped = false;
    const tick = async () => { if (!stopped) await refresh(); };
    tick();
    const id = setInterval(tick, 5000);
    return () => { stopped = true; clearInterval(id); };
  }, [session, refresh]);

  const value = useMemo(() => ({
    ...data,
    tab,
    setTab,
    refreshing,
    refresh: () => refresh({ manual: true }),
  }), [data, tab, refreshing, refresh]);

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useLiveData() {
  const value = useContext(DataContext);
  if (!value)
    throw new Error('useLiveData must be used inside <DataProvider>');
  return value;
}

/** The reading currently shown on the dashboard, honouring the tab. */
export function useCurrentReading() {
  const { latest, latestByDevice, tab } = useLiveData();
  if (tab === 'all') return latest;
  const row = latestByDevice.find(
    (r) => String(r.device_id) === String(tab) || String(r.stack_id) === String(tab));
  return row || latest;
}

/* How many alerts are still waiting for a decision - drives the
   badge on the History tab. */
export function useActiveAlertCount() {
  const { alerts } = useLiveData();
  return alerts.filter((a) => a.status === 'ACTIVE').length;
}
