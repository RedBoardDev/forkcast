import { ERROR_CODES, type postPairingClaim } from "@forkcast/core/contracts";
import type { AppDeps } from "../../../../../app/deps";
import { AppError } from "../../../../../kit/errors/app-error";
import type { RouteHandler } from "../../../../../kit/routes/register-route";
import { generateDeviceToken, hashSecret } from "../../../../../lib/auth/secrets";
import { normalizePairingCode } from "../../domain/pairing-code";
import { claimPairingCode } from "./db-access";

export const postPairingClaimHandler =
  ({ db }: AppDeps): RouteHandler<typeof postPairingClaim> =>
  async (request) => {
    const { code, deviceName, platform } = request.body;
    const token = generateDeviceToken();
    const device = await claimPairingCode(
      db,
      {
        codeHash: hashSecret(normalizePairingCode(code)),
        deviceName,
        platform,
        tokenHash: hashSecret(token),
      },
      new Date(),
    );
    if (device === null) {
      throw new AppError({
        code: ERROR_CODES.PAIRING_CODE_INVALID,
        status: 400,
        message: "Pairing code is invalid, expired or already used",
      });
    }
    return { deviceId: device.id, token };
  };
