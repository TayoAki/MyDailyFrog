import { Shelf } from '@/shelf/Shelf';
import { SignedIn } from '@/ui/SignedIn';

export default function Index() {
  return (
    <SignedIn>
      <Shelf />
    </SignedIn>
  );
}
