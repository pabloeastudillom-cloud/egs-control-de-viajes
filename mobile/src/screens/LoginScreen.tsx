import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { getApiUrl, MobileAPI, setApiUrl } from '../config/api';
import { Colors } from '../theme/colors';

export function LoginScreen() {
  const { loginUnified, completeRecoveryLogin } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Account recovery modal
  const [recoveryModal, setRecoveryModal] = useState(false);
  const [recoveryTab, setRecoveryTab] = useState<'request' | 'verify'>('request');
  const [recIdentifier, setRecIdentifier] = useState('');
  const [recNote, setRecNote] = useState('');
  const [recCode, setRecCode] = useState('');
  const [recNewPass, setRecNewPass] = useState('');
  const [recLoading, setRecLoading] = useState(false);

  // Server URL config modal
  const [serverModal, setServerModal] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [testingUrl, setTestingUrl] = useState(false);

  useEffect(() => {
    getApiUrl().then(setServerUrl);
  }, []);

  const handleSubmit = async () => {
    setError('');
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      setError('Ingresa tu número de cuenta y contraseña.');
      return;
    }

    setSubmitting(true);
    try {
      await loginUnified(cleanId, password);
    } catch (err: any) {
      setError(err?.message || 'No se pudo conectar con el servidor. Verifica la URL del backend.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoveryRequest = async () => {
    if (recIdentifier.trim().length < 2) {
      Alert.alert('Dato requerido', 'Ingresa tu nombre completo o tu número de cuenta.');
      return;
    }
    setRecLoading(true);
    try {
      const res = await MobileAPI.requestRecovery(recIdentifier.trim(), recNote.trim());
      Alert.alert('Solicitud enviada', res.message);
      setRecIdentifier('');
      setRecNote('');
      setRecoveryTab('verify');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'No se pudo enviar la solicitud.');
    } finally {
      setRecLoading(false);
    }
  };

  const handleRecoveryVerify = async () => {
    if (recCode.replace(/[^0-9]/g, '').length !== 6) {
      Alert.alert('Código inválido', 'Ingresa el código temporal de 6 dígitos.');
      return;
    }
    if (recNewPass.trim().length < 6) {
      Alert.alert('Contraseña corta', 'Tu nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }
    setRecLoading(true);
    try {
      const u = await completeRecoveryLogin(recCode.trim(), recNewPass.trim());
      setRecoveryModal(false);
      Alert.alert('Acceso recuperado', `Tu nueva contraseña se guardó. Tu cuenta es: ${u.workerId}`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Código inválido o expirado.');
    } finally {
      setRecLoading(false);
    }
  };

  const handleSaveServer = async () => {
    if (!serverUrl.trim().startsWith('http')) {
      Alert.alert('URL inválida', 'La URL debe empezar con http:// o https://');
      return;
    }
    setTestingUrl(true);
    try {
      const ok = await MobileAPI.healthCheck(serverUrl.trim());
      await setApiUrl(serverUrl.trim());
      if (ok) {
        Alert.alert('Conexión exitosa', 'Servidor EGS detectado y guardado correctamente.');
        setServerModal(false);
      } else {
        Alert.alert('Guardado con advertencia', 'Se guardó la URL, pero el servidor no respondió.');
      }
    } catch {
      await setApiUrl(serverUrl.trim());
      Alert.alert(
        'Sin respuesta',
        'No se pudo contactar ese servidor ahora. Asegúrate de estar en la misma red Wi-Fi y usar la IP local de tu PC (ej. http://192.168.1.X:4000).'
      );
    } finally {
      setTestingUrl(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.serverPill} onPress={() => setServerModal(true)}>
          <Ionicons name="server-outline" size={14} color={Colors.goldText} />
          <Text style={styles.serverPillText} numberOfLines={1}>
            Servidor: {serverUrl || 'Configurar'}
          </Text>
          <Ionicons name="settings-outline" size={14} color={Colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.card}>
          {/* Executive Midnight Sapphire + Gold Header */}
          <View style={styles.cardHeader}>
            <View style={styles.headerGlow} pointerEvents="none" />
            <View style={styles.brandBadge}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.brandLogo}
                resizeMode="cover"
              />
            </View>
            <View style={styles.kickerPill}>
              <View style={styles.kickerDot} />
              <Text style={styles.kickerText}>EGS · MOVILIDAD CORPORATIVA</Text>
            </View>
            <Text style={styles.title}>EGS — Control de Viajes</Text>
            <Text style={styles.subtitle}>Portal de Comprobación de Viajes y Reembolsos</Text>
          </View>

          <View style={styles.cardBody}>
            <Text style={styles.label}>Número de cuenta</Text>
            <View style={styles.inputRow}>
              <Ionicons name="person-outline" size={18} color={Colors.textMuted} style={styles.inputIcon} />
              <TextInput
                style={styles.inputField}
                placeholder="Ej: EMP-001"
                placeholderTextColor={Colors.textMuted}
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="next"
                value={identifier}
                onChangeText={(val) => {
                  setIdentifier(val);
                  if (error) setError('');
                }}
              />
            </View>

            <Text style={styles.label}>Contraseña</Text>
            <View style={styles.passRow}>
              <View style={[styles.inputRow, { flex: 1, marginBottom: 0 }]}>
                <Ionicons name="lock-closed-outline" size={18} color={Colors.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Ingresa tu contraseña"
                  placeholderTextColor={Colors.textMuted}
                  secureTextEntry={!showPass}
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                  value={password}
                  onChangeText={(val) => {
                    setPassword(val);
                    if (error) setError('');
                  }}
                />
              </View>
              <TouchableOpacity
                style={styles.eyeBtn}
                onPress={() => setShowPass(!showPass)}
                accessibilityLabel="Mostrar contraseña"
              >
                <Ionicons
                  name={showPass ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={Colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <View style={styles.smartHintRow}>
              <Ionicons name="sparkles-outline" size={13} color={Colors.goldText} />
              <Text style={styles.smartHintText}>
                Acceso unificado · detecta Colaborador o Administrador automáticamente
              </Text>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={17} color={Colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.submitText}>Iniciar Sesión</Text>
                  <Ionicons name="arrow-forward-outline" size={18} color="#fff" />
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.helpLink}
              onPress={() => {
                setRecoveryTab('request');
                setRecoveryModal(true);
              }}
            >
              <Text style={styles.helpLinkText}>¿Olvidaste tu número de cuenta o contraseña?</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.footerText}>EGS Control de Viajes · Plataforma Corporativa</Text>
      </ScrollView>

      {/* Secure Account Recovery Modal */}
      <Modal visible={recoveryModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Recuperar Acceso</Text>
            <View style={styles.recoverySwitch}>
              <TouchableOpacity
                style={[styles.recoveryTab, recoveryTab === 'request' && styles.recoveryTabActive]}
                onPress={() => setRecoveryTab('request')}
              >
                <Text style={[styles.recoveryTabText, recoveryTab === 'request' && styles.recoveryTabTextActive]}>
                  Solicitar código
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.recoveryTab, recoveryTab === 'verify' && styles.recoveryTabActive]}
                onPress={() => setRecoveryTab('verify')}
              >
                <Text style={[styles.recoveryTabText, recoveryTab === 'verify' && styles.recoveryTabTextActive]}>
                  Tengo un código
                </Text>
              </TouchableOpacity>
            </View>

            {recoveryTab === 'request' ? (
              <>
                <Text style={styles.modalDesc}>
                  Escribe tu nombre completo o número de cuenta. El administrador validará tu identidad y te dará un código de 6 dígitos (válido 15 min).
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Nombre completo o cuenta (Ej: Carlos López)"
                  placeholderTextColor={Colors.textMuted}
                  value={recIdentifier}
                  onChangeText={setRecIdentifier}
                />
                <TextInput
                  style={styles.modalInput}
                  placeholder="Sede o turno (opcional)"
                  placeholderTextColor={Colors.textMuted}
                  value={recNote}
                  onChangeText={setRecNote}
                />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setRecoveryModal(false)}>
                    <Text style={styles.secondaryBtnText}>Cancelar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitBtn, { flex: 1, marginTop: 0 }]}
                    onPress={handleRecoveryRequest}
                    disabled={recLoading}
                  >
                    {recLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Enviar</Text>}
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.modalDesc}>
                  Ingresa el código de 6 dígitos del administrador y crea tu nueva contraseña personal.
                </Text>
                <TextInput
                  style={[styles.modalInput, { textAlign: 'center', fontSize: 20, fontWeight: '800', letterSpacing: 4 }]}
                  placeholder="482-910"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={7}
                  value={recCode}
                  onChangeText={setRecCode}
                />
                <TextInput
                  style={styles.modalInput}
                  placeholder="Nueva contraseña (mín. 6 caracteres)"
                  placeholderTextColor={Colors.textMuted}
                  secureTextEntry
                  value={recNewPass}
                  onChangeText={setRecNewPass}
                />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setRecoveryModal(false)}>
                    <Text style={styles.secondaryBtnText}>Cancelar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.submitBtn, { flex: 1, marginTop: 0 }]}
                    onPress={handleRecoveryVerify}
                    disabled={recLoading}
                  >
                    {recLoading ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Restablecer</Text>}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Server Config Modal */}
      <Modal visible={serverModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Configurar Servidor API</Text>
            <Text style={styles.modalDesc}>
              Si pruebas desde tu teléfono físico con Expo Go, ingresa la IP Wi-Fi de tu computadora (ej. http://192.168.1.50:4000).
            </Text>
            <TextInput
              style={styles.modalInput}
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="http://192.168.1.50:4000"
              placeholderTextColor={Colors.textMuted}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => setServerModal(false)}
              >
                <Text style={styles.secondaryBtnText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.submitBtn, { flex: 1, marginTop: 0 }]}
                onPress={handleSaveServer}
                disabled={testingUrl}
              >
                {testingUrl ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.submitText}>Probar y Guardar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bgPrimary },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  serverPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 8,
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
    marginBottom: 18,
    maxWidth: '100%',
  },
  serverPillText: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  card: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    overflow: 'hidden',
  },
  cardHeader: {
    backgroundColor: Colors.bgCard,
    paddingTop: 26,
    paddingBottom: 20,
    paddingHorizontal: 22,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: Colors.goldBorder,
    overflow: 'hidden',
  },
  headerGlow: {
    position: 'absolute',
    top: -60,
    width: 240,
    height: 120,
    borderRadius: 120,
    backgroundColor: Colors.accentSoft,
  },
  brandBadge: {
    width: 62,
    height: 62,
    borderRadius: 18,
    padding: 5,
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1.5,
    borderColor: Colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  brandLogo: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
  },
  kickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.goldSoft,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    marginBottom: 10,
  },
  kickerDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.gold,
  },
  kickerText: {
    color: Colors.goldText,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  title: { color: Colors.textPrimary, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: Colors.textSecondary, fontSize: 13, textAlign: 'center', marginTop: 4 },
  cardBody: { padding: 22 },
  label: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: 6, letterSpacing: 0.3 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgInput,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 11,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  inputIcon: { marginRight: 8 },
  inputField: {
    flex: 1,
    paddingVertical: 12,
    color: Colors.textPrimary,
    fontSize: 15,
  },
  passRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  eyeBtn: {
    width: 46,
    height: 46,
    borderRadius: 11,
    backgroundColor: Colors.bgElevated,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smartHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 14,
  },
  smartHintText: { color: Colors.textMuted, fontSize: 11.5, flex: 1 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.dangerSoft,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.38)',
    padding: 11,
    borderRadius: 10,
    marginBottom: 14,
  },
  errorText: { color: Colors.danger, fontSize: 13, fontWeight: '600', flex: 1 },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.accent,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 2,
  },
  submitText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    backgroundColor: Colors.bgElevated,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryBtnText: { color: Colors.textPrimary, fontWeight: '600', fontSize: 14 },
  helpLink: { marginTop: 16, paddingVertical: 6, alignItems: 'center' },
  helpLinkText: { color: Colors.goldText, fontSize: 13, fontWeight: '600' },
  footerText: { color: Colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 20 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.82)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 18,
    padding: 22,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  modalTitle: { color: Colors.textPrimary, fontSize: 18, fontWeight: '700', marginBottom: 10 },
  modalDesc: { color: Colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 16 },
  modalInput: {
    backgroundColor: Colors.bgInput,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: Colors.textPrimary,
    fontSize: 15,
    marginBottom: 14,
  },
  recoverySwitch: {
    flexDirection: 'row',
    backgroundColor: Colors.bgPrimary,
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  recoveryTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 9,
  },
  recoveryTabActive: { backgroundColor: Colors.accent },
  recoveryTabText: { color: Colors.textSecondary, fontWeight: '600', fontSize: 13 },
  recoveryTabTextActive: { color: '#ffffff' },
});
