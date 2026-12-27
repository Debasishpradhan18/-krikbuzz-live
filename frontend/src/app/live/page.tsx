import { MatchListExplorer } from '@/components/MatchListExplorer';

export default function LiveScoresPage() {
  return (
    <MatchListExplorer
      defaultFilter="live"
      pageTitle="LIVE CRICKET SCORES"
      pageSubtitle="Active ongoing real matches synchronized continuously via provider-independent ingestion and WebSockets."
    />
  );
}
