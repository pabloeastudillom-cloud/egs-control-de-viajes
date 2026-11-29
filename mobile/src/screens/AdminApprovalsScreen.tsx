import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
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
import { MobileAPI, TripRecord } from '../config/api';
import { Colors, formatDateES, formatMXN, formatUploadDateTimeES } from '../theme/colors';

export function AdminApprovalsScreen() {
  const { logout } = useAuth();
  const [tab, setTab] = useState<'pending' | 'unpaid'>('pending');
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [rejectingTrip, setRejectingTrip] = useState<TripRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('Captura ilegible o fuera de política');
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [list, sum] = await Promise.all([
        MobileAPI.getTrips(tab === 'pending' ? 'pending' : 'approved'),
        MobileAPI.getSummary(),
      ]);
      setTrips(tab === 'pending' ? list : list.filter((t) => !t.paidAt));
      setSummary(sum);
    } catch {
      // silent
    } finally {
      setRefreshing(false);
    }
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  const handleApprove = async (id: number) => {
    try {
      await MobileAPI.updateTripStatus(id, 'approved');
      load();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo aprobar');
    }
  };

  const handleBulkApprove = () => {
    if (!trips.length) return;
    Alert.alert(
      'Aprobar todos',
      `¿Aprobar ${trips.length} viaje(s) pendientes?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Aprobar todos',
          onPress: async () => {
            try {
              const res = await MobileAPI.bulkApproveTrips(trips.map((t) => t.id));
              Alert.alert('Aprobación en lote', `${res.approvedCount} viaje(s) aprobados (${formatMXN(res.totalReimbursed)}).`);
              load();
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'No se pudo aprobar en lote');
            }
          },
        },
      ]
    );
  };

  const handleMarkPaid = async (id: number) => {
    try {
      await MobileAPI.markTripsPaid([id], 'Transferencia SPEI');
      Alert.alert('Pago registrado', 'El colaborador recibió una notificación de reembolso pagado.');
      load();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo marcar como pagado');
    }
  };

  const confirmReject = async () => {
    if (!rejectingTrip) return;
    try {
      await MobileAPI.updateTripStatus(rejectingTrip.id, 'rejected', rejectReason.trim());
      setRejectingTrip(null);
      load();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo rechazar');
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
          <Text style={styles.title}>Panel de Aprobaciones</Text>
          <Text style={styles.sub}>Administrador EGS · Revisión rápida</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <Ionicons name="log-out-outline" size={20} color={Colors.danger} />
        </TouchableOpacity>
      </View>

      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>PENDIENTES</Text>
          <Text style={[styles.kpiValue, { color: Colors.warning }]}>{summary?.counts?.pending || 0}</Text>
        </View>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>REEMB. SEMANA</Text>
          <Text style={styles.kpiValue}>{formatMXN(summary?.totals?.reimbursedWeek || 0)}</Text>
        </View>
      </View>

      <View style={styles.tabRow}>
        <TouchableOpacity style={[styles.tabPill, tab === 'pending' && styles.tabPillActive]} onPress={() => setTab('pending')}>
          <Text style={[styles.tabText, tab === 'pending' && styles.tabTextActive]}>Pendientes</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tabPill, tab === 'unpaid' && styles.tabPillActive]} onPress={() => setTab('unpaid')}>
          <Text style={[styles.tabText, tab === 'unpaid' && styles.tabTextActive]}>Por Pagar</Text>
        </TouchableOpacity>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Text style={styles.sectionTitle}>
          {tab === 'pending' ? `Solicitudes Pendientes (${trips.length})` : `Aprobados por Pagar (${trips.length})`}
        </Text>
        {tab === 'pending' && trips.length > 1 ? (
          <TouchableOpacity style={styles.bulkBtn} onPress={handleBulkApprove}>
            <Text style={styles.bulkBtnText}>Aprobar todos ({trips.length})</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {trips.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="checkmark-done-circle-outline" size={40} color={Colors.success} />
          <Text style={styles.emptyTitle}>Todo al día</Text>
          <Text style={styles.emptyText}>{tab === 'pending' ? 'No hay viajes pendientes por autorizar.' : 'No hay reembolsos aprobados pendientes de pago.'}</Text>
        </View>
      ) : (
        trips.map((t) => (
          <View key={t.id} style={styles.card}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.workerName}>{t.workerName}</Text>
                <Text style={styles.workerMeta}>
                  {t.workerId} · {formatDateES(t.date)} · {t.service === 'indrive' ? 'inDrive' : t.service.toUpperCase()}
                </Text>
                <Text style={styles.workerMeta}>
                  {t.origin === 'entrance' ? '↓ Entrada' : t.origin === 'departure' ? '↑ Salida' : t.origin || '—'} · {t.destination || '—'}
                </Text>
                <Text style={styles.uploadMeta}>Subido: {formatUploadDateTimeES(t.createdAt)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.reimbVal}>{formatMXN(t.reimbursedAmount)}</Text>
                <Text style={styles.costVal}>Costo: {formatMXN(t.price)}</Text>
              </View>
            </View>

            {t.duplicateOfId ? (
              <View style={styles.dupAlert}>
                <Text style={styles.dupAlertText}>⚠ Posible duplicado del Viaje #{t.duplicateOfId}{t.duplicateReason ? ` · ${t.duplicateReason}` : ''}</Text>
              </View>
            ) : null}
            {(t.policyFlags || []).map((f, i) => (
              <View key={i} style={styles.policyAlert}>
                <Text style={styles.policyAlertText}>⚑ {f.message}</Text>
              </View>
            ))}

            {t.notes ? <Text style={styles.notes}>"{t.notes}"</Text> : null}

            {t.screenshotUrl ? (
              <TouchableOpacity style={styles.receiptBtn} onPress={() => setPreviewImg(t.screenshotUrl)}>
                <Ionicons name="image-outline" size={16} color={Colors.accentText} />
                <Text style={styles.receiptBtnText}>Ver evidencia adjunta</Text>
              </TouchableOpacity>
            ) : null}

            {tab === 'pending' ? (
              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.rejectBtn]}
                  onPress={() => {
                    setRejectReason('Captura ilegible o fuera de política');
                    setRejectingTrip(t);
                  }}
                >
                  <Ionicons name="close-circle-outline" size={18} color={Colors.danger} />
                  <Text style={[styles.actionText, { color: Colors.danger }]}>Rechazar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, styles.approveBtn]}
                  onPress={() => handleApprove(t.id)}
                >
                  <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                  <Text style={[styles.actionText, { color: '#fff' }]}>Aprobar</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: Colors.accent }]}
                  onPress={() => handleMarkPaid(t.id)}
                >
                  <Ionicons name="cash-outline" size={18} color="#fff" />
                  <Text style={[styles.actionText, { color: '#fff' }]}>Marcar Pagado (SPEI)</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))
      )}

      {/* Reject Reason Modal */}
      <Modal visible={!!rejectingTrip} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Rechazar Viaje #{rejectingTrip?.id}</Text>
            <Text style={styles.modalDesc}>Escribe el motivo que verá {rejectingTrip?.workerName}:</Text>
            <TextInput
              style={styles.input}
              value={rejectReason}
              onChangeText={setRejectReason}
              multiline
              placeholder="Motivo del rechazo..."
              placeholderTextColor={Colors.textMuted}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: Colors.bgElevated }]} onPress={() => setRejectingTrip(null)}>
                <Text style={{ color: Colors.textPrimary, fontWeight: '600' }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, { backgroundColor: Colors.danger }]} onPress={confirmReject}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Confirmar Rechazo</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Receipt Preview Modal */}
      <Modal visible={!!previewImg} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <TouchableOpacity style={styles.closePreview} onPress={() => setPreviewImg(null)}>
            <Ionicons name="close-circle" size={34} color="#fff" />
          </TouchableOpacity>
          {previewImg && <Image source={{ uri: previewImg }} style={styles.fullImg} resizeMode="contain" />}
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bgPrimary },
  content: { padding: 18, paddingBottom: 34 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  title: { color: Colors.textPrimary, fontSize: 22, fontWeight: '800' },
  sub: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  logoutBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiRow: { flexDirection: 'row', gap: 12, marginBottom: 22 },
  kpiCard: {
    flex: 1,
    backgroundColor: Colors.bgCard,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  kpiLabel: { color: Colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.7 },
  kpiValue: { color: Colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: 6 },
  sectionTitle: { color: Colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 12 },
  emptyCard: {
    backgroundColor: Colors.bgCard,
    borderRadius: 16,
    padding: 34,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emptyTitle: { color: Colors.textPrimary, fontSize: 17, fontWeight: '700', marginTop: 10 },
  emptyText: { color: Colors.textSecondary, fontSize: 13, marginTop: 4 },
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  workerName: { color: Colors.textPrimary, fontSize: 16, fontWeight: '700' },
  workerMeta: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
  uploadMeta: { color: Colors.textMuted, fontSize: 11, marginTop: 3 },
  reimbVal: { color: Colors.accentText, fontSize: 18, fontWeight: '800' },
  costVal: { color: Colors.textMuted, fontSize: 11, marginTop: 2 },
  notes: { color: Colors.textSecondary, fontStyle: 'italic', fontSize: 13, marginTop: 10 },
  receiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: Colors.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    marginTop: 12,
  },
  receiptBtnText: { color: Colors.accentText, fontWeight: '600', fontSize: 12 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 10,
  },
  rejectBtn: { backgroundColor: Colors.dangerSoft, borderWidth: 1, borderColor: 'rgba(239,68,68,0.3)' },
  approveBtn: { backgroundColor: Colors.success },
  actionText: { fontWeight: '700', fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2,6,23,0.85)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: Colors.bgSecondary, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: Colors.borderStrong },
  modalTitle: { color: Colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: 6 },
  modalDesc: { color: Colors.textSecondary, fontSize: 13, marginBottom: 12 },
  input: {
    backgroundColor: Colors.bgInput,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    padding: 12,
    color: Colors.textPrimary,
    minHeight: 74,
    textAlignVertical: 'top',
    marginBottom: 14,
  },
  closePreview: { position: 'absolute', top: 44, right: 20, zIndex: 10 },
  fullImg: { width: '100%', height: '80%' },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  tabPill: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: Colors.bgCard, borderWidth: 1, borderColor: Colors.border, alignItems: 'center' },
  tabPillActive: { backgroundColor: Colors.accentSoft, borderColor: Colors.accent },
  tabText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: Colors.accentText },
  bulkBtn: { backgroundColor: Colors.success, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99 },
  bulkBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  dupAlert: { marginTop: 10, backgroundColor: Colors.dangerSoft, borderRadius: 8, padding: 8 },
  dupAlertText: { color: Colors.danger, fontSize: 12, fontWeight: '600' },
  policyAlert: { marginTop: 6, backgroundColor: Colors.warningSoft, borderRadius: 8, padding: 7 },
  policyAlertText: { color: Colors.warning, fontSize: 11, fontWeight: '600' },
});
