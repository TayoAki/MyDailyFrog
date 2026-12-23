import type { ChatMode, Day } from '@frog/core';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { planChat } from '@/data/chat';
import type { PlanBook } from '@/data/planBook';
import { homeBook, usePlanner } from '@/data/planner';
import { Spinner } from '@/ui/Button';
import { PanelTop } from './PanelTop';
import { Talk } from './Talk';

export interface PlanWithPipProps {
  onClose: () => void;
  onShow: (day: Day | null) => void;
}

const IDEAS: Record<ChatMode, string[]> = {
  ask: ['Plan my day', 'What should my frog be today?', 'Find a new day for what I did not finish', 'Help me split up a big task'],
  research: ['How do I stop putting things off?', 'How long should a study break be?', 'What makes a good morning routine?'],
};

/** The conversation about somebody's plans, next to the planner. */
export function PlanWithPip(props: PlanWithPipProps) {
  usePlanner((s) => s.loaded);
  const book = homeBook();
  if (book) return <AboutPlans key={book.key} book={book} {...props} />;
  return (
    <View style={{ flex: 1 }}>
      <PanelTop title="Plan with Pip" onClose={props.onClose} />
      <Spinner />
    </View>
  );
}

function AboutPlans({ book, onClose, onShow }: PlanWithPipProps & { book: PlanBook }) {
  const chat = useMemo(() => planChat(book), [book]);
  const mode = useStore(chat.store, (s) => s.mode);
  return (
    <Talk
      chat={chat}
      pageId={null}
      title="Plan with Pip"
      onClose={onClose}
      stays="Everything in your planner stays."
      intro="Tell Pip what is coming up, and get a plan for it. Nothing changes until you add it."
      ideas={IDEAS[mode]}
      placeholder="What do you want to plan?"
      put={null}
      attach
      onShowPlan={onShow}
    />
  );
}
