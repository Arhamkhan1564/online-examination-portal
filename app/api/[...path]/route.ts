import { env } from "cloudflare:workers";
import { api } from "../../../exam/api.mjs";
export const GET = (request: Request) => api(request, env);
export const POST = GET;
