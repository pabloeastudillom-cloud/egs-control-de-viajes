import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MobileAPI, TripRecord } from '../config/api';
import {
  Colors,
  formatDateES,
  formatMXN,
  formatShortDateES,
  formatUploadDateTimeES,
  getCurrentWeekRange,
  getWeekRange,
} from '../theme/colors';

interface WeekGroup {
  start: string;
  end: string;
  trips: TripRecord[];
  reimb: number;
}

export function MyTripsScreen() {
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [filter, setFilter] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<TripRecord | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await MobileAPI.getTrips(filter || undefined);
      setTrips(data);
    } catch {
      // ignore offline
    } finally {
      setRefreshing(false);
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const currentWeek = getCurrentWeekRange();

  const weekGroups = useMemo<WeekGroup[]>(() => {
    const map = new Map<string, WeekGroup>();
    trips.forEach((t) => {
      const range = getWeekRange(t.date);
      if (!map.has(range.start)) {
        map.set(range.start, { start: range.start, end: range.end, trips: [], reimb: 0 });
      }
      const g = map.get(range.start)!;
      g.trips.push(t);
      if (t.status !== 'rejected') g.reimb += Number(t.reimbursedAmount || 0);
    });
    return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
  }, [trips]);

  const badgeStyle = (t: TripRecord) => {
    if (t.status === 'rejected') return { text: 'Rechazado', color: Colors.danger, bg: Colors.dangerSoft };
    if (t.status === 'approved' && t.paidAt) return { text: 'Pagado', color: Colors.accentText, bg: Colors.accentSoft };
    if (t.status === 'approved') return { text: 'Aprobado', color: Colors.success, bg: Colors.successSoft };
    return { text: 'Pendiente', color: Colors.warning, bg: Colors.warningSoft };
  };

  return (
    <View style={styles.root}>
      <View style={styles.topBar}>
        <Text style={styles.title}>Mis Viajes</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
          {[
            { key: '', label: 'Todos' },
            { key: 'pending', label: 'Pendientes' },
            { key: 'approved', label: 'Aprobados' },
            { key: 'rejected', label: 'Rechazados' },
          ].map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[styles.filterPill, filter === f.key && styles.filterPillActive]}
              onPress={() => setFilter(f.key)}
            >
              <Text style={[styles.filterText, filter === f.key && styles.filterTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={Colors.accent} />}
      >
        {weekGroups.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="document-text-outline" size={36} color={Colors.textMuted} />
            <Text style={styles.emptyText}>No hay viajes en esta categoría</Text>
          </View>
        ) : (
          weekGroups.map((group) => {
            const isCurrent = group.start === currentWeek.start;
            const heading = isCurrent
              ? `Semana actual · ${formatShortDateES(group.start)} — ${formatShortDateES(group.end)}`
              : `Semana del ${formatShortDateES(group.start)} — ${formatShortDateES(group.end)}`;
            return (
              <View key={group.start} style={styles.weekSection}>
                <View style={styles.weekHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <Ionicons name="calendar-outline" size={14} color={Colors.accentText} />
                    <Text style={styles.weekHeaderTitle} numberOfLines={1}>{heading}</Text>
                  </View>
                  <Text style={styles.weekHeaderTotal}>
                    {group.trips.length} · <Text style={{ color: Colors.accentText }}>{formatMXN(group.reimb)}</Text>
                  </Text>
                </View>

                {group.trips.map((t) => {
                  const st = badgeStyle(t);
                  return (
                    <TouchableOpacity key={t.id} style={styles.card} onPress={() => setSelected(t)}>
                      <View style={styles.cardRow}>
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={styles.cardDate}>{formatDateES(t.date)}</Text>
                            <View style={[styles.svcBadge, t.service === 'indrive' && { backgroundColor: Colors.indriveSoft }]}>
                              <Text style={[styles.svcBadgeText, t.service === 'indrive' && { color: Colors.indrive }]}>{t.service === 'indrive' ? 'inDrive' : t.service.toUpperCase()}</Text>
                            </View>
                          </View>
                          <Text style={styles.cardRoute}>
                            {t.origin === 'entrance' ? '↓ Entrada' : t.origin === 'departure' ? '↑ Salida' : t.origin || '—'} · {t.destination || '—'}
                          </Text>
                          <Text style={styles.cardUploadTime}>
                            Subido: {formatUploadDateTimeES(t.createdAt)}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={styles.cardPrice}>{formatMXN(t.reimbursedAmount)}</Text>
                          <Text style={styles.cardSubPrice}>Costo: {formatMXN(t.price)}</Text>
                        </View>
                      </View>

                      <View style={styles.cardFooter}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <View style={[styles.badge, { backgroundColor: st.bg }]}>
                            <Text style={[styles.badgeText, { color: st.color }]}>{st.text}</Text>
                          </View>
                          {t.duplicateOfId ? (
                            <View style={[styles.badge, { backgroundColor: Colors.dangerSoft }]}>
                              <Text style={[styles.badgeText, { color: Colors.danger }]}>⚠ Duplicado #{t.duplicateOfId}</Text>
                            </View>
                          ) : null}
                          {(t.policyFlags || []).map((f, i) => (
                            <View key={i} style={[styles.badge, { backgroundColor: Colors.warningSoft }]}>
                              <Text style={[styles.badgeText, { color: Colors.warning }]}>⚑ Política</Text>
                            </View>
                          ))}
                        </View>
                        {t.screenshotUrl ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Ionicons name="image-outline" size={14} color={Colors.accentText} />
                            <Text style={{ color: Colors.accentText, fontSize: 12 }}>Con evidencia</Text>
                          </View>
                        ) : null}
                      </View>

                      {t.status === 'rejected' && t.rejectionReason ? (
                        <View style={styles.rejectNote}>
                          <Text style={styles.rejectText}>Motivo: {t.rejectionReason}</Text>
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Trip Detail Modal */}
      <Modal visible={!!selected} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Detalle Viaje #{selected?.id}</Text>
              <TouchableOpacity onPress={() => setSelected(null)}>
                <Ionicons name="close" size={24} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {selected && (
              <ScrollView>
                <Text style={styles.detailLine}>Fecha: <Text style={styles.detailVal}>{formatDateES(selected.date)}</Text></Text>
                <Text style={styles.detailLine}>Subido el: <Text style={styles.detailVal}>{formatUploadDateTimeES(selected.createdAt)}</Text></Text>
                <Text style={styles.detailLine}>Servicio: <Text style={styles.detailVal}>{selected.service.toUpperCase()}</Text></Text>
                <Text style={styles.detailLine}>Costo reportado: <Text style={styles.detailVal}>{formatMXN(selected.price)}</Text></Text>
                <Text style={styles.detailLine}>Reembolso autorizado: <Text style={[styles.detailVal, { color: Colors.accentText }]}>{formatMXN(selected.reimbursedAmount)}</Text></Text>
                <Text style={styles.detailLine}>Ubicación: <Text style={styles.detailVal}>{selected.destination || '—'}</Text></Text>
                {selected.notes ? <Text style={styles.detailLine}>Notas: <Text style={styles.detailVal}>{selected.notes}</Text></Text> : null}
                {selected.paidAt ? (
                  <View style={styles.paidBox}>
                    <Text style={{ color: Colors.success, fontWeight: '700', fontSize: 13 }}>✓ Reembolso Pagado</Text>
                    <Text style={{ color: Colors.textSecondary, fontSize: 12, marginTop: 2 }}>
                      Ref: {selected.paymentReference || 'Transferencia SPEI'} · {formatUploadDateTimeES(selected.paidAt)}
                    </Text>
                  </View>
                ) : null}
                {selected.duplicateOfId ? (
                  <View style={styles.rejectNote}>
                    <Text style={styles.rejectText}>⚠ Posible duplicado del Viaje #{selected.duplicateOfId}: {selected.duplicateReason || ''}</Text>
                  </View>
                ) : null}
                {selected.screenshotUrl ? (
                  <Image source={{ uri: selected.screenshotUrl }} style={styles.modalImage} resizeMode="contain" />
                ) : (
                  <Text style={{ color: Colors.textMuted, marginTop: 12, fontSize: 13 }}>Sin evidencia adjunta</Text>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bgPrimary },
  topBar: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 10 },
  title: { color: Colors.textPrimary, fontSize: 22, fontWeight: '800' },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 8,
  },
  filterPillActive: { backgroundColor: Colors.accentSoft, borderColor: Colors.accent },
  filterText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
  filterTextActive: { color: Colors.accentText },
  list: { padding: 18, paddingTop: 6, paddingBottom: 34 },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 10 },
  emptyText: { color: Colors.textSecondary, fontSize: 14 },
  weekSection: { marginBottom: 18 },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderLeftWidth: 3,
    borderLeftColor: Colors.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  weekHeaderTitle: { color: Colors.textPrimary, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  weekHeaderTotal: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700' },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: 14,
    padding: 15,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardDate: { color: Colors.textPrimary, fontWeight: '700', fontSize: 14 },
  cardRoute: { color: Colors.textSecondary, fontSize: 12, marginTop: 3 },
  cardUploadTime: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
  cardPrice: { color: Colors.textPrimary, fontWeight: '800', fontSize: 16 },
  cardSubPrice: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  svcBadge: { backgroundColor: Colors.bgElevated, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  svcBadgeText: { color: Colors.textSecondary, fontSize: 10, fontWeight: '700' },
  paidBox: { backgroundColor: Colors.successSoft, padding: 10, borderRadius: 10, marginVertical: 8 },
  rejectNote: {
    marginTop: 10,
    backgroundColor: Colors.dangerSoft,
    padding: 8,
    borderRadius: 8,
  },
  rejectText: { color: Colors.danger, fontSize: 12 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.82)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: Colors.bgSecondary,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 22,
    maxHeight: '82%',
    borderTopWidth: 1,
    borderColor: Colors.borderStrong,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { color: Colors.textPrimary, fontSize: 18, fontWeight: '700' },
  detailLine: { color: Colors.textSecondary, fontSize: 14, marginBottom: 8 },
  detailVal: { color: Colors.textPrimary, fontWeight: '600' },
  modalImage: { width: '100%', height: 320, borderRadius: 12, marginTop: 12, backgroundColor: Colors.bgPrimary },
});
