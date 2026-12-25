import bcrypt from 'bcrypt';
import { prisma } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ensureDemoMatchExists } from '../src/services/simulator/matchBootstrap.js';

async function main(): Promise<void> {
  console.log('Seeding Krikbuzz Live database...');

  const adminPasswordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 10);
  await prisma.user.upsert({
    where: { email: env.ADMIN_EMAIL.toLowerCase() },
    update: {
      name: 'Match Admin',
      role: 'admin',
      passwordHash: adminPasswordHash,
    },
    create: {
      name: 'Match Admin',
      email: env.ADMIN_EMAIL.toLowerCase(),
      passwordHash: adminPasswordHash,
      role: 'admin',
    },
  });

  const fanPasswordHash = await bcrypt.hash(env.DEMO_FAN_PASSWORD, 10);
  await prisma.user.upsert({
    where: { email: env.DEMO_FAN_EMAIL.toLowerCase() },
    update: {
      name: 'Demo Fan',
      role: 'fan',
      passwordHash: fanPasswordHash,
    },
    create: {
      name: 'Demo Fan',
      email: env.DEMO_FAN_EMAIL.toLowerCase(),
      passwordHash: fanPasswordHash,
      role: 'fan',
    },
  });

  await ensureDemoMatchExists();
  console.log('Seed completed successfully (admin, demo fan, squads, demo match).');
}

main()
  .catch((err) => {
    console.error('Database seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
