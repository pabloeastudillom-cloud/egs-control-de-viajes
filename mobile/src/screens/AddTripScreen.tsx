import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { DuplicateCheckResult, MobileAPI, ReceiptExtraction, TripService } from '../config/api';
import { Colors, formatMXN, formatShortDateES } from '../theme/colors';

interface Props {
  onSuccess: () => void;
}

const PREFS_KEY = 'egs_worker_quick_prefs';

const SERVICE_OPTIONS: ReadonlyArray<{
  key: TripService;
  label: string;
  dotColor: string;
}> = [
  { key: 'uber', label: 'Uber', dotColor: Colors.textPrimary },
  { key: 'didi', label: 'DiDi', dotColor: Colors.didi },
  { key: 'indrive', label: 'inDrive', dotColor: Colors.indrive },
  { key: 'otro', label: 'Otro', dotColor: Colors.otro },
];

const VALID_SERVICES: ReadonlyArray<TripService> = ['uber', 'didi', 'indrive', 'otro'];

function getDateStr(daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().split('T')[0];
}

function formatServiceDisplay(s: TripService): string {
  return SERVICE_OPTIONS.find((opt) => opt.key === s)?.label ?? s;
}

export function AddTripScreen({ onSuccess }: Props) {
  const { user, reimbursementCap, locations } = useAuth();
  const priceInputRef = useRef<TextInput>(null);
  const scanRequestIdRef = useRef(0);

  const [dateMode, setDateMode] = useState<'today' | 'yesterday' | 'detected'>('today');
  const [detectedDate, setDetectedDate] = useState<string | null>(null);
  const [service, setService] = useState<TripService>('uber');
  const [price, setPrice] = useState('');
  const [origin, setOrigin] = useState<'entrance' | 'departure'>(
    new Date().getHours() < 14 ? 'entrance' : 'departure'
  );
  const [destination, setDestination] = useState(locations[0] || 'Hermosillo');
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Receipt AI/OCR + Anti-Duplicate scan state
  const [scanning, setScanning] = useState(false);
  const [duplicateInfo, setDuplicateInfo] = useState<DuplicateCheckResult | null>(null);
  const [autoFilledSummary, setAutoFilledSummary] = useState<string[]>([]);
  const [scanEngineLabel, setScanEngineLabel] = useState<string>('');
  const [scanCompleted, setScanCompleted] = useState(false);
  const [receiptFolio, setReceiptFolio] = useState<string | null>(null);
  const [ocrMeta, setOcrMeta] = useState<ReceiptExtraction | null>(null);

  // Restore agent's preferred service + city automatically for <15s uploads
  useEffect(() => {
    SecureStore.getItemAsync(PREFS_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed.service && VALID_SERVICES.includes(parsed.service)) {
          setService(parsed.service);
        }
        if (parsed.destination && locations.includes(parsed.destination)) {
          setDestination(parsed.destination);
        }
      })
      .catch(() => {});
  }, [locations]);

  const numericPrice = parseFloat(price) || 0;
  const reimbAmount = Math.min(numericPrice, reimbursementCap);
  const isCapped = numericPrice > reimbursementCap;

  const isDuplicateExact = Boolean(duplicateInfo?.isDuplicate && duplicateInfo.severity === 'exact');
  const isDuplicateProbable = Boolean(duplicateInfo?.isDuplicate && !isDuplicateExact);

  const missingFields: string[] = [];
  if (!imageUri) missingFields.push('captura del recibo');
  if (!numericPrice || numericPrice <= 0) missingFields.push('monto del viaje');
  if (!service) missingFields.push('servicio');
  if (!origin) missingFields.push('tipo de viaje');
  if (!destination) missingFields.push('ubicación');

  const canSubmit = missingFields.length === 0 && !isDuplicateExact && !scanning;

  const clearScanState = () => {
    scanRequestIdRef.current += 1;
    setScanning(false);
    setDuplicateInfo(null);
    setAutoFilledSummary([]);
    setScanEngineLabel('');
    setScanCompleted(false);
    setReceiptFolio(null);
    setOcrMeta(null);
  };

  const removeReceipt = () => {
    setImageUri(null);
    clearScanState();
    if (dateMode === 'detected') {
      setDateMode('today');
      setDetectedDate(null);
    }
  };

  const applyExtraction = (ext: ReceiptExtraction | null | undefined, geminiConfigured: boolean): string[] => {
    if (!ext) return [];
    const filled: string[] = [];

    if (ext.service && VALID_SERVICES.includes(ext.service)) {
      setService(ext.service);
      filled.push(formatServiceDisplay(ext.service));
    }

    if (ext.price !== null && ext.price !== undefined && Number(ext.price) > 0) {
      const formattedPrice = Number(ext.price).toFixed(2);
      setPrice(formattedPrice);
      filled.push(formatMXN(Number(ext.price)));
    }

    if (ext.date && /^\d{4}-\d{2}-\d{2}$/.test(ext.date)) {
      const today = getDateStr(0);
      const yesterday = getDateStr(1);
      if (ext.date === today) {
        setDateMode('today');
        setDetectedDate(null);
      } else if (ext.date === yesterday) {
        setDateMode('yesterday');
        setDetectedDate(null);
      } else {
        setDetectedDate(ext.date);
        setDateMode('detected');
      }
      filled.push(formatShortDateES(ext.date));
    }

    if (ext.destination) {
      const matchedLoc = locations.find(
        (loc) => loc.trim().toLowerCase() === ext.destination!.trim().toLowerCase()
      );
      if (matchedLoc) {
        setDestination(matchedLoc);
        filled.push(matchedLoc);
      }
    }

    if (ext.receiptFolio) {
      setReceiptFolio(ext.receiptFolio);
    }

    if (ext.engine && ext.engine !== 'none') {
      setOcrMeta(ext);
      setScanEngineLabel(ext.engine === 'gemini-flash' || geminiConfigured ? 'IA Gemini' : 'Escáner');
    } else if (geminiConfigured) {
      setScanEngineLabel('IA Gemini');
    }

    return filled;
  };

  const runReceiptAnalysis = async (asset: ImagePicker.ImagePickerAsset) => {
    const requestId = ++scanRequestIdRef.current;
    setScanning(true);
    setDuplicateInfo(null);
    setAutoFilledSummary([]);
    setScanEngineLabel('');
    setScanCompleted(false);
    setReceiptFolio(null);
    setOcrMeta(null);

    const mime =
      asset.mimeType && asset.mimeType.startsWith('image/')
        ? asset.mimeType
        : asset.uri.toLowerCase().endsWith('.png')
        ? 'image/png'
        : asset.uri.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';

    if (!asset.base64) {
      setScanning(false);
      setTimeout(() => priceInputRef.current?.focus(), 180);
      return;
    }

    const dataUrl = `data:${mime};base64,${asset.base64}`;

    try {
      const res = await MobileAPI.analyzeReceipt({
        screenshot: dataUrl,
        workerId: user?.workerId,
      });

      if (scanRequestIdRef.current !== requestId) return;

      const filled = applyExtraction(res.extraction, res.geminiConfigured);
      setAutoFilledSummary(filled);
      setDuplicateInfo(res.duplicate || null);
      setScanCompleted(true);

      const detectedPrice = res.extraction?.price && Number(res.extraction.price) > 0;
      if (!detectedPrice && !res.duplicate?.isDuplicate) {
        setTimeout(() => priceInputRef.current?.focus(), 180);
      }
    } catch {
      if (scanRequestIdRef.current !== requestId) return;
      // Non-blocking fallback: allow manual entry if scan endpoint is unreachable
      setScanning(false);
      setTimeout(() => priceInputRef.current?.focus(), 180);
    } finally {
      if (scanRequestIdRef.current === requestId) {
        setScanning(false);
      }
    }
  };

  const handlePickedAsset = (asset: ImagePicker.ImagePickerAsset) => {
    setImageUri(asset.uri);
    void runReceiptAnalysis(asset);
  };

  const pickFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permiso requerido', 'Activa el acceso a tu galería para adjuntar tu recibo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.65,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      handlePickedAsset(result.assets[0]);
    }
  };

  const captureFromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permiso requerido', 'Activa el acceso a la cámara para tomar foto del recibo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.65,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      handlePickedAsset(result.assets[0]);
    }
  };

  const resolveEffectiveDate = (): string => {
    if (dateMode === 'detected' && detectedDate) return detectedDate;
    return getDateStr(dateMode === 'yesterday' ? 1 : 0);
  };

  const handleSubmit = async () => {
    if (isDuplicateExact) {
      Alert.alert(
        'Ticket repetido bloqueado',
        duplicateInfo?.match?.reason || 'Este comprobante ya fue registrado anteriormente.'
      );
      return;
    }
    if (scanning) {
      Alert.alert('Verificando recibo', 'Espera un momento a que termine el análisis del comprobante.');
      return;
    }
    if (missingFields.length > 0) {
      Alert.alert('Faltan datos obligatorios', `Para enviar falta: ${missingFields.join(', ')}.`);
      return;
    }

    setSaving(true);
    try {
      // Save defaults for next 10-second submission
      await SecureStore.setItemAsync(
        PREFS_KEY,
        JSON.stringify({ service, destination })
      ).catch(() => {});

      await MobileAPI.createTrip({
        date: resolveEffectiveDate(),
        service,
        price: numericPrice,
        origin,
        destination,
        notes: notes.trim(),
        imageUri,
        receiptFolio,
        ocrMeta,
      });

      Alert.alert('¡Viaje enviado!', 'Tu reembolso quedó registrado para aprobación.');
      setPrice('');
      setNotes('');
      setShowNotes(false);
      setDateMode('today');
      setDetectedDate(null);
      removeReceipt();
      onSuccess();
    } catch (err: any) {
      Alert.alert('Error al guardar', err?.message || 'No se pudo enviar el viaje.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Registrar viaje</Text>
          <Text style={styles.subtitle}>
            {user?.name} · Reembolso máximo por viaje: {formatMXN(reimbursementCap)}
          </Text>
        </View>
      </View>

      {/* RECEIPT */}
      <Text style={styles.stepLabel}>COMPROBANTE *</Text>
      {imageUri ? (
        <View style={styles.attachedRow}>
          <Image source={{ uri: imageUri }} style={styles.thumb} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: Colors.success, fontWeight: '700', fontSize: 14 }}>Comprobante adjunto</Text>
            <Text style={{ color: Colors.textSecondary, fontSize: 12 }}>
              {scanning ? 'Analizando datos y duplicados...' : 'Imagen lista para envío'}
            </Text>
          </View>
          <TouchableOpacity style={styles.removeChip} onPress={removeReceipt}>
            <Ionicons name="trash-outline" size={16} color={Colors.danger} />
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.uploadButtons}>
          <TouchableOpacity style={styles.uploadBtn} onPress={pickFromGallery}>
            <Ionicons name="images-outline" size={20} color={Colors.accentText} />
            <Text style={styles.uploadBtnText}>Galería</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.uploadBtn} onPress={captureFromCamera}>
            <Ionicons name="camera-outline" size={20} color={Colors.goldText} />
            <Text style={[styles.uploadBtnText, { color: Colors.goldText }]}>Cámara</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* SCANNING / EXTRACTION / DUPLICATE BANNERS */}
      {scanning && (
        <View style={styles.scanBannerScanning}>
          <ActivityIndicator size="small" color={Colors.accentText} />
          <View style={{ flex: 1 }}>
            <Text style={styles.scanTitleInfo}>Analizando comprobante...</Text>
            <Text style={styles.scanSubInfo}>
              Detectando monto, servicio, fecha y verificando duplicados
            </Text>
          </View>
        </View>
      )}

      {!scanning && isDuplicateExact && (
        <View style={styles.scanBannerDanger}>
          <Ionicons name="ban-outline" size={22} color={Colors.danger} style={{ marginTop: 1 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.scanTitleDanger}>
              Ticket repetido detectado
              {duplicateInfo?.match?.similarity ? ` (${duplicateInfo.match.similarity}% coincidencia)` : ''}
            </Text>
            <Text style={styles.scanSubDanger}>
              {duplicateInfo?.match?.reason || 'Este comprobante ya fue registrado anteriormente.'}
            </Text>
            <Text style={styles.scanBlockNote}>
              Envío bloqueado para evitar reembolsos duplicados. Adjunta otro recibo.
            </Text>
          </View>
        </View>
      )}

      {!scanning && isDuplicateProbable && (
        <View style={styles.scanBannerWarn}>
          <Ionicons name="warning-outline" size={22} color={Colors.warning} style={{ marginTop: 1 }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.scanTitleWarn}>Posible ticket repetido</Text>
            <Text style={styles.scanSubWarn}>
              {duplicateInfo?.match?.reason || 'Muy similar a un viaje registrado previamente.'}{' '}
              Si corresponde a otro viaje, puedes enviarlo y el administrador lo verificará.
            </Text>
            {autoFilledSummary.length > 0 && (
              <Text style={styles.scanAutoSub}>
                Autocompletado: {autoFilledSummary.join(' · ')}
              </Text>
            )}
          </View>
        </View>
      )}

      {!scanning && scanCompleted && !duplicateInfo?.isDuplicate && (
        <View style={styles.scanBannerOk}>
          <Ionicons
            name={autoFilledSummary.length > 0 ? 'sparkles-outline' : 'checkmark-circle-outline'}
            size={20}
            color={Colors.success}
            style={{ marginTop: 1 }}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.scanTitleOk}>
              {autoFilledSummary.length > 0
                ? `Autocompletado${scanEngineLabel ? ` (${scanEngineLabel})` : ''}: ${autoFilledSummary.join(' · ')}`
                : 'Verificación anti-duplicados aprobada'}
            </Text>
            <Text style={styles.scanSubOk}>
              {autoFilledSummary.length > 0
                ? 'Recibo único · confirma los datos antes de enviar.'
                : 'Comprobante único · completa el monto si no se detectó automáticamente.'}
            </Text>
          </View>
        </View>
      )}

      {/* PRICE */}
      <Text style={styles.stepLabel}>MONTO (MXN) *</Text>
      <View style={styles.priceWrap}>
        <Text style={styles.currencyPrefix}>$</Text>
        <TextInput
          ref={priceInputRef}
          style={styles.priceInput}
          placeholder="0.00"
          placeholderTextColor={Colors.textMuted}
          keyboardType="decimal-pad"
          returnKeyType="done"
          value={price}
          onChangeText={setPrice}
        />
      </View>

      <View style={styles.quickAmounts}>
        {[80, 100, 120, 150].map((amt) => (
          <TouchableOpacity key={amt} style={styles.quickChip} onPress={() => setPrice(String(amt))}>
            <Text style={styles.quickChipText}>${amt}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {numericPrice > 0 && (
        <View style={[styles.previewBanner, isCapped && styles.previewBannerCapped]}>
          <Text style={styles.previewTitle}>
            {isCapped ? 'Tope aplicado' : 'Reembolso 100%'}
          </Text>
          <Text style={[styles.previewAmount, isCapped && { color: Colors.warning }]}>
            {formatMXN(reimbAmount)}
          </Text>
        </View>
      )}

      {/* SERVICE */}
      <Text style={styles.stepLabel}>SERVICIO *</Text>
      <View style={styles.serviceRow}>
        {SERVICE_OPTIONS.map((opt) => {
          const active = service === opt.key;
          const isIndriveActive = active && opt.key === 'indrive';
          return (
            <TouchableOpacity
              key={opt.key}
              style={[
                styles.serviceChip,
                active && styles.chipActive,
                isIndriveActive && styles.serviceChipIndriveActive,
              ]}
              onPress={() => setService(opt.key)}
            >
              <View style={[styles.serviceDot, { backgroundColor: opt.dotColor }]} />
              <Text
                style={[
                  styles.chipText,
                  active && styles.chipTextActive,
                  isIndriveActive && { color: Colors.indrive },
                ]}
                numberOfLines={1}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* TRIP TYPE */}
      <Text style={styles.stepLabel}>TIPO DE VIAJE *</Text>
      <View style={styles.chipRow}>
        <TouchableOpacity
          style={[styles.chip, origin === 'entrance' && styles.chipActive]}
          onPress={() => setOrigin('entrance')}
        >
          <Text style={[styles.chipText, origin === 'entrance' && styles.chipTextActive]}>↓ Entrada</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.chip, origin === 'departure' && styles.chipActive]}
          onPress={() => setOrigin('departure')}
        >
          <Text style={[styles.chipText, origin === 'departure' && styles.chipTextActive]}>↑ Salida</Text>
        </TouchableOpacity>
      </View>

      {/* LOCATION */}
      <Text style={styles.stepLabel}>UBICACIÓN *</Text>
      <View style={styles.chipRow}>
        {locations.map((loc) => (
          <TouchableOpacity
            key={loc}
            style={[styles.chip, destination === loc && styles.chipActive]}
            onPress={() => setDestination(loc)}
          >
            <Text style={[styles.chipText, destination === loc && styles.chipTextActive]}>{loc}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* DATE */}
      <Text style={styles.stepLabel}>FECHA DEL VIAJE *</Text>
      <View style={styles.chipRow}>
        <TouchableOpacity
          style={[styles.chip, dateMode === 'today' && styles.chipActive]}
          onPress={() => setDateMode('today')}
        >
          <Text style={[styles.chipText, dateMode === 'today' && styles.chipTextActive]}>Hoy</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.chip, dateMode === 'yesterday' && styles.chipActive]}
          onPress={() => setDateMode('yesterday')}
        >
          <Text style={[styles.chipText, dateMode === 'yesterday' && styles.chipTextActive]}>Ayer</Text>
        </TouchableOpacity>
        {detectedDate && (
          <TouchableOpacity
            style={[styles.chip, dateMode === 'detected' && styles.chipActiveGold]}
            onPress={() => setDateMode('detected')}
          >
            <Text
              style={[styles.chipText, dateMode === 'detected' && styles.chipTextActiveGold]}
              numberOfLines={1}
            >
              {formatShortDateES(detectedDate)}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Optional collapsible note */}
      <TouchableOpacity style={styles.noteToggle} onPress={() => setShowNotes(!showNotes)}>
        <Text style={styles.noteToggleText}>
          {showNotes ? '− Ocultar nota' : '+ Agregar nota (opcional)'}
        </Text>
      </TouchableOpacity>

      {showNotes && (
        <TextInput
          style={styles.noteInput}
          value={notes}
          onChangeText={setNotes}
          placeholder="Ej: Tarifa dinámica por lluvia..."
          placeholderTextColor={Colors.textMuted}
        />
      )}

      {!isDuplicateExact && missingFields.length > 0 && (
        <View style={styles.checklistBox}>
          <Ionicons name="alert-circle-outline" size={16} color={Colors.warning} />
          <Text style={styles.checklistText}>
            Falta completar: {missingFields.join(', ')}
          </Text>
        </View>
      )}

      <TouchableOpacity
        style={[
          styles.submitBtn,
          isDuplicateExact && styles.submitBtnBlocked,
          (!canSubmit || saving) && styles.submitBtnDisabled,
        ]}
        onPress={handleSubmit}
        disabled={!canSubmit || saving}
      >
        {saving ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.submitText}>
            {isDuplicateExact ? 'Envío bloqueado (duplicado)' : scanning ? 'Analizando recibo...' : 'Enviar viaje'}
          </Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bgPrimary },
  content: { padding: 18, paddingBottom: 34 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  title: { color: Colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
  stepLabel: {
    color: Colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 4,
  },
  uploadButtons: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  uploadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.bgCard,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 15,
  },
  uploadBtnText: { color: Colors.accentText, fontWeight: '700', fontSize: 14 },
  attachedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.successSoft,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  thumb: { width: 48, height: 48, borderRadius: 8 },
  removeChip: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanBannerScanning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.accentSoft,
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.35)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  scanTitleInfo: { color: Colors.accentText, fontSize: 13, fontWeight: '700' },
  scanSubInfo: { color: Colors.textSecondary, fontSize: 11.5, marginTop: 2 },
  scanBannerDanger: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1.5,
    borderColor: Colors.danger,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  scanTitleDanger: { color: Colors.danger, fontSize: 13.5, fontWeight: '800' },
  scanSubDanger: { color: Colors.textPrimary, fontSize: 12, marginTop: 3, lineHeight: 17 },
  scanBlockNote: { color: Colors.danger, fontSize: 11.5, fontWeight: '700', marginTop: 5 },
  scanBannerWarn: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.warningSoft,
    borderWidth: 1.5,
    borderColor: Colors.warning,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  scanTitleWarn: { color: Colors.warning, fontSize: 13.5, fontWeight: '800' },
  scanSubWarn: { color: Colors.textPrimary, fontSize: 12, marginTop: 3, lineHeight: 17 },
  scanAutoSub: { color: Colors.goldText, fontSize: 11.5, fontWeight: '600', marginTop: 5 },
  scanBannerOk: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.successSoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  scanTitleOk: { color: Colors.success, fontSize: 13, fontWeight: '700' },
  scanSubOk: { color: Colors.textSecondary, fontSize: 11.5, marginTop: 2 },
  priceWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgInput,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  currencyPrefix: { color: Colors.textMuted, fontSize: 24, fontWeight: '800', marginRight: 6 },
  priceInput: { flex: 1, color: Colors.textPrimary, fontSize: 26, fontWeight: '800', paddingVertical: 12 },
  quickAmounts: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  quickChip: {
    flex: 1,
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 99,
    paddingVertical: 7,
    alignItems: 'center',
  },
  quickChipText: { color: Colors.textSecondary, fontWeight: '700', fontSize: 13 },
  previewBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.accentSoft,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 14,
  },
  previewBannerCapped: { backgroundColor: Colors.warningSoft },
  previewTitle: { color: Colors.textPrimary, fontWeight: '700', fontSize: 13 },
  previewAmount: { color: Colors.accentText, fontSize: 18, fontWeight: '800' },
  serviceRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  serviceChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  serviceChipIndriveActive: {
    backgroundColor: Colors.indriveSoft,
    borderColor: Colors.indrive,
  },
  serviceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chipRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  chip: {
    flex: 1,
    backgroundColor: Colors.bgCard,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  chipActive: { backgroundColor: Colors.accentSoft, borderColor: Colors.accent },
  chipActiveGold: { backgroundColor: Colors.goldSoft, borderColor: Colors.gold },
  chipText: { color: Colors.textSecondary, fontWeight: '600', fontSize: 13 },
  chipTextActive: { color: Colors.accentText },
  chipTextActiveGold: { color: Colors.goldText },
  noteToggle: { paddingVertical: 8, marginBottom: 8 },
  noteToggleText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
  noteInput: {
    backgroundColor: Colors.bgInput,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Colors.textPrimary,
    fontSize: 14,
    marginBottom: 12,
  },
  checklistBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.warningSoft,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.35)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  checklistText: { color: Colors.warning, fontSize: 12, fontWeight: '600', flex: 1 },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.accent,
    borderRadius: 12,
    paddingVertical: 15,
    marginTop: 4,
  },
  submitBtnBlocked: { backgroundColor: Colors.danger },
  submitBtnDisabled: { opacity: 0.42 },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
