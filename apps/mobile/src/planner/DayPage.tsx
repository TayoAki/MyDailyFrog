import { colors, DAY_PAPER, dayPaper, type Day, type DayPlan, type PageElement } from '@frog/core';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { dayPageHere, readyDayPage } from '@/data/dayPage';
import { homeBook } from '@/data/planner';
import { PageThumb } from '@/draw/PageThumb';
import type { ImageSource } from '@/draw/Prims';
import { imagesAt } from '@/draw/images';
import { openPage } from '@/lib/open';
import { Button } from '@/ui/Button';
import { complain } from '@/ui/overlay';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';

const NONE: ImageSource = () => null;

/** The page for a day: its plan on paper, to write and draw around. */
export function DayPage({ plan, day, tight }: { plan: DayPlan; day: Day; tight: boolean }) {
  const [busy, setBusy] = useState(false);
  const [here, setHere] = useState<{ day: Day; elements: PageElement[] | null } | null>(null);
  // Somebody may have written on it since.
  const focused = useIsFocused();
  const book = homeBook();
  const id = book?.notebookId ?? null;
  useEffect(() => {
    if (!focused) return;
    let current = true;
    void dayPageHere(id, day).then(
      (elements) => current && setHere({ day, elements }),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [focused, id, day]);
  const written = here?.day === day ? here.elements : null;

  const open = async () => {
    setBusy(true);
    try {
      const { notebookId, pageId } = await readyDayPage(day);
      openPage(notebookId, pageId);
    } catch (error) {
      complain(error);
    } finally {
      setBusy(false);
    }
  };
  const width = tight ? 92 : 112;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tight ? 16 : 20, backgroundColor: colors.white, borderWidth: 1, borderColor: '#dfe7dc', borderRadius: 18, padding: tight ? 14 : 18 }}>
      <Press aria-label="Open this day’s page" disabled={busy} onPress={() => void open()} style={{ borderRadius: 6, borderWidth: 1, borderColor: colors.thumbBorder, overflow: 'hidden' }}>
        <PageThumb template={DAY_PAPER} elements={written ?? dayPaper(plan, day)} width={width} height={Math.round(width * 1.294)} image={book ? imagesAt(book.key === 'plan/own/' ? 'own' : 'cloud') : NONE} />
      </Press>
      <View style={{ flex: 1, alignItems: 'flex-start' }}>
        <T heading={2} bold size={17} line={24}>
          This day’s page
        </T>
        <T size={15} line={22} color={colors.muted} style={{ marginTop: 3, marginBottom: 12 }}>
          {written ? 'Your plan and what you wrote around it.' : 'Your plan on paper, with room to write and draw.'}
        </T>
        <Button icon="pen" label="Open the page" height={42} busy={busy} onPress={() => void open()} style={{ paddingHorizontal: 15 }} />
      </View>
    </View>
  );
}
