import { useLocalSearchParams } from 'expo-router';
import { T } from '@/ui/Text';

export default function NotebookScreen() {
  const { id, page } = useLocalSearchParams<{ id: string; page?: string }>();
  return (
    <T>
      {id} {page}
    </T>
  );
}
