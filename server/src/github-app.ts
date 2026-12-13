/**
 * Acting as a GitHub App. An App is the right identity for anything automated on a
 * repository: the escrow bot, and agents that contribute. Its comments and pull
 * requests show as `slug[bot]`.
 */
import { createSign } from "node:crypto";

export interface AppCredentials {
  /** What this App is for in a run: "bot" or "agent-1", "agent-2"... */
  key: string;
  id: number;
  slug: string;
  pem: string;
  installationId?: number;
  /** The numeric id of the App's bot user, used in its commit email. */
  botUserId?: number;
}

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");

/** A short-lived token that proves "I am this App", signed with its private key. */
export function appJwt(app: Pick<AppCredentials, "id" | "pem">, now = Math.floor(Date.now() / 1000)): string {
  const body = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({ iat: now - 30, exp: now + 540, iss: String(app.id) }))}`;
  return `${body}.${createSign("RSA-SHA256").update(body).sign(app.pem).toString("base64url")}`;
}

async function asApp<T>(app: AppCredentials, method: string, path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { authorization: `Bearer ${appJwt(app)}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "journeyman" },
  });
  if (!res.ok) throw new Error(`${method} ${path} as ${app.slug}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** The App's installation on a repository, or null if it is not installed there yet. */
export async function findInstallation(app: AppCredentials, owner: string, repo: string): Promise<number | null> {
  try {
    return (await asApp<{ id: number }>(app, "GET", `/repos/${owner}/${repo}/installation`)).id;
  } catch (err) {
    if (String(err).includes(": 404 ")) return null;
    throw err;
  }
}

/** A token for acting on the repositories the App is installed on. Good for one hour. */
export async function installationToken(app: AppCredentials): Promise<string> {
  if (!app.installationId) throw new Error(`${app.slug} is not installed on the repository yet`);
  return (await asApp<{ token: string }>(app, "POST", `/app/installations/${app.installationId}/access_tokens`)).token;
}

export const botLogin = (app: Pick<AppCredentials, "slug">) => `${app.slug}[bot]`;
export const botEmail = (app: Pick<AppCredentials, "slug" | "botUserId">) => `${app.botUserId ?? 0}+${app.slug}[bot]@users.noreply.github.com`;
