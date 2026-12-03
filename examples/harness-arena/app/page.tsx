import { HarnessArena } from '@/components/arena/harness-arena';
import { getWorldName } from '@/lib/world';

export default function HomePage() {
  return <HarnessArena worldName={getWorldName()} />;
}
