import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { runWithContext } from "../../lib/request-context";

export const requestContext = fp(
  async (app: FastifyInstance) => {
    app.addHook("onRequest", (request, _reply, done) => {
      runWithContext({ requestId: request.id }, done);
    });
  },
  { name: "request-context" },
);
