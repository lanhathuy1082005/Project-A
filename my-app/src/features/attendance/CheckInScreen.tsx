import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { getErrorMessage } from '@/api/client';
import { checkInApi, isAttendanceCode, type CheckInResult } from '@/api/attendance.api';
import { AppButton } from '@/components/ui/AppButton';
import { BackToHomeButton } from '@/components/ui/BackToHomeButton';
import { InlineNotice } from '@/components/ui/InlineNotice';
import { useCameraOwnership } from '@/components/cameraOwner';
import { screenStyles as s } from '@/features/shared/screen.styles';

// Class check-in: scan the QR the attendance kiosk shows after recognising your
// face. Separate from the item scanner; the camera exists only while this screen
// is focused and the app is in the foreground.
export default function CheckInScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [phase, setPhase] = useState<'scanning' | 'sending' | 'done' | 'failed'>('scanning');
  const [result, setResult] = useState<CheckInResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const handling = useRef(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  const wantsCamera = permission?.granted === true && isFocused && appActive && phase === 'scanning';
  const cameraVisible = useCameraOwnership(wantsCamera);

  const onScanned = useCallback(async ({ data }: BarcodeScanningResult) => {
    if (handling.current) return;
    if (!isAttendanceCode(data)) {
      setMessage('That is not a check-in code. Scan the code on the attendance kiosk.');
      return;
    }
    handling.current = true;
    setPhase('sending');
    setMessage(null);
    try {
      setResult(await checkInApi(data.trim()));
      setPhase('done');
    } catch (e) {
      setMessage(getErrorMessage(e, 'Could not check you in.'));
      setPhase('failed');
    } finally {
      handling.current = false;
    }
  }, []);

  const again = () => { setResult(null); setMessage(null); setPhase('scanning'); };

  return (
    <View style={s.screen}>
      <BackToHomeButton />
      <View style={s.content}>
        <Text style={s.title}>Check in to class</Text>
        <Text style={s.description}>
          Look at the attendance kiosk. When it shows your code, scan it here within a minute.
        </Text>

        {permission === null ? <ActivityIndicator accessibilityLabel="Checking camera permission" /> : null}
        {permission && !permission.granted ? (
          <View style={{ gap: 8 }}>
            <InlineNotice message="The camera is needed to scan the kiosk's code." tone="info" />
            <AppButton label="Allow camera" onPress={() => void requestPermission()} />
          </View>
        ) : null}

        {cameraVisible ? (
          <View style={styles.frame}>
            <CameraView
              style={styles.camera}
              active={cameraVisible}
              facing={Platform.OS === 'web' ? 'front' : 'back'}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={phase === 'scanning' ? (r) => void onScanned(r) : undefined}
            />
          </View>
        ) : null}

        {phase === 'sending' ? <ActivityIndicator accessibilityLabel="Checking in" /> : null}
        {phase === 'done' && result ? (
          <InlineNotice
            message={`Checked in to ${result.course_name} at ${new Date(result.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`}
            tone="success"
          />
        ) : null}
        {message ? <InlineNotice message={message} tone={phase === 'failed' ? 'error' : 'info'} /> : null}
        {phase === 'done' || phase === 'failed' ? (
          <AppButton label="Scan another code" onPress={again} variant="secondary" />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: 12, backgroundColor: '#111' },
  camera: { width: '100%', height: 320 },
});
