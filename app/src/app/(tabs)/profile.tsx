/*
 * (tabs)/profile.tsx - the account and its stores.
 * ================================================================
 * The screen the brief asks for: who you are, how many stores you
 * have, and every stack inside each store - plus the editors to add
 * or change them without leaving the app.
 *
 *   header        avatar, name, role
 *   account card  username, phone, member since, server address
 *   summary       stores / stacks / devices / readings at a glance
 *   stores        one card per store, its stacks listed inside,
 *                 add-stack on each card, edit store in its header
 *   sign out      clears the token and returns to /sign-in
 */

import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator, RefreshControl, ScrollView,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useSession } from '../../ctx';
import { profile as profileApi, stores as storesApi } from '../../api';
import { ScreenHeader } from '../../components/Header';
import { Card, EmptyState, InfoRow, SectionTitle, StatTile } from '../../components/Card';
import { Banner, Button, Field } from '../../components/Fields';
import { Sheet, SheetActions } from '../../components/Sheet';
import { COLORS, FONT, RADIUS } from '../../theme';

const ROLE_LABEL = {
  ADMIN: 'Administrator',
  STORE_MANAGER: 'Store manager',
  OBSERVER: 'Observer',
};

export default function ProfileScreen() {
  const { user, session, server, signOut, setServer } = useSession();

  const [data, setData] = useState(null);   // /api/profile
  const [stores, setStores] = useState(null); // /api/stores
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState(null);

  /* sheet: which editor is open and what it is editing */
  const [sheet, setSheet] = useState(null); // {kind, store?, stack?, mode}
  const [form, setForm] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async (manual) => {
    if (!session) return;
    if (manual) setRefreshing(true);
    try {
      const [p, st] = await Promise.all([
        profileApi.get(server, session),
        storesApi.list(server, session),
      ]);
      setData(p);
      setStores(st);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session, server]);

  React.useEffect(() => {
    // Initial/profile refresh on mount and account/server change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (session) void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, server]);

  /* ---- open editors ---- */

  const openStore = (store) => {
    setConfirmDelete(false);
    setSheet({ kind: 'store', store, mode: store ? 'edit' : 'add' });
    setForm(store
      ? {
        name: String(store.name || ''),
        location: String(store.location || ''),
        company: String(store.company || ''),
        capacity_bags: store.capacity_bags == null ? '' : String(store.capacity_bags),
      }
      : { name: '', location: '', company: '', capacity_bags: '' });
  };

  const openStack = (store, stack) => {
    setConfirmDelete(false);
    setSheet({ kind: 'stack', store, stack, mode: stack ? 'edit' : 'add' });
    setForm(stack
      ? {
        label: String(stack.label || ''),
        grain_type: String(stack.grain_type || 'maize'),
        bag_count: stack.bag_count == null ? '' : String(stack.bag_count),
        is_control: !!stack.is_control,
      }
      : { label: '', grain_type: 'maize', bag_count: '', is_control: false });
  };

  const closeSheet = () => { setSheet(null); setBanner(null); setConfirmDelete(false); };

  const applyResult = (result) => {
    if (result.stores) setStores({ stores: result.stores });
    closeSheet();
    load(true);
  };

  /* ---- save / delete ---- */

  async function save() {
    setBusy(true);
    setBanner(null);
    try {
      if (sheet.kind === 'store') {
        const body = {
          name: form.name,
          location: form.location || null,
          company: form.company || null,
          capacity_bags: form.capacity_bags === '' ? null : form.capacity_bags,
        };
        const result = sheet.mode === 'edit'
          ? await storesApi.update(server, session, sheet.store.store_id, body)
          : await storesApi.create(server, session, body);
        applyResult(result);
      } else if (sheet.stack) {
        const result = await storesApi.updateStack(server, session, sheet.stack.stack_id, {
          label: form.label,
          grain_type: form.grain_type || null,
          bag_count: form.bag_count === '' ? null : form.bag_count,
          is_control: form.is_control,
        });
        applyResult(result);
      } else {
        const result = await storesApi.addStack(server, session, sheet.store.store_id, {
          label: form.label,
          grain_type: form.grain_type || null,
          bag_count: form.bag_count === '' ? null : form.bag_count,
          is_control: form.is_control,
        });
        applyResult(result);
      }
    } catch (e) {
      setBanner(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setBanner(null);
    try {
      const result = sheet.kind === 'store'
        ? await storesApi.remove(server, session, sheet.store.store_id)
        : await storesApi.removeStack(server, session, sheet.stack.stack_id);
      applyResult(result);
    } catch (e) {
      setBanner(e.message);
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <View style={s.root}>
        <ScreenHeader title="Profile" subtitle="Loading your account…" />
        <View style={s.center}>
          <ActivityIndicator color={COLORS.primary} size="large" />
        </View>
      </View>
    );
  }

  const counts = (data && data.counts) || {};
  const roleLabel = ROLE_LABEL[(data && data.user && data.user.role)]
    || (user && user.role) || '';
  const name = (data && data.user && data.user.full_name)
    || (user && user.full_name) || (user && user.username) || '';
  const initials = name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2)
    .join('').toUpperCase();

  return (
    <View style={s.root}>
      <ScreenHeader title="Profile" subtitle="Account, stores and stacks" />

      <ScrollView
        style={s.body}
        contentContainerStyle={s.bodyContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={COLORS.primary}
          />
        }
      >
        <Banner message={error || banner} />

        {/* who you are */}
        <Card style={s.identity}>
          <View style={s.avatar}>
            <Text style={s.avatarText}>{initials || '?'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{name}</Text>
            <Text style={s.role}>
              {roleLabel} · @{(user && user.username) || (data && data.user && data.user.username)}
            </Text>
          </View>
        </Card>

        {/* how many of everything */}
        <View style={s.grid}>
          <StatTile
            icon={<Ionicons name="business-outline" size={18} color={COLORS.primary} />}
            label="Stores"
            value={counts.stores ?? '—'}
          />
          <StatTile
            icon={<Ionicons name="layers-outline" size={18} color={COLORS.primary} />}
            label="Stacks"
            value={counts.stacks ?? '—'}
          />
          <StatTile
            icon={<Ionicons name="hardware-chip-outline" size={18} color={COLORS.primary} />}
            label="Devices"
            value={counts.devices ?? '—'}
          />
          <StatTile
            icon={<Ionicons name="document-text-outline" size={18} color={COLORS.primary} />}
            label="Readings"
            value={counts.readings ?? '—'}
            footer={counts.last_reading_at
              ? new Date(counts.last_reading_at).toLocaleDateString()
              : undefined}
          />
        </View>

        {/* account details */}
        <SectionTitle title="Account" />
        <Card>
          <InfoRow label="Username" value={(data && data.user && data.user.username) || '—'} />
          <InfoRow label="Role" value={roleLabel} />
          <InfoRow label="Phone" value={(data && data.user && data.user.phone) || 'Not set'} />
          <InfoRow
            label="Location"
            value={(data && data.user && data.user.location) || 'Not set'}
          />
          <InfoRow
            label="Member since"
            value={(data && data.user && data.user.created_at)
              ? new Date(data.user.created_at).toLocaleDateString() : '—'}
          />
          <InfoRow label="Alerts resolved"
            value={`${(counts.alerts && counts.alerts.confirmed) || 0} confirmed, `
              + `${(counts.alerts && counts.alerts.false_alarms) || 0} false alarms`}
            last
          />
        </Card>

        {/* the stores and their stacks */}
        {user && user.role === 'ADMIN' ? (
          <Card style={s.adminNote}>
            <Ionicons name="people-outline" size={20} color={COLORS.primary} />
            <Text style={s.adminNoteText}>
              You are signed in as administrator. The Clients tab shows every
              registered store manager, their store counts and their risk.
              This profile only lists stores owned by the admin account.
            </Text>
          </Card>
        ) : null}

        <SectionTitle
          title={`Stores (${(stores && stores.total_stores) ?? 0})`}
          action="+ Add store"
          onAction={() => openStore(null)}
        />

        {!stores || stores.stores.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Ionicons name="business-outline" size={34} color={COLORS.textFaint} />}
              title="No stores yet"
              subtitle="Add your first grain store, then stack by stack inside it."
            />
            <Button label="Add a store" variant="outline" onPress={() => openStore(null)} />
          </Card>
        ) : (
          stores.stores.map((st) => (
            <Card key={st.store_id} style={s.store}>
              <View style={s.storeHead}>
                <View style={{ flex: 1 }}>
                  <Text style={s.storeName}>{st.name}</Text>
                  <Text style={s.storeMeta}>
                    {[st.location, st.company].filter(Boolean).join(' · ') || 'No location set'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={s.iconBtn}
                  onPress={() => openStore(st)}
                  hitSlop={8}
                >
                  <Ionicons name="create-outline" size={18} color={COLORS.primary} />
                </TouchableOpacity>
              </View>

              <View style={s.storeStats}>
                <View style={s.storeStat}>
                  <Text style={s.storeStatValue}>{st.stacks.length}</Text>
                  <Text style={s.storeStatLabel}>stacks</Text>
                </View>
                <View style={s.storeStat}>
                  <Text style={s.storeStatValue}>{st.device_count ?? 0}</Text>
                  <Text style={s.storeStatLabel}>devices</Text>
                </View>
                <View style={s.storeStat}>
                  <Text style={s.storeStatValue}>{st.capacity_bags ?? '—'}</Text>
                  <Text style={s.storeStatLabel}>bags cap.</Text>
                </View>
              </View>

              <View style={s.stackList}>
                {st.stacks.length === 0 ? (
                  <Text style={s.noStacks}>No stacks in this store yet.</Text>
                ) : (
                  st.stacks.map((sk) => (
                    <TouchableOpacity
                      key={sk.stack_id}
                      style={s.stackRow}
                      onPress={() => openStack(st, sk)}
                      activeOpacity={0.7}
                    >
                      <View style={s.stackIcon}>
                        <Ionicons name="layers-outline" size={15} color={COLORS.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.stackLabel}>{sk.label}</Text>
                        <Text style={s.stackMeta}>
                          {sk.grain_type || 'maize'}
                          {sk.bag_count != null ? ` · ${sk.bag_count} bags` : ''}
                          {sk.is_control ? ' · control' : ''}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={COLORS.textFaint} />
                    </TouchableOpacity>
                  ))
                )}
                <TouchableOpacity style={s.addStack} onPress={() => openStack(st, null)}>
                  <Ionicons name="add" size={16} color={COLORS.primary} />
                  <Text style={s.addStackText}>Add stack</Text>
                </TouchableOpacity>
              </View>
            </Card>
          ))
        )}

        {/* where the backend lives */}
        <SectionTitle title="Connection" />
        <Card>
          <Field
            label="Server address"
            value={server}
            onChangeText={(v) => setServer(v)}
            placeholder="http://192.168.0.10:3000"
            hint="Saved as you type - the phone must be on the same Wi-Fi."
          />
        </Card>

        <Button
          label="Sign out"
          variant="outline"
          onPress={signOut}
          style={{ marginTop: 18 }}
        />
        <Text style={s.version}>Maize EWS · grain storage early warning</Text>
        <View style={{ height: 20 }} />
      </ScrollView>

      {/* -------- add / edit store -------- */}
      <Sheet
        visible={!!sheet && sheet.kind === 'store'}
        title={sheet && sheet.mode === 'edit' ? 'Edit store' : 'Add a store'}
        subtitle={sheet && sheet.mode === 'edit'
          ? 'Change where this grain store is and what it holds.'
          : 'A store is one physical grain facility.'}
        onClose={closeSheet}
        danger={sheet && sheet.mode === 'edit' ? {
          label: confirmDelete ? 'Tap again to delete this store and its stacks'
            : 'Delete this store',
          onPress: () => (confirmDelete ? remove() : setConfirmDelete(true)),
        } : null}
        footer={sheet && (
          <SheetActions
            onCancel={closeSheet}
            onConfirm={save}
            confirmLabel={sheet.mode === 'edit' ? 'Save changes' : 'Add store'}
            loading={busy}
          />
        )}
      >
        <Banner message={banner} />
        <Field
          label="Store name *"
          value={form.name || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
          placeholder="e.g. Lusaka depot"
          autoCapitalize="words"
        />
        <Field
          label="Location"
          value={form.location || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, location: v }))}
          placeholder="e.g. Chilanga"
          autoCapitalize="words"
        />
        <Field
          label="Company / owner"
          value={form.company || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, company: v }))}
          placeholder="e.g. Farm Co. Ltd"
          autoCapitalize="words"
        />
        <Field
          label="Capacity (bags)"
          value={form.capacity_bags || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, capacity_bags: v }))}
          placeholder="e.g. 500"
          keyboardType="number-pad"
        />
      </Sheet>

      {/* -------- add / edit stack -------- */}
      <Sheet
        visible={!!sheet && sheet.kind === 'stack'}
        title={sheet && sheet.stack ? 'Edit stack' : 'Add a stack'}
        subtitle={sheet && sheet.store ? `In ${sheet.store.name}` : ''}
        onClose={closeSheet}
        danger={sheet && sheet.stack ? {
          label: confirmDelete ? 'Tap again to delete this stack'
            : 'Delete this stack',
          onPress: () => (confirmDelete ? remove() : setConfirmDelete(true)),
        } : null}
        footer={sheet && (
          <SheetActions
            onCancel={closeSheet}
            onConfirm={save}
            confirmLabel={sheet.stack ? 'Save changes' : 'Add stack'}
            loading={busy}
          />
        )}
      >
        <Banner message={banner} />
        <Field
          label="Stack label *"
          value={form.label || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, label: v }))}
          placeholder="e.g. A1"
          autoCapitalize="characters"
        />
        <Field
          label="Grain type"
          value={form.grain_type || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, grain_type: v }))}
          placeholder="maize"
          autoCapitalize="none"
        />
        <Field
          label="Bags"
          value={form.bag_count || ''}
          onChangeText={(v) => setForm((f) => ({ ...f, bag_count: v }))}
          placeholder="e.g. 120"
          keyboardType="number-pad"
        />
        <TouchableOpacity
          style={s.check}
          onPress={() => setForm((f) => ({ ...f, is_control: !f.is_control }))}
        >
          <Ionicons
            name={form.is_control ? 'checkbox' : 'square-outline'}
            size={20}
            color={COLORS.primary}
          />
          <Text style={s.checkText}>
            Control stack (kept untreated for comparison)
          </Text>
        </TouchableOpacity>
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.primaryDark },
  body: { flex: 1, backgroundColor: COLORS.bg },
  bodyContent: { paddingHorizontal: 16, paddingTop: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg },

  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: COLORS.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { ...FONT.h2, color: COLORS.onDark },
  name: { ...FONT.h2, color: COLORS.text },
  role: { ...FONT.small, color: COLORS.textSoft, marginTop: 3 },

  grid: {
    flexDirection: 'row', flexWrap: 'wrap',
    justifyContent: 'space-between', marginTop: 12,
  },

  store: { marginBottom: 14 },
  adminNote: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    marginTop: 16, marginBottom: 4,
  },
  adminNoteText: { ...FONT.small, color: COLORS.textSoft, flex: 1, lineHeight: 18 },
  storeHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  storeName: { ...FONT.h3, fontSize: 17, color: COLORS.text },
  storeMeta: { ...FONT.small, color: COLORS.textSoft, marginTop: 3 },
  iconBtn: {
    width: 34, height: 34, borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },

  storeStats: {
    flexDirection: 'row', marginTop: 14,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md, paddingVertical: 10,
  },
  storeStat: { flex: 1, alignItems: 'center' },
  storeStatValue: { ...FONT.h3, color: COLORS.text },
  storeStatLabel: { ...FONT.tiny, color: COLORS.textFaint, marginTop: 2 },

  stackList: { marginTop: 12 },
  noStacks: { ...FONT.small, color: COLORS.textFaint, paddingVertical: 6 },
  stackRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  stackIcon: {
    width: 30, height: 30, borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center', justifyContent: 'center',
  },
  stackLabel: { ...FONT.body, fontWeight: '700', color: COLORS.text },
  stackMeta: { ...FONT.tiny, color: COLORS.textSoft, marginTop: 2 },

  addStack: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 6,
    paddingVertical: 12, marginTop: 8,
    borderRadius: RADIUS.md,
    borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  addStackText: { ...FONT.small, color: COLORS.primary, fontWeight: '700' },

  check: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  checkText: { ...FONT.small, color: COLORS.textSoft, flex: 1 },

  version: {
    ...FONT.tiny, color: COLORS.textFaint,
    textAlign: 'center', marginTop: 16,
  },
});
