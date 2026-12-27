import { MatchListExplorer } from '@/components/MatchListExplorer';

export default function SchedulePage() {
  return (
    <MatchListExplorer
      defaultFilter="upcoming"
      pageTitle="FIXTURES & SCHEDULE"
      pageSubtitle="Upcoming international, women's, franchise, and domestic fixtures."
    />
  );
}
