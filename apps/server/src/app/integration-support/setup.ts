import { afterAll, beforeEach } from "vitest";
import { integrationDb, truncateTables } from "./database";

beforeEach(truncateTables);

afterAll(() => integrationDb.close());
