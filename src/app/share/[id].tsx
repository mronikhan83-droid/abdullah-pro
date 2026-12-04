import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Button, type IconName } from '@/components/ui';
import { fetchShareTargets, fetchVideo, shareVideoTo } from '@/lib/api';
import { colors, radius } from '@/lib/theme';
import type { FeedVideo, Profile } from '@/lib/types';

type Target = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;

export default function ShareSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [video, setVideo] = useState<FeedVideo | null>(null);
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetchVideo(id).then(setVideo).catch(() => {});
    fetchShareTargets().then(setTargets).catch(() => setTargets([]));
  }, [id]);

  const toggle = (uid: string) => {
    Haptics.selectionAsync().catch(() => {});
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const send = async () => {
    setSending(true);
    // Send to everyone selected; one failure (e.g. a block) shouldn't stop the rest.
    await Promise.allSettled([...selected].map((uid) => shareVideoTo(uid, id, note.trim() || undefined)));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    router.back();
  };

  const systemShare = () => {
    if (!video) return;
    Share.share({ message: `Watch @${video.username} on VYBE: ${video.caption}\n${video.video_url}` }).catch(() => {});
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface, paddingTop: 20, paddingBottom: insets.bottom + 12 }}>
      <Text style={styles.title}>Send to</Text>

      {/* What is being shared (ঝ): a small thumbnail + caption, so the sheet
          never feels detached from the video it came from. */}
      {video ? (
        <View style={styles.preview}>
          {video.thumbnail_url ? (
            <Image
              source={video.thumbnail_url}
              style={styles.previewThumb}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : null}
          <View style={{ flex: 1 }}>
            <Text style={styles.previewUser}>@{video.username}</Text>
            {!!video.caption && (
              <Text style={styles.previewCaption} numberOfLines={1}>
                {video.caption}
              </Text>
            )}
          </View>
        </View>
      ) : null}

      {!targets ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 32 }} />
      ) : targets.length === 0 ? (
        <Text style={styles.empty}>Follow people to send them videos.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.people}>
          {targets.map((t) => {
            const on = selected.has(t.id);
            return (
              <Pressable key={t.id} onPress={() => toggle(t.id)} style={styles.person}>
                <View>
                  <Avatar uri={t.avatar_url} size={60} />
                  {on && (
                    <View style={styles.check}>
                      <Ionicons name="checkmark" size={14} color={colors.limeText} />
                    </View>
                  )}
                </View>
                <Text style={[styles.personName, on && { color: colors.text }]} numberOfLines={1}>
                  {t.display_name || t.username}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {selected.size > 0 ? (
        <View style={styles.sendRow}>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Add a message…"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.primary}
            style={styles.note}
          />
          <Button title={`Send${selected.size > 1 ? ` (${selected.size})` : ''}`} onPress={send} loading={sending} />
        </View>
      ) : (
        <View style={styles.actions}>
          <Action icon="share-outline" label="More apps" onPress={systemShare} />
          <Action icon="chatbubbles-outline" label="New chat" onPress={() => router.replace('/messages/new')} />
        </View>
      )}
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.action, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}>
      <View style={styles.actionIcon}>
        <Ionicons name={icon} size={26} color={colors.text} />
      </View>
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: 16, fontWeight: '700', textAlign: 'center', marginBottom: 12 },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 16,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.lg,
    padding: 8,
  },
  previewThumb: { width: 48, height: 64, borderRadius: 8, backgroundColor: colors.border },
  previewUser: { color: colors.text, fontSize: 14, fontWeight: '700' },
  previewCaption: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  empty: { color: colors.textMuted, textAlign: 'center', marginVertical: 28 },
  people: { paddingHorizontal: 16, gap: 16, paddingBottom: 8 },
  person: { width: 68, alignItems: 'center', gap: 6 },
  personName: { color: colors.textMuted, fontSize: 12 },
  check: { position: 'absolute', right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.lime, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.surface },
  sendRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 16, alignItems: 'center' },
  note: { flex: 1, height: 52, backgroundColor: colors.surfaceAlt, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, color: colors.text, fontSize: 15 },
  actions: { flexDirection: 'row', gap: 16, paddingHorizontal: 16, marginTop: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 18 },
  action: { alignItems: 'center', gap: 8, width: 68 },
  // TikTok-style action grid (ঝ): big 64 px circles with the label below,
  // the same column rhythm as the people row above.
  actionIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: colors.text, fontSize: 12, fontWeight: '600' },
});
