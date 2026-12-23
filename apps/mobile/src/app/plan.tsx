import { useLocalSearchParams } from 'expo-router';
import { Planner } from '@/planner/Planner';
import { SignedIn } from '@/ui/SignedIn';

export default function PlanScreen() {
  const { view, day } = useLocalSearchParams<{ view?: string; day?: string }>();
  return (
    <SignedIn>
      <Planner view={view} day={day} />
    </SignedIn>
  );
}
