import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { LoginScreen } from './src/screens/LoginScreen';
import { WorkerDashboardScreen } from './src/screens/WorkerDashboardScreen';
import { AddTripScreen } from './src/screens/AddTripScreen';
import { MyTripsScreen } from './src/screens/MyTripsScreen';
import { AdminApprovalsScreen } from './src/screens/AdminApprovalsScreen';
import { WelcomeSplash } from './src/components/WelcomeSplash';
import { Colors } from './src/theme/colors';

function MainApp() {
  const { user, loading } = useAuth();
  // Land workers directly on Express Trip Upload (10-15 sec flow)
  const [workerTab, setWorkerTab] = useState<'add' | 'dashboard' | 'history'>('add');
  const [adminTab, setAdminTab] = useState<'approvals' | 'history'>('approvals');
  const [showSplash, setShowSplash] = useState(false);
  const prevUserId = useRef<number | null>(null);

  useEffect(() => {
    if (user && prevUserId.current !== user.id) {
      setShowSplash(true);
      prevUserId.current = user.id;
    } else if (!user) {
      prevUserId.current = null;
      setShowSplash(false);
    }
  }, [user]);

  if (loading) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  if (user.role === 'admin') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={{ flex: 1 }}>
          {adminTab === 'approvals' ? <AdminApprovalsScreen /> : <MyTripsScreen />}
        </View>
        <View style={styles.tabBar}>
          <TouchableOpacity style={styles.tabItem} onPress={() => setAdminTab('approvals')}>
            <Ionicons
              name={adminTab === 'approvals' ? 'checkmark-circle' : 'checkmark-circle-outline'}
              size={22}
              color={adminTab === 'approvals' ? Colors.accentText : Colors.textMuted}
            />
            <Text style={[styles.tabLabel, adminTab === 'approvals' && styles.tabLabelActive]}>
              Aprobaciones
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.tabItem} onPress={() => setAdminTab('history')}>
            <Ionicons
              name={adminTab === 'history' ? 'list' : 'list-outline'}
              size={22}
              color={adminTab === 'history' ? Colors.accentText : Colors.textMuted}
            />
            <Text style={[styles.tabLabel, adminTab === 'history' && styles.tabLabelActive]}>
              Todos los Viajes
            </Text>
          </TouchableOpacity>
        </View>
        {showSplash && (
          <WelcomeSplash role="admin" name={user.name} onFinish={() => setShowSplash(false)} />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={{ flex: 1 }}>
        {workerTab === 'dashboard' && (
          <WorkerDashboardScreen
            onGoAddTrip={() => setWorkerTab('add')}
            onGoHistory={() => setWorkerTab('history')}
          />
        )}
        {workerTab === 'add' && (
          <AddTripScreen onSuccess={() => setWorkerTab('history')} />
        )}
        {workerTab === 'history' && <MyTripsScreen />}
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity style={styles.tabItem} onPress={() => setWorkerTab('add')}>
          <Ionicons
            name={workerTab === 'add' ? 'add-circle' : 'add-circle-outline'}
            size={24}
            color={workerTab === 'add' ? Colors.accentText : Colors.textMuted}
          />
          <Text style={[styles.tabLabel, workerTab === 'add' && styles.tabLabelActive]}>Subir Viaje</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tabItem} onPress={() => setWorkerTab('dashboard')}>
          <Ionicons
            name={workerTab === 'dashboard' ? 'grid' : 'grid-outline'}
            size={21}
            color={workerTab === 'dashboard' ? Colors.accentText : Colors.textMuted}
          />
          <Text style={[styles.tabLabel, workerTab === 'dashboard' && styles.tabLabelActive]}>Resumen</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tabItem} onPress={() => setWorkerTab('history')}>
          <Ionicons
            name={workerTab === 'history' ? 'receipt' : 'receipt-outline'}
            size={21}
            color={workerTab === 'history' ? Colors.accentText : Colors.textMuted}
          />
          <Text style={[styles.tabLabel, workerTab === 'history' && styles.tabLabelActive]}>Mis Viajes</Text>
        </TouchableOpacity>
      </View>
      {showSplash && (
        <WelcomeSplash role="worker" name={user.name} onFinish={() => setShowSplash(false)} />
      )}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" backgroundColor={Colors.bgPrimary} />
        <MainApp />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bgPrimary },
  loader: { flex: 1, backgroundColor: Colors.bgPrimary, alignItems: 'center', justifyContent: 'center' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: Colors.bgSecondary,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingVertical: 8,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabLabel: { color: Colors.textMuted, fontSize: 11, fontWeight: '600' },
  tabLabelActive: { color: Colors.accentText },
});
