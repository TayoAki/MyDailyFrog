import { colors, PAGE_W, template as findTemplate, TEMPLATE_CATEGORIES, templatePrims, TEMPLATES, type Prim, type Template, type TemplateCategory } from '@frog/core';
import { memo, useMemo, useState } from 'react';
import { FlatList, Platform, ScrollView, View } from 'react-native';
import { Prims } from '@/draw/Prims';
import { useLayout } from '@/lib/layout';
import { Button, IconButton } from '@/ui/Button';
import { openDialog } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { Svg } from '@/ui/tags';
import { T } from '@/ui/Text';

const NO_IMAGES = () => null;

/** Hairlines would vanish in a small sample, so nothing is drawn thinner than `least`. */
function thicker(prims: Prim[], least: number): Prim[] {
  return prims.map((p) => {
    if (p.t === 'group') return { ...p, children: thicker(p.children, least) };
    if (p.t === 'ellipse' && p.fill && p.rx < least) return { ...p, rx: least, ry: least };
    if (!('sw' in p) || !p.sw) return p;
    // Dots are very short dashes with round ends.
    const enough = p.t === 'path' && p.dash && p.dash[0]! < 0.1 ? least * 1.7 : least;
    return p.sw < enough ? { ...p, sw: enough } : p;
  });
}

/** A piece of the paper, close enough to see its pattern. */
export const TemplateSample = memo(function TemplateSample({ id, width, height }: { id: string; width: number; height: number }) {
  const span = PAGE_W * findTemplate(id).sample;
  const prims = useMemo(() => thicker(templatePrims(id), (span / width) * 1.05), [id, span, width]);
  return (
    <Svg width={width} height={height} viewBox={`${(PAGE_W - span) / 2} 0 ${span} ${(span * height) / width}`}>
      <Prims prims={prims} image={NO_IMAGES} />
    </Svg>
  );
});

const Tile = memo(function Tile({ t, on, width, onPick }: { t: Template; on: boolean; width: number; onPick: (id: string) => void }) {
  const height = Math.round(width * 0.55);
  return (
    <Press role="radio" aria-checked={on} aria-label={t.name} onPress={() => onPick(t.id)} style={{ width }}>
      <View style={{ width, height, borderRadius: 8, borderWidth: on ? 2 : 1, borderColor: on ? colors.primary : colors.border, backgroundColor: colors.white, overflow: 'hidden', alignItems: 'center' }}>
        <TemplateSample id={t.id} width={width - 2} height={height - 2} />
      </View>
      <T size={16} line={24} bold={on} numberOfLines={2} selectable={false} style={{ marginTop: 6 }}>
        {t.name}
      </T>
    </Press>
  );
});

function Templates({ value, action, onDone, close }: { value: string; action: (name: string) => string; onDone: (id: string) => void; close: () => void }) {
  const { compact, width, height } = useLayout();
  const [category, setCategory] = useState<TemplateCategory | null>(null);
  const [picked, setPicked] = useState(value);
  const list = category ? TEMPLATES.filter((t) => t.category === category) : TEMPLATES;
  const side = compact ? 22 : 41;
  const room = (compact ? Math.min(width, 616) : 616) - side * 2;
  const columns = compact && room < 420 ? 2 : 3;
  const gap = compact ? 16 : 26;
  const tile = Math.floor((room - gap * (columns - 1)) / columns);
  const finish = (id: string) => {
    close();
    onDone(id);
  };
  return (
    <View style={{ width: compact ? '100%' : 616, height: compact ? height * 0.86 : Math.min(650, height - 48) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: side, paddingRight: compact ? 14 : 26, paddingTop: compact ? 18 : 40 }}>
        <T heading={2} font="serif" bold size={compact ? 27 : 34} line={compact ? 34 : 42} style={{ flex: 1 }}>
          Page templates
        </T>
        <IconButton icon="close" tip="Close" onPress={close} />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: compact ? 8 : 16 }} contentContainerStyle={{ paddingHorizontal: side - 10, gap: 4 }} role="tablist">
        {[null, ...TEMPLATE_CATEGORIES].map((c) => (
          <Press key={c ?? 'all'} role="tab" aria-selected={category === c} onPress={() => setCategory(c)} hover={{ backgroundColor: '#eef4e9' }} style={{ height: 36, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center', backgroundColor: category === c ? colors.mint : 'transparent' }}>
            <T bold size={16} selectable={false}>
              {c ?? `All (${TEMPLATES.length})`}
            </T>
          </Press>
        ))}
      </ScrollView>
      <FlatList
        key={`${category} ${columns}`}
        data={list}
        extraData={picked}
        keyExtractor={(t) => t.id}
        numColumns={columns}
        renderItem={({ item }) => <Tile t={item} on={item.id === picked} width={tile} onPick={setPicked} />}
        // Rows. All samples at once would keep a phone busy for a while before anything is there.
        initialNumToRender={4}
        maxToRenderPerBatch={2}
        windowSize={Platform.OS === 'web' ? 21 : 5}
        style={{ flex: 1, marginTop: 14 }}
        role="radiogroup"
        aria-label="Page templates"
        columnWrapperStyle={{ gap, paddingHorizontal: side }}
        contentContainerStyle={{ gap: 14, paddingTop: 4, paddingBottom: 16 }}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 14, paddingHorizontal: compact ? side : 45, paddingTop: 14, paddingBottom: compact ? 18 : 29, borderTopWidth: 1, borderColor: '#eef1ec' }}>
        <Button label="Cancel" onPress={close} />
        <Button kind="primary" label={action(findTemplate(picked).name.toLowerCase())} onPress={() => finish(picked)} style={{ minWidth: 192, flexShrink: 1 }} />
      </View>
    </View>
  );
}

export function chooseTemplate(value: string, onDone: (id: string) => void, action = (name: string) => `Use ${name}`): void {
  openDialog((close) => <Templates value={value} action={action} onDone={onDone} close={close} />);
}
