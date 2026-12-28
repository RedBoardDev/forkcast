import { ERROR_CODES } from "@forkcast/core/contracts";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { renderError } from "../../kit/errors/render-error";

export const errorHandler = fp(
  async (app: FastifyInstance) => {
    app.setErrorHandler((error, request, reply) => {
      const rendered = renderError(error, request.id);
      if (rendered.status >= 500) request.log.error({ err: error }, "request failed");
      else
        request.log.info(
          { code: rendered.body.code, details: rendered.body.details },
          "request rejected",
        );
      return reply.status(rendered.status).send(rendered.body);
    });

    app.setNotFoundHandler((request, reply) =>
      reply.status(404).send({
        code: ERROR_CODES.NOT_FOUND,
        message: "Route not found",
        requestId: request.id,
      }),
    );

    app.addHook("onSend", async (request, reply) => {
      reply.header("x-request-id", request.id);
    });
  },
  { name: "error-handler" },
);
