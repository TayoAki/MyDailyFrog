import { colors, timeAgo } from '@frog/core';
import { ScrollView, View } from 'react-native';
import { useLibrary } from '@/data/library';
import { openPage } from '@/lib/open';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

/** Messages about schedules that ran and notebooks that were shared. */
export function News({ close }: { close: () => void }) {
  const list = useLibrary((s) => s.notifications);
  return (
    <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ padding: 8 }}>
      <View style={{ padding: 10 }}>
        <T heading={2} font="serif" bold size={22}>
          News from Pip
        </T>
      </View>
      {list.length ? null : (
        <T color={colors.muted} line={23} style={{ padding: 10 }}>
          Nothing yet. When a scheduled task is done or somebody shares a notebook with you, it shows up here.
        </T>
      )}
      {list.map((n) => (
        <Press
          key={n.id}
          disabled={!n.notebookId}
          onPress={() => {
            close();
            if (n.notebookId) openPage(n.notebookId, n.pageId);
          }}
          hover={{ backgroundColor: '#f0f5ec' }}
          style={{ padding: 10, borderRadius: 10, gap: 3, opacity: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {n.read ? null : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.record }} />}
            <T bold numberOfLines={1} style={{ flex: 1 }}>
              {n.title}
            </T>
            <T size={13} color={colors.muted}>
              {timeAgo(n.createdAt)}
            </T>
          </View>
          {n.body ? (
            <T size={15} line={21} color={colors.muted}>
              {n.body}
            </T>
          ) : null}
        </Press>
      ))}
    </ScrollView>
  );
}
