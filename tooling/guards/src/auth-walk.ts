export interface RouteRecord {
  readonly method: string;
  readonly path: string;
  readonly auth: string | undefined;
}

const AUTH_VALUES: ReadonlySet<string> = new Set(["public", "session", "any"]);

/** Every route must declare a valid `auth`, and `public` routes must be in the allow-list. */
export const findAuthViolations = (
  routes: readonly RouteRecord[],
  publicRoutes: ReadonlySet<string>,
): string[] =>
  routes.flatMap((route) => {
    const key = `${route.method} ${route.path}`;
    if (route.auth === undefined || !AUTH_VALUES.has(route.auth)) {
      return [`${key}: missing or invalid auth`];
    }
    if (route.auth === "public" && !publicRoutes.has(key)) {
      return [`${key}: public but not in the allow-list`];
    }
    return [];
  });
