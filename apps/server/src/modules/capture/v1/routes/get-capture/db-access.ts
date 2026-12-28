import type { Database } from "../../../../../infra/db/port";
import { CAPTURE_DETAIL_INCLUDE, type CaptureDetailRow } from "../../shared/capture-view";

export const findCaptureDetail = (db: Database, id: string): Promise<CaptureDetailRow | null> =>
  db.prisma.capture.findUnique({
    where: { id },
    include: CAPTURE_DETAIL_INCLUDE,
  });
