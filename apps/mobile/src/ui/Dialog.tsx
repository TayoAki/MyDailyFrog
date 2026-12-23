import { colors } from '@frog/core';
import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { ApiError } from '@/data/api';
import { useLive } from '@/lib/hooks';
import { useLayout } from '@/lib/layout';
import { Button, IconButton } from './Button';
import { Input, Problem } from './Field';
import { openDialog } from './overlay';
import { T } from './Text';

/**
 * The card from the design: a serif title, a scrolling body, and buttons that stay in reach.
 * `height` is the least it takes up. `problem` stays in sight next to the buttons.
 */
export function Dialog({ title, onClose, width = 616, height, children, footer, problem }: { title: string; onClose: () => void; width?: number; height?: number; children: ReactNode; footer?: ReactNode; problem?: string }) {
  const { compact } = useLayout();
  const side = compact ? 22 : 41;
  return (
    <View style={{ width: compact ? '100%' : width, maxWidth: '100%', maxHeight: '100%', minHeight: compact ? undefined : height, flexShrink: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: side, paddingRight: compact ? 14 : 26, paddingTop: compact ? 18 : 40, paddingBottom: compact ? 10 : 18 }}>
        <T heading={2} font="serif" bold size={compact ? 27 : 34} line={compact ? 34 : 42} style={{ flex: 1 }} numberOfLines={2}>
          {title}
        </T>
        <IconButton icon="close" tip="Close" onPress={onClose} />
      </View>
      <ScrollView style={{ flexGrow: 1, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: side, paddingBottom: footer ? 14 : compact ? 24 : 34, paddingTop: 4 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {problem ? (
        <View style={{ paddingHorizontal: side }}>
          <Problem>{problem}</Problem>
        </View>
      ) : null}
      {footer ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 14, paddingHorizontal: compact ? side : 32, paddingTop: 12, paddingBottom: compact ? 18 : 29 }}>{footer}</View>
      ) : null}
    </View>
  );
}

function Confirm({ title, body, action, danger, typed, onDone, run }: { title: string; body: string; action: string; danger?: boolean; typed?: { label: string; expect: string }; onDone: () => void; run: () => Promise<unknown> | void }) {
  const [busy, setBusy, working] = useLive(false);
  const [problem, setProblem] = useState('');
  const [text, setText] = useState('');
  const go = async () => {
    if (working()) return;
    setBusy(true);
    setProblem('');
    try {
      await run();
      onDone();
    } catch (error) {
      setBusy(false);
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    }
  };
  return (
    <Dialog
      title={title}
      width={500}
      onClose={onDone}
      problem={problem}
      footer={
        <>
          <Button label="Cancel" onPress={onDone} />
          <Button label={action} kind={danger ? 'danger' : 'primary'} busy={busy} disabled={typed && text.trim().toLowerCase() !== typed.expect.toLowerCase()} onPress={go} />
        </>
      }>
      <T size={17} line={26} color={colors.muted}>
        {body}
      </T>
      {typed ? <Input name={typed.label} placeholder={typed.label} value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} box={{ marginTop: 18 }} /> : null}
    </Dialog>
  );
}

export function confirm(options: { title: string; body: string; action: string; danger?: boolean; typed?: { label: string; expect: string }; run: () => Promise<unknown> | void }): void {
  openDialog((close) => <Confirm {...options} onDone={close} />);
}

function Ask({ title, label, value, action, onDone, run, max }: { title: string; label: string; value: string; action: string; max: number; onDone: () => void; run: (text: string) => Promise<unknown> | void }) {
  const [text, setText, typed] = useLive(value);
  const [busy, setBusy, working] = useLive(false);
  const [problem, setProblem] = useState('');
  const go = async () => {
    const words = typed().trim();
    if (!words || working()) return;
    setBusy(true);
    try {
      await run(words);
      onDone();
    } catch (error) {
      setBusy(false);
      setProblem(error instanceof ApiError ? error.message : 'Something went wrong. Try again.');
    }
  };
  return (
    <Dialog
      title={title}
      width={500}
      onClose={onDone}
      problem={problem}
      footer={
        <>
          <Button label="Cancel" onPress={onDone} />
          <Button label={action} kind="primary" busy={busy} disabled={!text.trim()} onPress={go} />
        </>
      }>
      <Input name={label} value={text} onChangeText={setText} autoFocus selectTextOnFocus maxLength={max} returnKeyType="done" onSubmitEditing={go} />
    </Dialog>
  );
}

/** Asks for one line of text, such as a new name. */
export function askText(options: { title: string; label: string; value: string; action: string; max?: number; run: (text: string) => Promise<unknown> | void }): void {
  openDialog((close) => <Ask max={120} {...options} onDone={close} />);
}
