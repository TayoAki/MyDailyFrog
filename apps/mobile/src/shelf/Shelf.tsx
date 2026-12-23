import { colors, greeting, timeAgo, type SearchHit } from '@frog/core';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, View, type TextInputInstance, type ViewInstance } from 'react-native';
import { api } from '@/data/api';
import { readNotifications, refreshShelf, useLibrary, type ShelfItem } from '@/data/library';
import { remote, useSession } from '@/data/session';
import { newNotebook } from '@/dialogs/NewNotebook';
import { openSettings } from '@/dialogs/Settings';
import { leaveAccount } from '@/dialogs/account';
import { Cover } from '@/draw/Cover';
import { imagesAt } from '@/draw/images';
import { isMac, useKeys, useNow, useSettled } from '@/lib/hooks';
import { useInsets } from '@/lib/insets';
import { useLayout } from '@/lib/layout';
import { openPage } from '@/lib/open';
import { Avatar } from '@/ui/Avatar';
import { Button, IconButton, Spinner } from '@/ui/Button';
import { Input } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { openMenu } from '@/ui/Menu';
import { openPopover } from '@/ui/overlay';
import { Pip } from '@/ui/Pip';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import { News } from './News';
import { openNotebookMenu } from './notebookMenu';

type Tab = 'all' | 'favorites' | 'trash';
type Sort = 'edited' | 'created' | 'title';
const SORTS: Record<Sort, string> = { edited: 'Last edited', created: 'Newest first', title: 'Name' };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Leaves out accents and case, so "resume" finds "Résumé". */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function Card({ item, width, now }: { item: ShelfItem; width: number; now: number }) {
  const more = useRef<ViewInstance>(null);
  const card = useRef<ViewInstance>(null);
  const [over, setOver] = useState(false);
  const menu = () => more.current && openNotebookMenu(more.current, item);
  const owned = item.role === 'owner';
  return (
    <View style={{ width, marginBottom: 32 }}>
      <Press
        ref={card}
        aria-label={`${item.title}, ${plural(item.pageCount, 'page')}, edited ${timeAgo(item.updatedAt, now)}${item.trashedAt ? ', in the trash' : ''}`}
        onPress={() => (item.trashedAt ? menu() : openPage(item.id))}
        onLongPress={menu}
        onPointerEnter={() => setOver(true)}
        onPointerLeave={() => setOver(false)}
        style={{ borderRadius: 12, transform: [{ translateY: over ? -3 : 0 }], opacity: item.trashedAt ? 0.6 : 1 }}>
        <Cover cover={item.cover} title={item.title} width={width} image={imagesAt(item.place)} />
        {item.favorite && !item.trashedAt ? (
          <View style={{ position: 'absolute', right: (width / 210) * 27, top: 9, opacity: 0.95 }}>
            <Icon name="starred" size={20} color={colors.white} />
          </View>
        ) : null}
      </Press>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
        <T bold size={18} line={26} numberOfLines={1} style={{ flex: 1 }}>
          {item.title}
        </T>
        <IconButton ref={more} icon="more" tip={`Options for ${item.title}`} size={32} iconSize={20} aria-haspopup="menu" onPress={menu} style={{ marginRight: -4 }} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 }}>
        {item.shared ? <Icon name="person" size={15} color={colors.muted} /> : null}
        <T size={15} line={22} color={colors.muted} numberOfLines={1} style={{ flex: 1 }}>
          {owned ? `${plural(item.pageCount, 'page')} · ${timeAgo(item.updatedAt, now)}` : `${item.owner.name} · ${timeAgo(item.updatedAt, now)}`}
        </T>
      </View>
    </View>
  );
}

function Hits({ hits, titles, onOpen }: { hits: SearchHit[]; titles: Map<string, string>; onOpen: (hit: SearchHit) => void }) {
  return (
    <View style={{ gap: 10, marginBottom: 36 }}>
      <T heading={2} bold size={18}>
        On your pages
      </T>
      {hits.map((h) => (
        <Press key={h.pageId} onPress={() => onOpen(h)} hover={{ borderColor: '#9db8a5' }} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 16 }}>
          <T bold>
            {titles.get(h.notebookId) ?? 'Notebook'} · {h.title || 'Untitled page'}
          </T>
          <T size={15} line={22} color={colors.muted} numberOfLines={2} style={{ marginTop: 4 }}>
            {h.excerpt}
          </T>
        </Press>
      ))}
    </View>
  );
}

function Empty({ tab, query }: { tab: Tab; query: string }) {
  const [title, body] = query
    ? ['Nothing found', `No notebook or page mentions “${query}”.`]
    : tab === 'favorites'
      ? ['No favorites yet', 'Open the menu of a notebook and add it to your favorites.']
      : tab === 'trash'
        ? ['The trash is empty', 'Notebooks you delete wait here, so you can change your mind.']
        : ['Your shelf is empty', 'Start a notebook and Pip will keep you company.'];
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, gap: 8 }}>
      <Pip size={120} style={{ opacity: tab === 'trash' ? 0.6 : 1 }} />
      <T heading={2} font="serif" bold size={26} center style={{ marginTop: 8 }}>
        {title}
      </T>
      <T color={colors.muted} line={24} center style={{ maxWidth: 380 }}>
        {body}
      </T>
      {tab === 'all' && !query ? <Button kind="primary" icon="plus" label="New notebook" onPress={newNotebook} style={{ marginTop: 14 }} /> : null}
    </View>
  );
}

function Tabs({ tab, counts, onTab, sort, onSort, compact }: { tab: Tab; counts: Record<Tab, number>; onTab: (tab: Tab) => void; sort: Sort; onSort: (sort: Sort) => void; compact: boolean }) {
  const sorter = useRef<ViewInstance>(null);
  const items: [Tab, string][] = [
    ['all', compact ? `All ${counts.all}` : `All notebooks ${counts.all}`],
    ['favorites', `Favorites${counts.favorites ? ` ${counts.favorites}` : ''}`],
    ['trash', 'Trash'],
  ];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderColor: colors.border, marginBottom: 34 }}>
      <View role="tablist" style={{ flexDirection: 'row', flex: 1, gap: compact ? 22 : 44 }}>
        {items.map(([id, label]) => (
          <Press key={id} role="tab" aria-selected={tab === id} onPress={() => onTab(id)} style={{ paddingBottom: 13, paddingTop: 8, paddingRight: compact ? 0 : 16 }}>
            <T bold={tab === id} size={compact ? 16 : 18} selectable={false}>
              {label}
            </T>
            {tab === id ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: -2.5, height: 4, borderRadius: 2, backgroundColor: colors.primary }} /> : null}
          </Press>
        ))}
      </View>
      <Press
        ref={sorter}
        aria-label={`Sorted by: ${SORTS[sort]}`}
        aria-haspopup="menu"
        onPress={() =>
          sorter.current &&
          openMenu(
            sorter.current,
            (Object.keys(SORTS) as Sort[]).map((id) => ({ label: SORTS[id], checked: sort === id, run: () => onSort(id) })),
            { align: 'end' },
          )
        }
        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingBottom: 13, paddingTop: 8 }}>
        {compact ? null : (
          <T size={18} selectable={false}>
            {SORTS[sort]}
          </T>
        )}
        <Icon name="arrowDown" size={20} />
      </Press>
    </View>
  );
}

export function Shelf() {
  const { width, compact } = useLayout();
  const insets = useInsets();
  const now = useNow();
  const user = useSession((s) => s.user);
  const own = useSession((s) => s.own);
  const { items, loaded, offline, ownProblem, notifications } = useLibrary();
  const [tab, setTab] = useState<Tab>('all');
  const [sort, setSort] = useState<Sort>('edited');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<{ q: string; list: SearchHit[] }>({ q: '', list: [] });
  const [pulling, setPulling] = useState(false);
  const search = useRef<TextInputInstance>(null);
  const avatar = useRef<ViewInstance>(null);
  const unread = notifications.filter((n) => !n.read).length;
  const q = query.trim();
  const settled = useSettled(q, 250);

  useKeys((e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      search.current?.focus();
      return true;
    }
  });

  useEffect(() => {
    if (settled.length < 2) return;
    const abort = new AbortController();
    const from = own ? (['cloud', 'own'] as const) : (['cloud'] as const);
    void Promise.all(from.map((place) => api.search(remote(place), settled, abort.signal).catch(() => []))).then((lists) => {
      if (!abort.signal.aborted) setHits({ q: settled, list: lists.flat() });
    });
    return () => abort.abort();
  }, [settled, own]);

  const alive = useMemo(() => items.filter((n) => !n.trashedAt), [items]);
  const shown = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const list = q ? alive.filter((n) => words.every((w) => fold(n.title).includes(w))) : tab === 'trash' ? items.filter((n) => n.trashedAt) : tab === 'favorites' ? alive.filter((n) => n.favorite) : [...alive];
    return list.sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt));
  }, [items, alive, tab, sort, q]);
  const titles = useMemo(() => new Map(alive.map((n) => [n.id, n.title])), [alive]);
  const found = q.length >= 2 && hits.q === q ? hits.list.filter((h) => titles.has(h.notebookId)) : [];
  const latest = useMemo(() => alive.reduce<ShelfItem | null>((a, b) => (!a || b.updatedAt > a.updatedAt ? b : a), null), [alive]);

  // The design is 1200 wide with 210-wide covers. Narrower windows get fewer columns, phones get two.
  const side = compact ? 20 + Math.max(insets.left, insets.right) : Math.max(32, (width - 1200) / 2);
  const room = width - side * 2;
  const gap = compact ? 18 : 28;
  const columns = Math.max(2, Math.floor((room + gap) / ((compact ? 150 : 200) + gap)));
  const cover = Math.min(210, Math.floor((room - gap * (columns - 1)) / columns));
  const pitch = columns > 1 ? (room - cover * columns) / (columns - 1) : 0;

  const field = (
    <Input
      ref={search}
      name="Search notebooks"
      placeholder="Search notebooks…"
      value={query}
      onChangeText={setQuery}
      icon={compact ? 'search' : undefined}
      autoFocus={compact}
      autoCorrect={false}
      returnKeyType="search"
      onKeyPress={(e) => {
        if (e.nativeEvent.key === 'Escape') (setQuery(''), search.current?.blur());
      }}
      box={compact ? { flex: 1 } : { width: Math.min(288, width * 0.26) }}
      after={
        query || compact ? (
          <IconButton icon="close" tip="Clear search" size={38} iconSize={18} onPress={() => (setQuery(''), setSearching(false))} />
        ) : (
          <T size={13} color={colors.muted} style={{ paddingRight: 14 }} aria-hidden>
            {isMac ? '⌘K' : 'Ctrl K'}
          </T>
        )
      }
    />
  );

  const openAccount = () =>
    avatar.current &&
    openMenu(
      avatar.current,
      [
        { heading: user?.email ?? '' },
        {
          label: 'News from Pip',
          icon: 'bell',
          hint: unread ? `${unread} new` : undefined,
          run: () => {
            if (!avatar.current) return;
            openPopover(avatar.current, (close) => <News close={close} />, { align: 'end', width: Math.min(360, width - 20), onClose: () => void readNotifications() });
          },
        },
        { label: 'Settings', icon: 'settings', run: openSettings },
        'divider',
        { label: 'Sign out', icon: 'signOut', run: () => void leaveAccount() },
      ],
      { align: 'end', width: 250 },
    );

  const header = (
    <View style={{ backgroundColor: colors.white, paddingTop: insets.top, borderBottomWidth: 1, borderColor: '#f0f1ea', zIndex: 1 }}>
      <View style={{ height: compact ? 64 : 83, flexDirection: 'row', alignItems: 'center', gap: compact ? 8 : 19, paddingLeft: compact ? 20 + insets.left : 66 * Math.min(1, width / 1440), paddingRight: compact ? 16 + insets.right : 72 * Math.min(1, width / 1440) }}>
        {compact && searching ? (
          field
        ) : (
          <>
            <T font="serif" bold size={compact ? 23 : 34} numberOfLines={1} selectable={false} style={{ flex: 1 }}>
              My Daily Frog
            </T>
            {compact ? <IconButton icon="search" tip="Search notebooks" onPress={() => setSearching(true)} /> : field}
            {compact ? (
              <Press tip="New notebook" onPress={newNotebook} hover={{ backgroundColor: '#0f4030' }} style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>
                <Icon name="plus" color={colors.white} />
              </Press>
            ) : (
              <Button kind="primary" icon="plus" label="New notebook" onPress={newNotebook} style={{ minWidth: 187 }} />
            )}
            <Press ref={avatar} tip={unread ? `Your account, ${unread} new messages` : 'Your account'} aria-haspopup="menu" onPress={openAccount} style={{ borderRadius: 24, marginLeft: compact ? 0 : 4 }}>
              <Avatar name={user?.name || user?.email || '?'} size={compact ? 40 : 48} dot={unread > 0} />
            </Press>
          </>
        )}
      </View>
    </View>
  );

  const first = (user?.name ?? '').trim().split(/\s+/)[0];
  const hero = q ? (
    <View style={{ paddingTop: 34 }}>
      {found.length ? <Hits hits={found} titles={titles} onOpen={(h) => openPage(h.notebookId, h.pageId)} /> : null}
      {shown.length ? (
        <T heading={2} bold size={18} style={{ marginBottom: 20 }}>
          Notebooks
        </T>
      ) : null}
    </View>
  ) : (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: compact ? 18 : 12, paddingRight: compact ? 0 : 22, minHeight: compact ? undefined : 171 }}>
        <View style={{ flex: 1 }}>
          <T heading={1} font="serif" bold size={compact ? 31 : 48} line={compact ? 38 : 58}>
            {greeting(new Date(now))}
            {first ? `, ${first}` : ''}!
          </T>
          {latest ? (
            <Press onPress={() => openPage(latest.id)} hitSlop={6} style={{ marginTop: compact ? 6 : 8, alignSelf: 'flex-start', maxWidth: '100%' }}>
              <T size={compact ? 16 : 19} line={compact ? 23 : 28}>
                Pick up where you left off in {latest.title}{'\u00a0'}↗
              </T>
            </Press>
          ) : null}
        </View>
        <Pip size={compact ? 92 : 164} />
      </View>
      {offline || ownProblem ? (
        <View role="status" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff4d6', borderRadius: 13, paddingHorizontal: 16, paddingVertical: 11, marginTop: 12 }}>
          <Icon name={offline ? 'cloud' : 'server'} size={20} />
          <T size={15} line={21} style={{ flex: 1 }}>
            {offline ? 'You are offline. Your notebooks still open, and changes are sent when you are back.' : `Your own server has a problem: ${ownProblem}`}
          </T>
        </View>
      ) : null}
      <View style={{ height: compact ? 20 : 14 }} />
      <Tabs tab={tab} onTab={setTab} sort={sort} onSort={setSort} compact={compact} counts={{ all: alive.length, favorites: alive.filter((n) => n.favorite).length, trash: 0 }} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.shelf }}>
      {header}
      <FlatList
        key={columns}
        data={loaded ? shown : []}
        keyExtractor={(n) => n.id}
        numColumns={columns}
        columnWrapperStyle={{ gap: pitch }}
        renderItem={({ item }) => <Card item={item} width={cover} now={now} />}
        ListHeaderComponent={hero}
        ListEmptyComponent={!loaded ? <Spinner label="Opening your shelf…" /> : q && (found.length || hits.q !== q) ? undefined : <Empty tab={tab} query={q} />}
        contentContainerStyle={{ paddingHorizontal: side, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              void refreshShelf().finally(() => setPulling(false));
            }}
          />
        }
      />
    </View>
  );
}

export const openShelf = (): void => router.dismissTo('/');
