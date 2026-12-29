/*
  Demo mode only: the morning-call situation, and putting the sample data back.
*/
import { setDemoCheck } from "../../actions/morningCall.ts";
import { Failure } from "../../lib/errors.ts";
import type { App } from "../app.ts";
import type { Routes } from "../request.ts";

export function demoRoutes({ store, demo, openFamily }: App): Routes {
  return {
    "/demo/check": async ({ input, needFamily, fresh }) => {
      if (!demo) throw new Failure(404, "Not found.");
      const open = needFamily();
      await store.transaction(() => setDemoCheck(store, open, input.check));
      return fresh();
    },

    "/demo/reset": async (r) => {
      if (!demo) throw new Failure(404, "Not found.");
      await store.reset();
      r.family = await openFamily(r.user, r.family);
      return r.fresh();
    },
  };
}
