import { colors, pageName, type Page, type PageElement } from '@frog/core';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, View, type ViewInstance } from 'react-native';
import { useBook } from '@/data/useNotebook';
import { imagesOf } from '@/draw/images';
import { PageThumb } from '@/draw/PageThumb';
import type { ImageSource } from '@/draw/Prims';
import { useSettled } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { Button, IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { openDialog } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import type { Editor } from './editor';
import { openAddPage, openPageMenu } from './pages';
import { usePage } from './useEditor';

const NONE: PageElement[] = [];

/** One page, small. It catches up a moment after something was drawn, so the pen never waits for it. */
const PageCard = memo(function PageCard({ editor, page, index, on, width, height, image, onOpen }: { editor: Editor; page: Page; index: number; on: boolean; width: number; height: number; image: ImageSource; onOpen: (page: Page) => void }) {
  const elements = useSettled(useBook(editor.notebook, (s) => s.elements[page.id]) ?? NONE, 700);
  const [over, setOver] = useState(false);
  const more = useRef<ViewInstance>(null);
  const menu = () => more.current && openPageMenu(editor, more.current, page);
  const name = page.title ? `${String(index + 1).padStart(2, '0')} ${page.title}` : pageName(page, index);
  return (
    <View onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} style={{ width: width + 10 }}>
      <Press
        aria-label={name}
        aria-current={on ? 'page' : undefined}
        onPress={() => onOpen(page)}
        onLongPress={menu}
        style={{ borderWidth: 1, borderColor: on ? colors.primary : 'transparent', borderRadius: 11, padding: 4 }}>
        <View style={{ width, height, borderWidth: 1, borderColor: on ? colors.primary : '#ccd3cb', borderRadius: 7, overflow: 'hidden' }}>
          <PageThumb template={page.template} elements={elements} width={width - 2} height={height - 2} image={image} />
        </View>
      </Press>
      <T size={14} line={22} numberOfLines={1} selectable={false} style={{ marginTop: 5, marginBottom: 4, paddingLeft: 6 }}>
        {name}
      </T>
      <IconButton
        ref={more}
        icon="more"
        tip={`Options for ${name}`}
        size={30}
        iconSize={18}
        aria-haspopup="menu"
        onPress={menu}
        style={{ position: 'absolute', right: 9, top: 9, borderRadius: 9, backgroundColor: 'rgba(255, 255, 255, 0.92)', opacity: on || over ? 1 : 0 }}
      />
    </View>
  );
});

const PITCH = 187;

/** The pages, next to the open one. */
export function Rail({ editor, inset }: { editor: Editor; inset: number }) {
  const pages = useBook(editor.notebook, (s) => s.pages);
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const current = usePage(editor)?.id;
  const image = useMemo(() => imagesOf(editor.notebook.remote), [editor]);
  const list = useRef<FlatList<Page>>(null);
  const plus = useRef<ViewInstance>(null);
  const [room, setRoom] = useState(0);
  const top = useRef(0);
  const at = pages.findIndex((p) => p.id === current);

  // Follows along when the page was changed from somewhere else.
  useEffect(() => {
    if (at < 0 || !room) return;
    const y = at * PITCH;
    if (y < top.current) list.current?.scrollToOffset({ offset: y, animated: true });
    else if (y + PITCH > top.current + room) list.current?.scrollToOffset({ offset: y + PITCH - room, animated: true });
  }, [at, room]);

  return (
    <View role="navigation" aria-label="Pages" style={{ width: 182 + inset, paddingLeft: inset, backgroundColor: colors.rail, borderRightWidth: 1, borderColor: '#eef0ea' }}>
      <Press
        ref={plus}
        disabled={!canEdit}
        aria-label="Add a page"
        aria-haspopup="menu"
        onPress={() => plus.current && openAddPage(editor, plus.current)}
        hover={{ opacity: 0.7 }}
        style={{ height: 77, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 23, paddingTop: 12, opacity: 1, alignSelf: 'flex-start' }}>
        <T bold size={18} selectable={false}>
          Pages
        </T>
        {canEdit ? <Icon name="plus" size={20} /> : null}
      </Press>
      <FlatList
        ref={list}
        data={pages}
        keyExtractor={(p) => p.id}
        renderItem={({ item, index }) => <PageCard editor={editor} page={item} index={index} on={item.id === current} width={138} height={134} image={image} onOpen={(p) => editor.go(p.id)} />}
        getItemLayout={(_, index) => ({ length: PITCH, offset: PITCH * index, index })}
        initialNumToRender={6}
        maxToRenderPerBatch={4}
        ItemSeparatorComponent={Gap}
        extraData={current}
        onLayout={(e) => setRoom(e.nativeEvent.layout.height)}
        onScroll={(e) => (top.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={50}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingLeft: 16, paddingBottom: 24 }}
      />
    </View>
  );
}

const Gap = () => <View style={{ height: PITCH - 134 - 10 - 31 }} />;

function Sheet({ editor, close }: { editor: Editor; close: () => void }) {
  const { width, height } = useLayout();
  const pages = useBook(editor.notebook, (s) => s.pages);
  const canEdit = useBook(editor.notebook, () => editor.notebook.canEdit);
  const current = usePage(editor)?.id;
  const image = useMemo(() => imagesOf(editor.notebook.remote), [editor]);
  const plus = useRef<ViewInstance>(null);
  const columns = Math.max(2, Math.floor((width - 24) / 180));
  const card = Math.floor((width - 32) / columns) - 18;
  return (
    <View style={{ width: '100%', height: height * 0.78 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 22, paddingRight: 14, paddingTop: 16, paddingBottom: 12 }}>
        <T heading={2} font="serif" bold size={27} line={34} style={{ flex: 1 }}>
          Pages
        </T>
        {canEdit ? <Button ref={plus} icon="plus" label="New page" height={42} onPress={() => plus.current && openAddPage(editor, plus.current)} style={{ paddingHorizontal: 14 }} /> : null}
        <IconButton icon="close" tip="Close" onPress={close} />
      </View>
      <FlatList
        data={pages}
        key={columns}
        numColumns={columns}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        keyExtractor={(p) => p.id}
        extraData={current}
        columnWrapperStyle={{ gap: 8, justifyContent: 'flex-start' }}
        contentContainerStyle={{ paddingHorizontal: 14, gap: 10, paddingBottom: 24 }}
        renderItem={({ item, index }) => (
          <PageCard
            editor={editor}
            page={item}
            index={index}
            on={item.id === current}
            width={card}
            height={Math.round(card * 1.05)}
            image={image}
            onOpen={(p) => {
              close();
              editor.go(p.id);
            }}
          />
        )}
      />
    </View>
  );
}

/** The same on a phone, where it comes up from the bottom. */
export function openPages(editor: Editor): void {
  openDialog((close) => <Sheet editor={editor} close={close} />);
}
