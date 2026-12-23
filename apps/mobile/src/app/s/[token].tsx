import { colors, type Id } from '@frog/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { api, ApiError, type Remote } from '@/data/api';
import { followLink, joinLink, useLibrary } from '@/data/library';
import { useSession } from '@/data/session';
import { useNotebook } from '@/data/useNotebook';
import { NotebookView, Nothing } from '@/editor/NotebookView';
import { SignIn } from '@/shelf/SignIn';
import { Spinner } from '@/ui/Button';
import { complain } from '@/ui/overlay';

/** A notebook that somebody shared with a link. It can be read without an account. */
export default function LinkScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <Linked key={token} token={token} />;
}

function Linked({ token }: { token: string }) {
  const base = useSession((s) => s.base);
  const session = useSession((s) => s.token);
  const signedIn = useSession((s) => s.phase === 'in');
  const from = useMemo<Remote>(() => ({ base, token: session, link: token }), [base, session, token]);
  const [found, setFound] = useState<{ id: Id; title: string } | null>(null);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const [tries, setTries] = useState(0);
  /** What the person wanted when they were asked to sign in. */
  const [wish, setWish] = useState<'keep' | 'ask' | null>(null);

  useEffect(() => {
    let stop = false;
    setProblem(null);
    api.openLink(from, token).then(
      (n) => !stop && setFound({ id: n.id, title: n.title }),
      (error: unknown) => !stop && setProblem(error instanceof ApiError ? error : new ApiError('Something went wrong. Try again.', 500, 'failed')),
    );
    return () => {
      stop = true;
    };
  }, [from, token, tries]);
  useEffect(() => {
    if (!signedIn || !wish) return;
    if (wish === 'keep') joinLink(token).catch(complain);
    setWish(null);
  }, [signedIn, wish, token]);

  if (wish && !signedIn) return <SignIn note={wish === 'keep' ? `Sign in to keep “${found?.title}” on your shelf.` : 'Sign in to ask Pip about this notebook.'} onSkip={() => setWish(null)} />;
  if (found) return <Visit key={signedIn ? 'in' : 'out'} id={found.id} from={from} onKeep={() => (signedIn ? void joinLink(token).catch(complain) : setWish('keep'))} onSignIn={signedIn ? undefined : () => setWish('ask')} />;
  if (problem?.status === 404) return <Nothing title="This link has ended" body={problem.message} />;
  if (problem) return <Nothing title="The notebook did not open" body={problem.message} action={{ label: 'Try again', run: () => setTries(tries + 1) }} />;
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.desk }}>
      <Spinner label="Opening the notebook…" />
    </View>
  );
}

function Visit({ id, from, onKeep, onSignIn }: { id: Id; from: Remote; onKeep: () => void; onSignIn?: () => void }) {
  const notebook = useNotebook(id, from);
  const mine = useLibrary((s) => s.items.some((n) => n.id === id));
  useEffect(() => followLink(from, notebook), [from, notebook]);
  // On the shelf it has its own address, and does not depend on the link any more.
  useEffect(() => {
    if (mine) router.replace({ pathname: '/n/[id]', params: { id } });
  }, [mine, id]);
  return <NotebookView notebook={notebook} onKeep={onKeep} onSignIn={onSignIn} />;
}
