import { colors } from '@frog/core';
import { useRef } from 'react';
import { Platform, ScrollView, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { Icon } from './Icon';
import { openPopover, type Box, type MenuItem, type MenuOptions } from './overlay';
import { Press } from './Press';
import { T } from './Text';

type Choice = Exclude<MenuItem, 'divider' | { heading: string }>;

function Row({ item, onChoose }: { item: Choice; onChoose: (item: Choice) => void }) {
  const color = item.danger ? colors.record : colors.ink;
  const choice = item.checked !== undefined;
  return (
    <Press
      // Phones do not know this role, and React Native does not list it.
      role={choice && Platform.OS === 'web' ? ('menuitemradio' as 'menuitem') : 'menuitem'}
      aria-checked={choice ? item.checked : undefined}
      disabled={item.disabled}
      onPress={() => onChoose(item)}
      hover={{ backgroundColor: '#f0f5ec' }}
      style={{ minHeight: 42, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, flexDirection: 'row', alignItems: 'center', gap: 11 }}>
      {item.icon ? <Icon name={item.icon} size={20} color={color} /> : null}
      {/* Not `flex: 1`, which counts as no width at all when a phone works out how wide the menu has to be. */}
      <View style={{ flexGrow: 1, flexShrink: 1 }}>
        <T color={color} bold={item.checked === true} selectable={false}>
          {item.label}
        </T>
        {item.detail ? (
          <T size={13} color={colors.muted} selectable={false}>
            {item.detail}
          </T>
        ) : null}
      </View>
      {item.line ? <View style={{ width: 58, height: Math.min(item.line, 24), borderRadius: 12, backgroundColor: colors.ink }} /> : null}
      {item.hint ? (
        <T size={13} color={colors.muted} selectable={false}>
          {item.hint}
        </T>
      ) : null}
      {choice ? <View style={{ width: 20 }}>{item.checked ? <Icon name="check" size={20} color={colors.primary} /> : null}</View> : null}
    </Press>
  );
}

export function Menu({ items, close, near }: { items: MenuItem[]; close: () => void; near?: number }) {
  const list = useRef<ScrollViewInstance>(null);
  // Long menus, such as the hours of a day, open where the chosen one is.
  const at = useRef<number | null>(items.length > 9 ? null : 0);
  const chosen = useRef(false);
  const choose = (item: Choice) => {
    // A second press can come before the menu is gone, and must not delete or add something twice.
    if (chosen.current) return;
    chosen.current = true;
    close();
    item.run();
  };
  return (
    <ScrollView ref={list} role="menu" bounces={false} contentContainerStyle={{ padding: 6 }} keyboardShouldPersistTaps="handled">
      {items.map((item, i) =>
        item === 'divider' ? (
          <View key={i} style={{ height: 1, marginVertical: 6, marginHorizontal: 8, backgroundColor: '#e3e9e1' }} />
        ) : 'heading' in item ? (
          <View key={i} style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 }}>
            <T bold size={13} color={colors.muted}>
              {item.heading}
            </T>
          </View>
        ) : (
          <View
            key={i}
            onLayout={(e) => {
              if (!(near === undefined ? item.checked : i === near) || at.current !== null) return;
              at.current = e.nativeEvent.layout.y;
              list.current?.scrollTo({ y: Math.max(0, at.current - 90), animated: false });
            }}>
            <Row item={item} onChoose={choose} />
          </View>
        ),
      )}
    </ScrollView>
  );
}

export function openMenu(anchor: ViewInstance | Box, items: (MenuItem | false | null | undefined)[], { near, ...options }: MenuOptions = {}): void {
  const shown = items.filter((i): i is MenuItem => Boolean(i));
  openPopover(anchor, (close) => <Menu items={shown} close={close} near={near} />, options);
}
