import { colors, dayLabel, planRepeatLabel, readPlan, saidMore, spanLabel, type Day, type PlanItem, type PlanWords } from '@frog/core';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { addToPlan } from '@/data/planner';
import { useLive } from '@/lib/hooks';
import { allowReminders } from '@/lib/reminders';
import { IconButton } from '@/ui/Button';
import { Input } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Press } from '@/ui/Press';
import { T } from '@/ui/Text';
import type { Now } from './today';

/** "Fri, Dec 25, 3:00 PM", with only what somebody has said. */
function understood(words: PlanWords, day: Day | null, today: Day): string {
  const date = words.date === undefined ? day : words.date;
  if (words.date === null) return 'Someday';
  const when = date && words.repeat ? planRepeatLabel(words.repeat, date, today) : date ? dayLabel(date, today) : '';
  return [when, words.minute === undefined ? '' : spanLabel(words.minute, words.length ?? null), words.frog ? 'the frog' : ''].filter(Boolean).join(', ');
}

/** One line to plan something with. It understands days and times, and shows how before anything is added. */
export function QuickAdd({ day, now, short, onAdded, onTyping, ref }: { day: Day | null; now: Now; /** There is only room for a short hint. */ short: boolean; onAdded: (item: PlanItem) => void; onTyping?: (typing: boolean) => void; ref?: Ref<{ focus: () => void }> }) {
  const field = useRef<TextInputInstance>(null);
  const [text, setText, typed] = useLive('');
  /** Somebody wants the words as they are. */
  const [plain, setPlain] = useState(false);
  useImperativeHandle(ref, () => ({ focus: () => field.current?.focus() }), []);
  /** What the words say apart from what to do, if they say something. */
  const read = (line: string) => {
    const words = readPlan(line, { ...now, day });
    return !plain && saidMore(words) && words.title !== '' ? words : null;
  };
  const words = read(text);

  const add = () => {
    const title = typed().trim();
    if (!title) return;
    const item = addToPlan(read(title) ?? { title }, day);
    setText('');
    setPlain(false);
    onAdded(item);
    if (item.remind !== null) void allowReminders();
  };

  return (
    <View>
      <Input
        ref={field}
        name="Add something to your planner"
        icon="plus"
        placeholder={short ? 'Add “Essay Friday 3pm”' : 'Add something, like “Essay draft Friday 3pm”'}
        value={text}
        onChangeText={(value) => {
          setText(value);
          if (!value.trim()) setPlain(false);
        }}
        onFocus={() => onTyping?.(true)}
        onBlur={() => onTyping?.(false)}
        maxLength={400}
        returnKeyType="done"
        // Most people plan more than one thing at a time.
        blurOnSubmit={false}
        onSubmitEditing={add}
        box={{ minHeight: 52, borderRadius: 16 }}
        after={
          text.trim() ? (
            <Press tip="Add" onPress={add} hover={{ backgroundColor: '#0f4030' }} style={{ height: 38, borderRadius: 11, paddingHorizontal: 16, marginRight: 7, backgroundColor: colors.primary, justifyContent: 'center' }}>
              <T bold size={15} color={colors.white} selectable={false}>
                Add
              </T>
            </Press>
          ) : null
        }
      />
      {words ? (
        <View role="status" style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, marginTop: 8, marginLeft: 4, paddingLeft: 12, borderRadius: 11, backgroundColor: colors.mint, maxWidth: '100%' }}>
          <Icon name={words.repeat ? 'repeat' : words.minute === undefined ? 'calendar' : 'clock'} size={17} />
          <T size={15} line={21} style={{ flexShrink: 1, paddingVertical: 6 }}>
            <T size={15} bold>
              {words.title}
            </T>
            {`  ${understood(words, day, now.today)}`}
          </T>
          <IconButton icon="close" tip="Keep the words as they are" size={34} iconSize={15} onPress={() => (setPlain(true), field.current?.focus())} />
        </View>
      ) : null}
    </View>
  );
}
