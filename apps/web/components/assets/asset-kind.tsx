import type { AssetKind } from '@mfaa/contracts';
import { Image as ImageIcon, Music, Video } from 'lucide-react';

export function AssetKindIcon({ kind, className }: { kind: AssetKind; className?: string }) {
  if (kind === 'VIDEO') {
    return <Video className={className} aria-hidden="true" />;
  }
  if (kind === 'AUDIO') {
    return <Music className={className} aria-hidden="true" />;
  }
  return <ImageIcon className={className} aria-hidden="true" />;
}
