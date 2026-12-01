import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, Header, IconButton, type IconName } from '@/components/ui';
import { HandDetector } from '@/components/HandDetector';
import { Alert } from '@/lib/alert';
import { setGestureShareEnabled, useGestureShare } from '@/lib/gestureShare';
import { useGestureDiagnostics } from '@/lib/gestureDiagnostics';
import { signOut as logOut } from '@/lib/api';
import { colors, radius } from '@/lib/theme';
import { useAuth } from '@/providers/AuthProvider';

export default function SettingsScreen() {
  const { profile, session } = useAuth();
  const { enabled: gestureShareEnabled } = useGestureShare();
  const diag = useGestureDiagnostics();

  const signOut = () =>
    Alert.alert('Log out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => logOut() },
    ]);

  const soon = () => Alert.alert('Coming soon', 'This setting arrives in the next update.');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Settings" left={<IconButton name="chevron-back" onPress={() => router.back()} />} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <Pressable onPress={() => router.push('/edit-profile')} style={styles.card}>
          <Avatar uri={profile?.avatar_url} size={56} ring />
          <View style={{ flex: 1 }}>
            <Text style={styles.cardName}>{profile?.display_name || profile?.username}</Text>
            <Text style={styles.cardMeta}>@{profile?.username} · {session?.user.email}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>

        <Section title="Account">
          <Row icon="person-outline" label="Edit profile" onPress={() => router.push('/edit-profile')} />
          <Row icon="shield-outline" label="Privacy" value="Public" onPress={soon} />
          <Row icon="lock-closed-outline" label="Security" onPress={soon} />
          <Row icon="ban-outline" label="Blocked accounts" onPress={() => router.push('/blocked')} />
        </Section>

        <Section title="Experience">
          <Row icon="notifications-outline" label="Notifications" onPress={soon} />
          <Row icon="options-outline" label="Content preferences" onPress={soon} />
          <Row icon="moon-outline" label="Appearance" value="Dark" onPress={soon} />
          <View style={styles.row}>
            <View style={styles.rowIcon}>
              <Ionicons name="hand-left-outline" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>Gesture share</Text>
              <Text style={styles.rowSub}>Close your hand on a video, open it in a chat</Text>
            </View>
            <Switch
              value={gestureShareEnabled}
              onValueChange={setGestureShareEnabled}
              trackColor={{ false: colors.surfaceAlt, true: colors.primary }}
              thumbColor={gestureShareEnabled ? colors.lime : colors.textMuted}
            />
          </View>
          <View style={styles.diagBox}>
            <Text style={styles.diagTitle}>Hand tracker status</Text>
            <DiagRow label="Plugin" value={diag.plugin} />
            <DiagRow label="Camera permission" value={diag.permission} />
            <DiagRow label="Camera" value={diag.camera} />
            <DiagRow label="Last hand seen" value={diag.lastHand} />
            <DiagRow label="Frames processed" value={String(diag.frames)} />
            {diag.lastError ? <DiagRow label="Error" value={diag.lastError} /> : null}
            <Text style={styles.diagHint}>
              Open a video, show your open hand, then make a fist — watch “Last hand seen” change.
            </Text>
            <CameraTestBox />
          </View>
        </Section>

        <Section title="Support and about">
          <Row icon="help-circle-outline" label="Help center" onPress={soon} />
          <Row icon="flag-outline" label="Report a problem" onPress={soon} />
          <Row icon="information-circle-outline" label="About VYBE" value={`v${Constants.expoConfig?.version ?? '1.0.0'}`} />
        </Section>

        <Pressable onPress={signOut} style={[styles.row, { marginTop: 24 }]}>
          <View style={[styles.rowIcon, { backgroundColor: 'rgba(255,77,109,0.12)' }]}>
            <Ionicons name="log-out-outline" size={18} color={colors.danger} />
          </View>
          <Text style={[styles.rowLabel, { color: colors.danger }]}>Log out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={styles.section}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}

function Row({ icon, label, value, onPress }: { icon: IconName; label: string; value?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={styles.rowLabel}>{label}</Text>
      {value && <Text style={styles.rowValue}>{value}</Text>}
      {onPress && <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />}
    </Pressable>
  );
}

function DiagRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.diagRow}>
      <Text style={styles.diagLabel}>{label}</Text>
      <Text style={styles.diagValue}>{value}</Text>
    </View>
  );
}

/**
 * Camera test, independent of the video screen.
 *
 * The feed only runs the camera on the active video while the feed is
 * focused, so a "Frames processed: 0" in Settings alone cannot say whether
 * the plugin/camera/model is broken or the feed wiring is. This box runs
 * the same front camera + frame processor right here in Settings
 * (isActive forced on, no video screen, no focus, no gesture switch), with
 * a live preview and the per-step counters underneath:
 * - Frames seen 0 → the worklet never runs / the camera never starts.
 * - Frames seen grows, Frames processed 0 → frames arrive but the plugin
 *   call fails (see Error).
 * - Hands found / States found grow → detection works; the problem is the
 *   feed wiring, not the tracker.
 */
function CameraTestBox() {
  const [testing, setTesting] = useState(false);
  const diag = useGestureDiagnostics();
  return (
    <View style={styles.testBox}>
      <Pressable onPress={() => setTesting((t) => !t)} style={styles.testBtn}>
        <Ionicons name={testing ? 'stop-circle-outline' : 'camera-outline'} size={16} color={colors.limeText} />
        <Text style={styles.testBtnText}>{testing ? 'Stop test' : 'Test camera'}</Text>
      </Pressable>
      {testing ? (
        <>
          <View style={styles.testPreview}>
            <HandDetector active onState={() => {}} preview />
          </View>
          <DiagRow label="Camera" value={diag.camera} />
          <DiagRow label="Frames seen" value={String(diag.framesSeen)} />
          <DiagRow label="Frames processed" value={String(diag.frames)} />
          <DiagRow label="Hands found" value={String(diag.handsFound)} />
          <DiagRow label="States found" value={String(diag.statesFound)} />
          <DiagRow label="Last hand seen" value={diag.lastHand} />
          {diag.lastError ? <DiagRow label="Error" value={diag.lastError} /> : null}
          <Text style={styles.diagHint}>Show your open hand to the front camera, then make a fist.</Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 5 },
  cardName: { color: colors.text, fontSize: 17, fontWeight: '700' },
  cardMeta: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  section: { color: colors.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '500' },
  rowSub: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  rowValue: { color: colors.textMuted, fontSize: 14 },
  diagBox: { marginTop: 12, padding: 14, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  diagTitle: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: 8 },
  diagRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  diagLabel: { color: colors.textMuted, fontSize: 13 },
  diagValue: { color: colors.text, fontSize: 13, fontWeight: '600' },
  diagHint: { color: colors.textMuted, fontSize: 12, marginTop: 8 },
  testBox: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.lime,
    borderRadius: radius.pill,
    paddingVertical: 9,
  },
  testBtnText: { color: colors.limeText, fontSize: 14, fontWeight: '800' },
  testPreview: { marginTop: 10, marginBottom: 6 },
});
