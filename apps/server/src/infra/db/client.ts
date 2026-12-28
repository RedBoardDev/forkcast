import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";
import type { Database } from "./port";

/** Connects lazily, on the first query. */
export const createPrismaClient = (databaseUrl: string): PrismaClient =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

export const createDatabase = (databaseUrl: string): Database => {
  const prisma = createPrismaClient(databaseUrl);
  return {
    prisma,
    ping: async () => {
      await prisma.$queryRaw`SELECT 1`;
    },
    findInstance: () => prisma.instance.findFirst({ select: { id: true } }),
    close: () => prisma.$disconnect(),
  };
};
