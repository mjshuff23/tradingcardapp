import { useAuth } from '../lib/auth-context';
import type { CardListItem } from '../lib/api';
import { StatusPill } from './StatusPill';

export function CardOrigin({ card }: { card: CardListItem }) {
  const { authenticated, user } = useAuth();
  if (authenticated && !user?.isDemo) return null;
  if (card.record.scanJobId != null) return <StatusPill label="Original scan" tone="success" />;
  if (card.definition.metadata?.imageSource) return <StatusPill label="Example" />;
  return null;
}
