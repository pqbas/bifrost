import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { API_TICKET_PARAM, API_TOKEN_HEADER } from "@bifrost/shared";
import { Forbidden, Unauthorized, UnsupportedMedia } from "../../shared/errors.js";

export const TICKET_TTL_MS = 30_000;
const TICKETS_MAX = 256;
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const OWN_SITES = new Set(["same-origin", "none"]);

const randomSecret = (): string => randomBytes(32).toString("base64url");
const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

export interface AccessPolicy {
  port: number;
  extraOrigins?: string[];
}

export interface AccessRequest {
  method: string;
  path: string;
  header: (name: string) => string | undefined;
  query: (name: string) => string | undefined;
}

export class ApiAccess {
  readonly #token: string;
  readonly #tokenDigest: Buffer;
  readonly #tickets = new Map<string, number>();
  readonly #hosts: Set<string>;
  readonly #origins: Set<string>;

  constructor(
    policy: AccessPolicy,
    token: string = randomSecret(),
    private readonly now: () => number = Date.now,
  ) {
    this.#token = token;
    this.#tokenDigest = digest(token);
    this.#hosts = new Set(LOOPBACK_HOSTS.map((h) => `${h}:${policy.port}`));
    this.#origins = new Set([...[...this.#hosts].map((h) => `http://${h}`), ...(policy.extraOrigins ?? [])]);
  }

  revealToken(): string {
    return this.#token;
  }

  toJSON(): string {
    return "[ApiAccess]";
  }

  hostAllowed(host: string | undefined): boolean {
    return host !== undefined && this.#hosts.has(host.toLowerCase());
  }

  originAllowed(origin: string): boolean {
    return this.#origins.has(origin);
  }

  tokenMatches(value: string | undefined): boolean {
    return value !== undefined && value !== "" && timingSafeEqual(digest(value), this.#tokenDigest);
  }

  issueTicket(): string {
    this.prune();
    if (this.#tickets.size >= TICKETS_MAX) this.#tickets.delete(this.#tickets.keys().next().value as string);
    const ticket = randomSecret();
    this.#tickets.set(ticket, this.now() + TICKET_TTL_MS);
    return ticket;
  }

  redeemTicket(ticket: string | undefined): boolean {
    if (!ticket) return false;
    const expires = this.#tickets.get(ticket);
    if (expires === undefined) return false;
    this.#tickets.delete(ticket);
    return expires > this.now();
  }

  private prune(): void {
    const now = this.now();
    for (const [ticket, expires] of this.#tickets) if (expires <= now) this.#tickets.delete(ticket);
  }

  screen(req: AccessRequest): void {
    if (!this.hostAllowed(req.header("host"))) throw new Forbidden("Host no permitido: Bifrost solo atiende en 127.0.0.1, localhost o [::1] en su propio puerto.");
    if (req.path !== "/api" && !req.path.startsWith("/api/")) return;
    const site = req.header("sec-fetch-site");
    if (site !== undefined && !OWN_SITES.has(site)) throw new Forbidden("Petición de otro sitio rechazada.");
    if (!SAFE_METHODS.has(req.method)) {
      const origin = req.header("origin");
      if (origin !== undefined && !this.originAllowed(origin)) throw new Forbidden("Origin no permitido.");
      const type = req.header("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (type !== "application/json") throw new UnsupportedMedia("Content-Type debe ser application/json.");
    }
    if (this.tokenMatches(req.header(API_TOKEN_HEADER))) return;
    if (req.method === "GET" && this.redeemTicket(req.query(API_TICKET_PARAM))) return;
    throw new Unauthorized("Falta el token de Bifrost o no es válido.");
  }
}
