import { colors } from '@frog/core';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useInsets } from '@/lib/insets';
import { useLayout } from '@/lib/layout';
import { openPlan, openShelf } from '@/lib/open';
import { useFoot } from '@/ui/foot';
import { Icon, type IconName } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

/** The two places somebody can be in, apart from a notebook. */
export type At = 'shelf' | 'planner';
const PLACES = [
  { at: 'shelf', label: 'Shelf', icon: 'book', go: openShelf },
  { at: 'planner', label: 'Planner', icon: 'calendar', go: () => openPlan() },
] as const;

/** The bar above the shelf and the planner. `alone` leaves all of it to what is inside, such as a search field. */
export function TopBar({ at, alone, children }: { at: At; alone?: boolean; children: ReactNode }) {
  const { width, size, compact } = useLayout();
  const insets = useInsets();
  // The name is seven times as wide as high. It has to fit next to the buttons, and a search field takes what is left.
  const name = compact ? Math.min(23, (width - 190) / 7) : Math.min(34, width / 29);
  const edge = Math.min(1, width / 1440);
  return (
    <View style={{ backgroundColor: colors.white, paddingTop: insets.top, borderBottomWidth: 1, borderColor: '#f0f1ea', zIndex: 1 }}>
      <View style={{ height: compact ? 64 : 83, flexDirection: 'row', alignItems: 'center', gap: compact ? 8 : 19, paddingLeft: compact ? 20 + insets.left : 66 * edge, paddingRight: compact ? 16 + insets.right : 72 * edge }}>
        {alone ? null : (
          <T font="serif" bold size={name} numberOfLines={1} selectable={false} style={{ flexGrow: size === 'wide' ? 0 : 1, flexShrink: compact ? 1 : 0 }}>
            My Daily Frog
          </T>
        )}
        {size === 'wide' ? (
          <View role="tablist" style={{ flexDirection: 'row', flexGrow: 1, alignSelf: 'stretch', gap: 4, marginLeft: 16 }}>
            {PLACES.map((p) => (
              <Press key={p.at} role="tab" aria-selected={at === p.at} onPress={() => at !== p.at && p.go()} hover={at === p.at ? null : { opacity: 0.65 }} style={{ justifyContent: 'center', paddingHorizontal: 13 }}>
                <T bold={at === p.at} size={18} selectable={false}>
                  {p.label}
                </T>
                {at === p.at ? <View style={{ position: 'absolute', left: 13, right: 13, bottom: -1, height: 4, borderRadius: 2, backgroundColor: colors.primary }} /> : null}
              </Press>
            ))}
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );
}

/** So much is left free at the end of a list, so that a `Notice` does not lie on the last row. */
export const LIST_END = 84;

/**
 * Something to know while going on, such as "You are offline". It comes and goes at any moment, so it lies on the lower edge
 * of a list. Further up it would push the list down, away from the finger that is about to press something.
 */
export function Notice({ icon, children }: { icon: IconName; children: string }) {
  const { size } = useLayout();
  const insets = useInsets();
  const [height, setHeight] = useState(0);
  useFoot(height);
  return (
    <View role="status" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: size === 'wide' ? insets.bottom : 0, backgroundColor: '#fff4d6', borderTopWidth: 1, borderColor: '#f0e2b8' }}>
      <View
        onLayout={(e) => setHeight(Math.ceil(e.nativeEvent.layout.height))}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 10, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }}>
        <Icon name={icon} size={20} />
        <T size={15} line={21} style={{ flexShrink: 1 }}>
          {children}
        </T>
      </View>
    </View>
  );
}

/** The same two places at the lower edge, where there is no room for them above. */
export function BottomNav({ at }: { at: At }) {
  const { size } = useLayout();
  const insets = useInsets();
  useFoot(size === 'wide' ? 0 : 57);
  if (size === 'wide') return null;
  return (
    <View role="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, backgroundColor: colors.white, borderTopWidth: 1, borderColor: '#e6ebe4', paddingBottom: insets.bottom, paddingHorizontal: 12 }}>
      {PLACES.map((p) => (
        <Press key={p.at} role="tab" aria-selected={at === p.at} onPress={() => at !== p.at && p.go()} style={{ flex: 1, maxWidth: 220, height: 56, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingHorizontal: 18, borderRadius: 19, backgroundColor: at === p.at ? colors.mint : 'transparent' }}>
            <Icon name={p.icon} size={20} color={at === p.at ? colors.ink : colors.muted} />
            <T bold size={15} color={at === p.at ? colors.ink : colors.muted} selectable={false}>
              {p.label}
            </T>
          </View>
        </Press>
      ))}
    </View>
  );
}
