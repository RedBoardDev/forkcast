import type { liveSchema } from "@forkcast/core/contracts";
import type { z } from "zod";

export const getHealthLiveHandler = async (): Promise<z.input<typeof liveSchema>> => ({
  status: "ok",
});
