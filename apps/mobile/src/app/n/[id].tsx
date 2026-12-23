import { useLocalSearchParams } from 'expo-router';
import { useNotebook } from '@/data/useNotebook';
import { NotebookView } from '@/editor/NotebookView';
import { SignedIn } from '@/ui/SignedIn';

function Open({ id, page }: { id: string; page?: string }) {
  const notebook = useNotebook(id);
  return <NotebookView notebook={notebook} pageId={page} />;
}

export default function NotebookScreen() {
  const { id, page } = useLocalSearchParams<{ id: string; page?: string }>();
  return (
    <SignedIn>
      <Open key={id} id={id} page={page} />
    </SignedIn>
  );
}
