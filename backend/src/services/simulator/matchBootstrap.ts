import { PlayerRole, Prisma } from '@prisma/client';
import { prisma } from '../../config/db.js';

export interface SeedPlayerDef {
  name: string;
  team: string;
  role: PlayerRole;
  battingOrder: number;
}

export const TEAM_A_NAME = 'India';
export const TEAM_B_NAME = 'Australia';

export const DEFAULT_SQUADS: SeedPlayerDef[] = [
  // India XI
  { name: 'Rohit Sharma', team: 'India', role: 'BATTER', battingOrder: 1 },
  { name: 'Yashasvi Jaiswal', team: 'India', role: 'BATTER', battingOrder: 2 },
  { name: 'Virat Kohli', team: 'India', role: 'BATTER', battingOrder: 3 },
  { name: 'Suryakumar Yadav', team: 'India', role: 'BATTER', battingOrder: 4 },
  { name: 'Rishabh Pant', team: 'India', role: 'WICKET_KEEPER', battingOrder: 5 },
  { name: 'Hardik Pandya', team: 'India', role: 'ALL_ROUNDER', battingOrder: 6 },
  { name: 'Ravindra Jadeja', team: 'India', role: 'ALL_ROUNDER', battingOrder: 7 },
  { name: 'Axar Patel', team: 'India', role: 'ALL_ROUNDER', battingOrder: 8 },
  { name: 'Kuldeep Yadav', team: 'India', role: 'BOWLER', battingOrder: 9 },
  { name: 'Jasprit Bumrah', team: 'India', role: 'BOWLER', battingOrder: 10 },
  { name: 'Arshdeep Singh', team: 'India', role: 'BOWLER', battingOrder: 11 },

  // Australia XI
  { name: 'Travis Head', team: 'Australia', role: 'BATTER', battingOrder: 1 },
  { name: 'Mitchell Marsh', team: 'Australia', role: 'ALL_ROUNDER', battingOrder: 2 },
  { name: 'Steve Smith', team: 'Australia', role: 'BATTER', battingOrder: 3 },
  { name: 'Glenn Maxwell', team: 'Australia', role: 'ALL_ROUNDER', battingOrder: 4 },
  { name: 'Marcus Stoinis', team: 'Australia', role: 'ALL_ROUNDER', battingOrder: 5 },
  { name: 'Josh Inglis', team: 'Australia', role: 'WICKET_KEEPER', battingOrder: 6 },
  { name: 'Tim David', team: 'Australia', role: 'BATTER', battingOrder: 7 },
  { name: 'Pat Cummins', team: 'Australia', role: 'BOWLER', battingOrder: 8 },
  { name: 'Mitchell Starc', team: 'Australia', role: 'BOWLER', battingOrder: 9 },
  { name: 'Adam Zampa', team: 'Australia', role: 'BOWLER', battingOrder: 10 },
  { name: 'Josh Hazlewood', team: 'Australia', role: 'BOWLER', battingOrder: 11 },
];

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function ensureSquadsExist(db: DbClient = prisma): Promise<void> {
  await db.player.createMany({
    data: DEFAULT_SQUADS,
    skipDuplicates: true,
  });
}

export async function initializeInnings(
  tx: Prisma.TransactionClient,
  params: {
    matchCycleId: string;
    inningsNumber: number;
    battingTeam: string;
    bowlingTeam: string;
    target: number | null;
  },
) {
  const expectedBatNames = DEFAULT_SQUADS.filter((p) => p.team === params.battingTeam).map(
    (p) => p.name,
  );
  const expectedBowlNames = DEFAULT_SQUADS.filter((p) => p.team === params.bowlingTeam).map(
    (p) => p.name,
  );

  const battingPlayers = await tx.player.findMany({
    where: {
      team: params.battingTeam,
      ...(expectedBatNames.length > 0 ? { name: { in: expectedBatNames } } : {}),
    },
    orderBy: { battingOrder: 'asc' },
  });

  const bowlingPlayers = await tx.player.findMany({
    where: {
      team: params.bowlingTeam,
      ...(expectedBowlNames.length > 0 ? { name: { in: expectedBowlNames } } : {}),
    },
    orderBy: { battingOrder: 'asc' },
  });

  if (battingPlayers.length < 2 || bowlingPlayers.length < 1) {
    throw new Error(`Insufficient players seeded for ${params.battingTeam} vs ${params.bowlingTeam}`);
  }

  const bowlingCandidates = bowlingPlayers.filter(
    (p) => p.role === 'BOWLER' || p.role === 'ALL_ROUNDER',
  );
  const openingBowler = bowlingCandidates[bowlingCandidates.length - 1] ?? bowlingPlayers[bowlingPlayers.length - 1];

  const innings = await tx.innings.create({
    data: {
      matchCycleId: params.matchCycleId,
      inningsNumber: params.inningsNumber,
      battingTeam: params.battingTeam,
      bowlingTeam: params.bowlingTeam,
      target: params.target,
      strikerId: battingPlayers[0].id,
      nonStrikerId: battingPlayers[1].id,
      currentBowlerId: openingBowler.id,
      lastBowlerId: null,
      nextBatterOrder: 3,
      status: 'LIVE',
    },
  });

  const statRows = [...battingPlayers, ...bowlingPlayers].map((player) => ({
    inningsId: innings.id,
    playerId: player.id,
    battingOrder: player.battingOrder,
  }));

  await tx.playerInningsStat.createMany({
    data: statRows,
    skipDuplicates: true,
  });

  return innings;
}

export async function createNewMatchCycle(
  tx: Prisma.TransactionClient,
  matchId: string,
  teamA: string,
  teamB: string,
  cycleNumber: number,
) {
  // Alternate who bats first across simulation cycles for variety
  const battingFirst = cycleNumber % 2 === 1 ? teamA : teamB;
  const bowlingFirst = battingFirst === teamA ? teamB : teamA;

  const cycle = await tx.matchCycle.create({
    data: {
      matchId,
      cycleNumber,
      status: 'LIVE',
    },
  });

  await initializeInnings(tx, {
    matchCycleId: cycle.id,
    inningsNumber: 1,
    battingTeam: battingFirst,
    bowlingTeam: bowlingFirst,
    target: null,
  });

  await tx.match.update({
    where: { id: matchId },
    data: {
      status: 'LIVE',
      currentCycleId: cycle.id,
      currentInnings: 1,
    },
  });

  return cycle;
}

export async function ensureDemoMatchExists(): Promise<void> {
  await ensureSquadsExist(prisma);

  await prisma.$transaction(
    async (tx) => {
      let match = await tx.match.findUnique({ where: { id: 'demo' } });
      if (!match) {
        match = await tx.match.create({
          data: {
            id: 'demo',
            teamA: TEAM_A_NAME,
            teamB: TEAM_B_NAME,
            status: 'LIVE',
            currentInnings: 1,
            currentSequence: 0,
          },
        });
      }

      if (!match.currentCycleId) {
        const latestCycle = await tx.matchCycle.findFirst({
          where: { matchId: 'demo' },
          orderBy: { cycleNumber: 'desc' },
        });
        const nextCycleNum = latestCycle ? latestCycle.cycleNumber + 1 : 1;
        await createNewMatchCycle(tx, 'demo', match.teamA, match.teamB, nextCycleNum);
      }
    },
    { timeout: 20000 },
  );
}
