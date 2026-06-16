import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { spawnSync } from 'child_process';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('==================================================');
  console.log('📈 Starting k6 Load Test Runner');
  console.log('==================================================');

  // 1. Fetch the active event
  const event = await prisma.event.findFirst();

  if (!event) {
    console.error('❌ No active events found in database. Run "npx prisma db seed" first.');
    process.exit(1);
  }

  console.log(`📍 Testing Event:      ${event.title}`);
  console.log(`📍 Event ID:          ${event.id}`);
  console.log(`📍 Available Tickets: ${event.availableTickets} / ${event.totalTickets}`);
  console.log('--------------------------------------------------');
  console.log('🚀 Spawning k6 process...');
  console.log('==================================================\n');

  // 2. Launch k6 passing the event ID as an environment variable
  const k6Process = spawnSync('k6', ['run', 'scripts/load-test.js'], {
    env: {
      ...process.env,
      EVENT_ID: event.id,
    },
    stdio: 'inherit', // Stream k6 outputs directly to console
  });

  if (k6Process.status !== 0) {
    console.error(`\n❌ k6 finished with error code ${k6Process.status}`);
  } else {
    console.log('\n==================================================');
    console.log('✅ k6 Load Test Completed!');
    console.log('==================================================');
  }

  // 3. Query post-test event state
  const updatedEvent = await prisma.event.findUnique({
    where: { id: event.id },
  });

  console.log(`📍 Post-Test Event State:`);
  console.log(`   - Available Tickets: ${updatedEvent?.availableTickets} / ${updatedEvent?.totalTickets}`);
  console.log(`   - Version (OCC):     ${updatedEvent?.version}`);
  console.log('==================================================');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
