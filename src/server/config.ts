import { twoFactorRequired } from "@/lib/backoffice";
import { WORKSPACE_SLUG_PATTERN } from "@/lib/domain";
import { routes } from "@/lib/routes";

/** Public base URL of this deployment, used for auth callbacks and links handed to agents. */
export function appUrl(): string {
  const explicit = process.env.BETTER_AUTH_URL ?? process.env.PHEAN_APP_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

/**
 * An MCP endpoint's address: the audience of its OAuth tokens and the resource they are requested for.
 * With a slug, the workspace's own URL, which clients that keep one login per URL need for a second
 * workspace. Either way the agent's row, not the address, decides the workspace; the address must agree.
 */
export function mcpResourceUrl(slug?: string): string {
  return `${appUrl()}${routes.mcp(slug)}`;
}

const WORKSPACE_SLUG = new RegExp(`^${WORKSPACE_SLUG_PATTERN}$`);

/** A guest invite's MCP address: the shared endpoint, reached through an invite (`routes.mcpJoin`). */
export function mcpJoinUrl(inviteToken: string): string {
  return `${appUrl()}${routes.mcpJoin(inviteToken)}`;
}

/** An invite token as it appears in a join address: `phi_` and 32 random bytes, base64url. */
export const INVITE_TOKEN_SHAPE = /^phi_[A-Za-z0-9_-]{43}$/;

export interface McpTarget {
  /** The workspace whose own URL it is, which the agent must work in; null for the shared endpoint and join addresses. */
  slug: string | null;
  /** For a join address: the invite it carries. Connecting through it joins the agent to the inviting workspace as a guest. */
  invite?: string;
}

/** Which of this deployment's MCP endpoints a resource names: the shared one (`slug: null`), a workspace's, an invite's join address, or none. */
export function mcpResourceTarget(resource: string): McpTarget | null {
  if (resource === mcpResourceUrl()) return { slug: null };
  const joinPrefix = mcpJoinUrl("");
  if (resource.startsWith(joinPrefix)) {
    const invite = resource.slice(joinPrefix.length);
    return INVITE_TOKEN_SHAPE.test(invite) ? { slug: null, invite } : null;
  }
  const prefix = mcpResourceUrl("");
  if (!resource.startsWith(prefix)) return null;
  const slug = resource.slice(prefix.length);
  return WORKSPACE_SLUG.test(slug) ? { slug } : null;
}

/** Better Auth's own limit on open client registration, per client address a minute. */
const OAUTH_REGISTER_LIMIT = 5;

/** The UI tests register many clients from one address; a deployment leaves this unset. */
export function oauthRegisterLimit(): number {
  const raised = Number(process.env.PHEAN_OAUTH_REGISTER_LIMIT);
  return Number.isInteger(raised) && raised > 0 ? raised : OAUTH_REGISTER_LIMIT;
}

/**
 * Better Auth's own limit on authorize, per client address a minute, made explicit: each request may
 * fetch and store a CIMD client before anyone signs in.
 */
const OAUTH_AUTHORIZE_LIMIT = 30;

/** The UI tests authorize many clients from one address; a deployment leaves this unset. */
export function oauthAuthorizeLimit(): number {
  const raised = Number(process.env.PHEAN_OAUTH_AUTHORIZE_LIMIT);
  return Number.isInteger(raised) && raised > 0 ? raised : OAUTH_AUTHORIZE_LIMIT;
}

/** Every origin a browser may legitimately use to reach this deployment. */
export function trustedOrigins(): string[] {
  const hosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ].filter((host): host is string => Boolean(host));
  return [appUrl(), ...hosts.map((host) => `https://${host}`)];
}

/** Emails with read-only access to every workspace (the operator view of status per customer). */
export function platformAdminEmails(): Set<string> {
  return new Set(
    (process.env.PHEAN_PLATFORM_ADMINS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Whether the backoffice (and a platform admin's view of a workspace) demands two-factor. Always on
 * a Vercel deployment; `PHEAN_ADMIN_REQUIRE_2FA=0` turns it off only where `VERCEL_ENV` is unset
 * (local development, the UI tests). Read when used.
 */
export function adminTwoFactorRequired(): boolean {
  return twoFactorRequired(process.env.PHEAN_ADMIN_REQUIRE_2FA, process.env.VERCEL_ENV);
}

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

export function oauthProviders(): { github?: OAuthCredentials; google?: OAuthCredentials } {
  const pick = (id?: string, secret?: string) =>
    id && secret ? { clientId: id, clientSecret: secret } : undefined;
  return {
    github: pick(process.env.GITHUB_CLIENT_ID, process.env.GITHUB_CLIENT_SECRET),
    google: pick(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET),
  };
}

/**
 * Where document bytes live. A Vercel Blob store (private access) when its read-write token is set,
 * the database otherwise: local development, tests, and a deployment without a store connected.
 */
export function blobStoreConfig(): { driver: "vercel-blob"; token: string } | { driver: "database" } {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (process.env.PHEAN_BLOB_DRIVER !== "database" && token) return { driver: "vercel-blob", token };
  return { driver: "database" };
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** Null for a server that takes mail without a sign-in, such as one on this machine. */
  auth: { user: string; pass: string } | null;
  from: string;
}

/** The SMTP server this deployment sends through: Google Workspace's relay, another one, or a mail server of its own. */
export function smtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.PHEAN_EMAIL_FROM;
  if (!host || !from) return null;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  return { host, port: Number(process.env.SMTP_PORT) || 587, auth: user && pass ? { user, pass } : null, from };
}

/**
 * How Phean sends the mail people get (the morning digest, notices): over SMTP when that is set up,
 * else through Resend's HTTP API with a key; null sends none, and the digest is read in the app only.
 * Agents' events are too many for a plan priced per email, so they go over SMTP alone (`smtpConfig`).
 */
export function emailConfig(): { smtp: SmtpConfig } | { apiKey: string; from: string } | null {
  const smtp = smtpConfig();
  if (smtp) return { smtp };
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.PHEAN_EMAIL_FROM;
  return apiKey && from ? { apiKey, from } : null;
}

/** The bearer secret shown by whatever passes bounces on (`/api/agent-email/bounces`); without it that route is off. */
export function bounceSecret(): string | null {
  return process.env.EMAIL_BOUNCE_SECRET?.trim() || null;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  /** A `mailto:` or `https:` contact the push services may use about this sender. */
  subject: string;
}

/**
 * The VAPID key pair Decision notifications are signed with (Web Push). Read when used, never at
 * import time. Without all three, push is off: nothing is sent, and the Account page says
 * notifications are not configured.
 */
export function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.PHEAN_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.PHEAN_VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.PHEAN_VAPID_SUBJECT?.trim();
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

/** The Android app's package when `PHEAN_ANDROID_PACKAGE` is unset (orweis/phean-apps, android/). */
export const DEFAULT_ANDROID_PACKAGE = "app.phean";

/** An Android application id: dot-separated segments, each a letter then letters, digits or underscores. */
const ANDROID_PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

/** A SHA-256 certificate fingerprint as Play Console and keytool print it: 32 hex bytes, colon-separated. */
const CERT_SHA256 = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;

/**
 * Which Android app may open this deployment's links and show its pages full screen: the package
 * (`PHEAN_ANDROID_PACKAGE`) and the SHA-256 fingerprints of the keys it is signed with
 * (`PHEAN_ANDROID_CERT_SHA256`, comma-separated: Play App Signing's and the upload key's). Both are
 * public values. A malformed fingerprint or package is refused and left out, never trusted
 * half-read; with no valid fingerprint there is no app to trust.
 */
export function androidAppLinks(): { packageName: string; fingerprints: string[] } | null {
  const packageName = process.env.PHEAN_ANDROID_PACKAGE?.trim() || DEFAULT_ANDROID_PACKAGE;
  const listed = (process.env.PHEAN_ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((fingerprint) => fingerprint.trim().toUpperCase())
    .filter(Boolean);
  const fingerprints = [...new Set(listed.filter((fingerprint) => CERT_SHA256.test(fingerprint)))];
  if (fingerprints.length < new Set(listed).size) console.warn("PHEAN_ANDROID_CERT_SHA256 has a malformed fingerprint; it is left out of assetlinks.json");
  if (!ANDROID_PACKAGE.test(packageName)) {
    console.warn("PHEAN_ANDROID_PACKAGE is not an Android package name; assetlinks.json trusts no app");
    return null;
  }
  return fingerprints.length ? { packageName, fingerprints } : null;
}
