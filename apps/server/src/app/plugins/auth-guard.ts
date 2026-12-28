import type { RouteAuth } from "@forkcast/core/contracts";
import { ERROR_CODES } from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type { Database } from "../../infra/db/port";
import { AppError } from "../../kit/errors/app-error";
import { authenticateDevice } from "../../lib/auth/authenticate-device";
import { type Principal, setPrincipal } from "../../lib/request-context";

interface RouteRecord {
  readonly method: string;
  readonly path: string;
  readonly auth: RouteAuth | undefined;
}

declare module "fastify" {
  interface FastifyContextConfig {
    auth?: RouteAuth;
  }
  interface FastifyInstance {
    routeTable: readonly RouteRecord[];
  }
  interface FastifyRequest {
    /** Set by the auth guard on every non-public route that reaches its handler. */
    principal: Principal | null;
  }
}

export interface AuthGuardOptions {
  readonly publicRoutes: ReadonlySet<string>;
  readonly db: Database;
}

const unauthenticated = () =>
  new AppError({
    code: ERROR_CODES.UNAUTHENTICATED,
    status: 401,
    message: "Authentication required",
  });

/**
 * Default deny. A route without `auth` or a `public` route outside the allow-list fails boot.
 * `any` routes accept a device token. No session strategy exists yet, so `session` routes
 * always answer 401.
 */
export const authGuard = fp(
  async (app: FastifyInstance, options: AuthGuardOptions) => {
    const table: RouteRecord[] = [];
    app.decorate("routeTable", table);
    app.decorateRequest("principal", null);

    app.addHook("onRoute", (route) => {
      const auth = route.config?.auth;
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        table.push({ method, path: route.url, auth });
        if (auth === undefined) {
          throw new Error(`Route ${method} ${route.url} declares no auth`);
        }
        if (auth === "public" && !options.publicRoutes.has(`${method} ${route.url}`)) {
          throw new Error(`Route ${method} ${route.url} is public but not in the allow-list`);
        }
      }
    });

    app.addHook("onRequest", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const auth = request.routeOptions.config.auth;
      if (auth === "public") return;
      if (request.is404) return;
      if (auth !== "any") throw unauthenticated();

      const principal = await authenticateDevice(
        options.db,
        request.headers.authorization,
        new Date(),
      );
      if (principal === null) throw unauthenticated();
      request.principal = principal;
      setPrincipal(principal);
    });
  },
  { name: "auth-guard" },
);
