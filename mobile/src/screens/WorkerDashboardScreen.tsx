import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { MobileAPI, NotificationItem, TripRecord } from '../config/api';
import { Colors, formatDateES, formatMXN, formatShortDateES, formatUploadDateTimeES, getCurrentWeekRange, getWeekRange } from '../theme/colors';

interface Props {
  onGoAddTrip: () => void;
  onGoHistory: () => void;
}

const CLABE_BANKS: Record<string, string> = {
  '002': 'Citibanamex', '012': 'BBVA', '014': 'Santander', '021': 'HSBC',
  '044': 'Scotiabank', '058': 'Banregio', '072': 'Banorte', '127': 'Azteca',
  '137': 'BanCoppel', '638': 'Nu México', '646': 'STP', '722': 'Mercado Pago',
};

export function WorkerDashboardScreen({ onGoAddTrip, onGoHistory }: Props) {
  const { user, reimbursementCap, logout } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [recentTrips, setRecentTrips] = useState<TripRecord[]>([]);
  const [clabeInput, setClabeInput] = useState(user?.clabe || '');
  const [clabeBank, setClabeBank] = useState(user?.clabeBank || '');
  const [savingClabe, setSavingClabe] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [sum, trips, notifRes] = await Promise.all([
        MobileAPI.getSummary(),
        MobileAPI.getTrips(),
        MobileAPI.getNotifications().catch(() => ({ notifications: [], unread: 0 })),
      ]);
      setSummary(sum);
      setRecentTrips(trips.slice(0, 5));
      setNotifications(notifRes.notifications || []);
      setUnreadCount(Number(notifRes.unread || 0));
    } catch {
      // handled silently on refresh
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const statusMeta = (t: TripRecord) => {
    if (t.status === 'rejected') return { label: 'Rechazado', color: Colors.danger, bg: Colors.dangerSoft };
    if (t.status === 'approved' && t.paidAt) return { label: 'Pagado', color: Colors.accentText, bg: Colors.accentSoft };
    if (t.status === 'approved') return { label: 'Aprobado', color: Colors.success, bg: Colors.successSoft };
    return { label: 'Pendiente', color: Colors.warning, bg: Colors.warningSoft };
  };

  const handleSaveClabe = async () => {
    const clean = clabeInput.replace(/\D/g, '');
    if (clean && clean.length !== 18) {
      Alert.alert('CLABE inválida', 'La CLABE interbancaria debe tener exactamente 18 dígitos.');
      return;
    }
    setSavingClabe(true);
    try {
      const res = await MobileAPI.updateMyProfile({ clabe: clean });
      setClabeInput(res.clabe || clean);
      setClabeBank(res.clabeBank || CLABE_BANKS[clean.slice(0, 3)] || '');
      Alert.alert('Listo', clean ? `CLABE guardada (${res.clabeBank || 'Banco verificado'}).` : 'CLABE eliminada.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo guardar la CLABE.');
    } finally {
      setSavingClabe(false);
    }
  };

  const openNotifications = async () => {
    setNotifOpen(true);
    if (unreadCount > 0) {
      try {
        await MobileAPI.markNotificationsRead();
        setUnreadCount(0);
      } catch {
        // ignore
      }
    }
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={Colors.accent} />}
    >
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>Hola, {user?.name}</Text>
          <Text style={styles.sub}>ID: {user?.workerId} · Reembolso máximo por viaje: {formatMXN(reimbursementCap)}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={styles.bellBtn} onPress={openNotifications}>
            <Ionicons name="notifications-outline" size={20} color={Colors.accentText} />
            {unreadCount > 0 ? (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
          <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
            <Ionicons name="log-out-outline" size={20} color={Colors.danger} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Hero KPI */}
      <View style={styles.heroCard}>
        <Text style={styles.heroLabel}>
          REEMBOLSO · {formatShortDateES(summary?.weekRange?.start || getCurrentWeekRange().start).toUpperCase()} — {formatShortDateES(summary?.weekRange?.end || getCurrentWeekRange().end).toUpperCase()}
        </Text>
        <Text style={styles.heroValue}>{formatMXN(summary?.totals?.reimbursedWeek || 0)}</Text>
        <Text style={styles.heroSub}>
          Reportado: {formatMXN(summary?.totals?.reportedWeek || 0)} · {summary?.counts?.week || 0} viajes
        </Text>

        <View style={styles.statusRow}>
          <View style={[styles.statusChip, { backgroundColor: Colors.warningSoft }]}>
            <Text style={[styles.statusChipVal, { color: Colors.warning }]}>{summary?.counts?.pending || 0}</Text>
            <Text style={styles.statusChipLabel}>Pendientes</Text>
          </View>
          <View style={[styles.statusChip, { backgroundColor: Colors.successSoft }]}>
            <Text style={[styles.statusChipVal, { color: Colors.success }]}>{summary?.counts?.approved || 0}</Text>
            <Text style={styles.statusChipLabel}>Aprobados</Text>
          </View>
          <View style={[styles.statusChip, { backgroundColor: Colors.dangerSoft }]}>
            <Text style={[styles.statusChipVal, { color: Colors.danger }]}>{summary?.counts?.rejected || 0}</Text>
            <Text style={styles.statusChipLabel}>Rechazados</Text>
          </View>
        </View>
      </View>

      {/* Primary Action */}
      <TouchableOpacity style={styles.ctaBtn} onPress={onGoAddTrip}>
        <Ionicons name="camera-outline" size={22} color="#fff" />
        <Text style={styles.ctaText}>Registrar Nuevo Viaje con Comprobante</Text>
      </TouchableOpacity>

      {/* CLABE SPEI Card */}
      <View style={styles.clabeCard}>
        <View style={styles.clabeHead}>
          <Text style={styles.clabeTitle}>CLABE SPEI (18 dígitos)</Text>
          {clabeBank ? (
            <View style={styles.bankChip}>
              <Text style={styles.bankChipText}>{clabeBank}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.clabeRow}>
          <TextInput
            style={styles.clabeInput}
            value={clabeInput}
            onChangeText={(txt) => {
              const d = txt.replace(/\D/g, '').slice(0, 18);
              setClabeInput(d);
              if (d.length >= 3 && CLABE_BANKS[d.slice(0, 3)]) setClabeBank(CLABE_BANKS[d.slice(0, 3)]);
              else if (d.length < 3) setClabeBank('');
            }}
            keyboardType="number-pad"
            maxLength={18}
            placeholder="012180001234567899"
            placeholderTextColor={Colors.textMuted}
          />
          <TouchableOpacity style={styles.clabeBtn} onPress={handleSaveClabe} disabled={savingClabe}>
            <Text style={styles.clabeBtnText}>{savingClabe ? '...' : 'Guardar'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Recent Trips */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Últimos Viajes</Text>
        <TouchableOpacity onPress={onGoHistory}>
          <Text style={styles.linkText}>Ver todos</Text>
        </TouchableOpacity>
      </View>

      {recentTrips.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="car-outline" size={34} color={Colors.textMuted} />
          <Text style={styles.emptyText}>Aún no tienes viajes registrados</Text>
        </View>
      ) : (
        (() => {
          const curWeek = getCurrentWeekRange();
          let lastWeekKey = '';
          return recentTrips.map((t) => {
            const st = statusMeta(t);
            const wk = getWeekRange(t.date);
            const showHeader = wk.start !== lastWeekKey;
            lastWeekKey = wk.start;
            const weekTitle = wk.start === curWeek.start
              ? `Semana actual · ${formatShortDateES(wk.start)} — ${formatShortDateES(wk.end)}`
              : `Semana del ${formatShortDateES(wk.start)} — ${formatShortDateES(wk.end)}`;
            return (
              <View key={t.id}>
                {showHeader && (
                  <View style={styles.weekChipHeader}>
                    <Ionicons name="calendar-outline" size={13} color={Colors.accentText} />
                    <Text style={styles.weekChipTitle}>{weekTitle}</Text>
                  </View>
                )}
                <View style={styles.tripRow}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={styles.tripDate}>{formatDateES(t.date)}</Text>
                      <View style={[styles.svcBadge, t.service === 'indrive' && styles.svcBadgeIndrive]}>
                        <Text style={[styles.svcBadgeText, t.service === 'indrive' && { color: Colors.indrive }]}>{t.service === 'indrive' ? 'inDrive' : t.service.toUpperCase()}</Text>
                      </View>
                    </View>
                    <Text style={styles.tripRoute}>
                      {t.origin === 'entrance' ? '↓ Entrada' : t.origin === 'departure' ? '↑ Salida' : t.origin || '—'} · {t.destination || '—'}
                    </Text>
                    <Text style={styles.tripUploadTime}>Subido: {formatUploadDateTimeES(t.createdAt)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.tripPrice}>{formatMXN(t.reimbursedAmount)}</Text>
                    <View style={[styles.badge, { backgroundColor: st.bg }]}>
                      <Text style={[styles.badgeText, { color: st.color }]}>{st.label}</Text>
                    </View>
                  </View>
                </View>
              </View>
            );
          });
        })()
      )}

      {/* Notifications Modal */}
      <Modal visible={notifOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.clabeHead}>
              <Text style={styles.modalTitle}>Avisos y Reembolsos</Text>
              <TouchableOpacity onPress={() => setNotifOpen(false)}>
                <Ionicons name="close" size={24} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              {notifications.length === 0 ? (
                <Text style={{ color: Colors.textSecondary, paddingVertical: 20, textAlign: 'center' }}>
                  No tienes avisos todavía.
                </Text>
              ) : (
                notifications.map((n) => (
                  <View key={n.id} style={styles.notifRow}>
                    <Text style={styles.notifTitle}>{n.title}</Text>
                    <Text style={styles.notifMsg}>{n.message}</Text>
                    <Text style={styles.notifTime}>{formatUploadDateTimeES(n.createdAt)}</Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bgPrimary },
  content: { padding: 18, paddingBottom: 34 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  greeting: { color: Colors.textPrimary, fontSize: 22, fontWeight: '800' },
  sub: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  logoutBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    marginBottom: 16,
  },
  heroLabel: { color: Colors.accentText, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  heroValue: { color: Colors.textPrimary, fontSize: 32, fontWeight: '800', marginTop: 6 },
  heroSub: { color: Colors.textSecondary, fontSize: 13, marginTop: 4 },
  statusRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
  statusChip: { flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  statusChipVal: { fontSize: 18, fontWeight: '800' },
  statusChipLabel: { color: Colors.textSecondary, fontSize: 11, marginTop: 2 },
  ctaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: Colors.accent,
    borderRadius: 14,
    paddingVertical: 15,
    marginBottom: 22,
  },
  ctaText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { color: Colors.textPrimary, fontSize: 16, fontWeight: '700' },
  linkText: { color: Colors.accentText, fontSize: 13, fontWeight: '600' },
  emptyCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: 14,
    padding: 30,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
  },
  emptyText: { color: Colors.textSecondary, fontSize: 14 },
  weekChipHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: Colors.bgSecondary,
    borderLeftWidth: 3,
    borderLeftColor: Colors.accent,
    marginBottom: 8,
    marginTop: 4,
  },
  weekChipTitle: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700' },
  tripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgCard,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  tripDate: { color: Colors.textPrimary, fontWeight: '700', fontSize: 14 },
  tripRoute: { color: Colors.textSecondary, fontSize: 12, marginTop: 3 },
  tripUploadTime: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
  tripPrice: { color: Colors.textPrimary, fontWeight: '800', fontSize: 15 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, marginTop: 4 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  bellBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  clabeCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    marginBottom: 20,
  },
  clabeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  clabeTitle: { color: Colors.textPrimary, fontSize: 14, fontWeight: '700' },
  bankChip: { backgroundColor: Colors.goldSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, borderWidth: 1, borderColor: Colors.goldBorder },
  bankChipText: { color: Colors.goldText, fontSize: 11, fontWeight: '700' },
  clabeRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  clabeInput: {
    flex: 1,
    backgroundColor: Colors.bgInput,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  clabeBtn: { backgroundColor: Colors.accent, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 10 },
  clabeBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  svcBadge: { backgroundColor: Colors.bgElevated, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  svcBadgeIndrive: { backgroundColor: Colors.indriveSoft },
  svcBadgeText: { color: Colors.textSecondary, fontSize: 10, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.82)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: Colors.bgSecondary, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, borderTopWidth: 1, borderColor: Colors.borderStrong },
  modalTitle: { color: Colors.textPrimary, fontSize: 18, fontWeight: '800' },
  notifRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.border },
  notifTitle: { color: Colors.textPrimary, fontSize: 14, fontWeight: '700' },
  notifMsg: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  notifTime: { color: Colors.textMuted, fontSize: 11, marginTop: 4 },
});
