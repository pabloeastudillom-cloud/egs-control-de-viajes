import React, { useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet, Text, TouchableWithoutFeedback, View } from 'react-native';
import { Colors } from '../theme/colors';

interface Props {
  role: 'admin' | 'worker';
  name: string;
  onFinish: () => void;
}

/**
 * Executive Midnight Sapphire + Champagne Gold welcome splash shown on login.
 */
export function WelcomeSplash({ role, name, onFinish }: Props) {
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.88)).current;
  const ringScale = useRef(new Animated.Value(0.85)).current;
  const ringOpacity = useRef(new Animated.Value(0.65)).current;
  const barWidth = useRef(new Animated.Value(0)).current;

  const isAdmin = role === 'admin';
  const roleAccent = isAdmin ? Colors.accentText : Colors.success;
  const roleSoft = isAdmin ? Colors.accentSoft : Colors.successSoft;
  const roleBorder = isAdmin ? 'rgba(96, 165, 250, 0.42)' : 'rgba(16, 185, 129, 0.42)';

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 7, tension: 80, useNativeDriver: true }),
      Animated.timing(ringScale, { toValue: 1.38, duration: 950, useNativeDriver: true }),
      Animated.timing(ringOpacity, { toValue: 0, duration: 950, useNativeDriver: true }),
      Animated.timing(barWidth, { toValue: 1, duration: 1000, useNativeDriver: false }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }).start(() => {
        onFinish();
      });
    }, 1100);

    return () => clearTimeout(timer);
  }, [barWidth, fade, onFinish, ringOpacity, ringScale, scale]);

  const progressInterpolated = barWidth.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <TouchableWithoutFeedback onPress={onFinish}>
      <Animated.View style={[styles.overlay, { opacity: fade }]}>
        <View style={styles.ambientSapphire} pointerEvents="none" />
        <View style={styles.ambientGold} pointerEvents="none" />

        <Animated.View style={[styles.inner, { transform: [{ scale }] }]}>
          <Text style={styles.kicker}>EGS · MOVILIDAD CORPORATIVA</Text>

          <View style={styles.logoStage}>
            <Animated.View
              style={[
                styles.ring,
                {
                  borderColor: Colors.gold,
                  opacity: ringOpacity,
                  transform: [{ scale: ringScale }],
                },
              ]}
            />
            <View style={styles.logoFrame}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.logoImg}
                resizeMode="cover"
              />
            </View>
          </View>

          <View style={[styles.rolePill, { backgroundColor: roleSoft, borderColor: roleBorder }]}>
            <View style={[styles.roleDot, { backgroundColor: Colors.gold }]} />
            <Text style={[styles.roleText, { color: roleAccent }]}>
              {isAdmin ? 'PANEL ADMINISTRATIVO · EGS' : 'PORTAL DEL AGENTE · EGS'}
            </Text>
          </View>

          <Text style={styles.title}>
            {isAdmin ? 'Bienvenido, Administrador' : `Bienvenido, ${name}`}
          </Text>
          <Text style={styles.subtitle}>Control de viajes y reembolsos</Text>

          <View style={styles.goldRule} />

          <View style={styles.track}>
            <Animated.View
              style={[
                styles.fill,
                { backgroundColor: isAdmin ? Colors.gold : Colors.accent, width: progressInterpolated },
              ]}
            />
          </View>
        </Animated.View>
      </Animated.View>
    </TouchableWithoutFeedback>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Colors.bgPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    padding: 24,
    overflow: 'hidden',
  },
  ambientSapphire: {
    position: 'absolute',
    width: 340,
    height: 340,
    borderRadius: 170,
    backgroundColor: Colors.accentSoft,
    top: '20%',
    opacity: 0.75,
  },
  ambientGold: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: Colors.goldSoft,
    bottom: '22%',
    opacity: 0.55,
  },
  inner: {
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(12, 20, 36, 0.88)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.goldBorder,
    paddingVertical: 30,
    paddingHorizontal: 24,
  },
  kicker: {
    color: Colors.goldText,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 18,
  },
  logoStage: {
    width: 116,
    height: 116,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  ring: {
    position: 'absolute',
    width: 116,
    height: 116,
    borderRadius: 32,
    borderWidth: 1.5,
  },
  logoFrame: {
    width: 96,
    height: 96,
    borderRadius: 24,
    padding: 8,
    backgroundColor: Colors.bgCard,
    borderWidth: 1.5,
    borderColor: Colors.goldBorder,
    overflow: 'hidden',
  },
  logoImg: {
    width: '100%',
    height: '100%',
    borderRadius: 16,
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    marginBottom: 14,
  },
  roleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  roleText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    color: Colors.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    color: Colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 18,
  },
  goldRule: {
    width: 48,
    height: 2,
    borderRadius: 99,
    backgroundColor: Colors.goldBorder,
    marginBottom: 16,
  },
  track: {
    width: 180,
    height: 4,
    borderRadius: 99,
    backgroundColor: Colors.bgElevated,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 99,
  },
});
