import type { FastifyInstance, FastifyReply } from "fastify";
import fp from "fastify-plugin";

declare module "fastify" {
  interface FastifyReply {
    ok(body: unknown): FastifyReply;
    created(body: unknown): FastifyReply;
    accepted(body: unknown): FastifyReply;
    noContent(): FastifyReply;
  }
}

export const replies = fp(
  async (app: FastifyInstance) => {
    app.decorateReply("ok", function (this: FastifyReply, body: unknown) {
      return this.status(200).send(body);
    });
    app.decorateReply("created", function (this: FastifyReply, body: unknown) {
      return this.status(201).send(body);
    });
    app.decorateReply("accepted", function (this: FastifyReply, body: unknown) {
      return this.status(202).send(body);
    });
    app.decorateReply("noContent", function (this: FastifyReply) {
      return this.status(204).send();
    });
  },
  { name: "replies" },
);
