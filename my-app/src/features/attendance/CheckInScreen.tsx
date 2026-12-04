import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import QrCode from 'react-qr-code';
import { ApiError, getErrorMessage } from '@/api/client';
import {
  createCheckInPass, getCurrentCheckIn, type CheckInPass, type CurrentCheckIn,
} from '@/api/attendance.api';
import { AppButton } from '@/components/ui/AppButton';
import { PageTop } from '@/components/brand/PageTop';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { screenStyles as s } from '@/features/shared/screen.styles';
import { Brand, Radius } from '@/constants/brand';
import { labWebUrl } from '@/utils/labWeb';

const POLL_MS = 2000;

const STEPS = [
  {
    title: 'Register your face once',
    text: 'At the lab, open the face registration page, type your ID and follow the arrows (glasses off).',
    path: '/face/register',
  },
  {
    title: 'Show your code to the kiosk',
    text: 'Tap Show my code below and hold the phone up to the kiosk camera at the lab door. Check-in opens 10 minutes before your class.',
    path: '/kiosk',
  },
  {
    title: 'Face check at the kiosk',
    text: 'Take off glasses and follow the arrows. The kiosk checks it is you and records your attendance.',
    path: null,
  },
] as const;

const timeOf = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

// Class check-in: shows a personal code for the attendance kiosk to read; the kiosk
// then checks the face against this account and records attendance. While the code
// is shown, the screen polls until the kiosk has checked the person in.
export default function CheckInScreen() {
  const isFocused = useIsFocused();
  const [current, setCurrent] = useState<CurrentCheckIn | null>(null);
  const [pass, setPass] = useState<CheckInPass | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    getCurrentCheckIn()
      .then((value) => {
        setCurrent(value);
        if (value.checked_in) setPass(null);
      })
      .catch((e) => setMessage(getErrorMessage(e, 'Could not load your check-in.')));
  }, []);

  useEffect(() => {
    if (isFocused) refresh();
  }, [isFocused, refresh]);

  // While a code is on screen: count down, and poll for the kiosk's check-in.
  useEffect(() => {
    if (!pass || !isFocused) return undefined;
    const tick = () => {
      const left = Math.max(0, Math.ceil((new Date(pass.expires_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) setPass(null);
    };
    tick();
    const clock = setInterval(tick, 500);
    const poll = setInterval(refresh, POLL_MS);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [pass, isFocused, refresh]);

  const showCode = () => {
    setLoading(true);
    setMessage(null);
    createCheckInPass()
      .then(setPass)
      .catch((e) => {
        setMessage(getErrorMessage(e, 'Could not make a check-in code.'));
        if (e instanceof ApiError && e.code === 'already') refresh();
      })
      .finally(() => setLoading(false));
  };

  return (
    <View style={s.screen}>
      <PageTop />
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Check in to class</Text>

        {current?.checked_in ? (
          <InlineNotice
            message={`Checked in to ${current.course_name} at ${timeOf(current.checked_in_at)}.`}
            tone="success"
          />
        ) : null}
        {current && !current.open ? (
          <InlineNotice message="No class check-in is open for you right now." tone="info" />
        ) : null}

        {pass ? (
          <View style={styles.codeCard}>
            <Text style={styles.codeTitle}>{pass.course_name} · {pass.start_time}</Text>
            <View style={styles.qrBox}>
              <QrCode value={pass.qr} size={220} />
            </View>
            <Text style={styles.codeText}>Hold this up to the kiosk camera. Expires in {secondsLeft} s.</Text>
          </View>
        ) : null}

        {current?.open && !current.checked_in ? (
          <AppButton
            label={pass ? 'Make a new code' : 'Show my code'}
            onPress={showCode}
            disabled={loading}
          />
        ) : null}
        {loading ? <ActivityIndicator accessibilityLabel="Making a check-in code" /> : null}
        {message ? <InlineNotice message={message} tone="error" /> : null}

        <View style={styles.steps}>
          {STEPS.map((step, i) => {
            const url = step.path ? labWebUrl(step.path) : null;
            return (
              <View key={step.title} style={styles.step}>
                <View style={styles.stepNum}><Text style={styles.stepNumText}>{i + 1}</Text></View>
                <View style={styles.stepBody}>
                  <Text style={styles.stepTitle}>{step.title}</Text>
                  <Text style={styles.stepText}>{step.text}</Text>
                  {url ? <Text style={styles.stepUrl}>{url}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  codeCard: {
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: Radius.lg,
    backgroundColor: Brand.black,
  },
  codeTitle: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  qrBox: { padding: 14, borderRadius: Radius.md, backgroundColor: '#ffffff' },
  codeText: { color: '#B9B9C2', fontSize: 13, textAlign: 'center' },
  steps: {
    gap: 12,
    padding: 14,
    borderRadius: Radius.lg,
    backgroundColor: Brand.black,
  },
  step: { flexDirection: 'row', gap: 12 },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Brand.red,
  },
  stepNumText: { color: '#ffffff', fontWeight: '900' },
  stepBody: { flex: 1, gap: 2 },
  stepTitle: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  stepText: { color: '#B9B9C2', fontSize: 13 },
  stepUrl: { color: '#FF8A92', fontSize: 12, fontWeight: '700' },
});
