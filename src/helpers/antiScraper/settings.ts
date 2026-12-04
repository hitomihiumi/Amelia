import { prisma } from "../../database";
import {
  type AntiScraperSettings,
  type ScraperConfig,
  normalizeAntiScraperSettings,
  normalizeScraperConfig,
} from "../../types/helpers/AntiScraperSchema";

/**
 * Settings of the servers that have the anti-scraper on, kept in memory.
 *
 * Every message and voice event checks them, so reading the database each time is out of the
 * question. The list is reloaded every minute (the dashboard writes the same column) and at once
 * when a command changes it.
 */
const RELOAD_MS = 60_000;

let enabled = new Map<string, AntiScraperSettings>();
let config: ScraperConfig = normalizeScraperConfig({});
let loadedAt = 0;
let loading: Promise<void> | null = null;

async function load(): Promise<void> {
  const [guilds, global] = await Promise.all([
    prisma.guild.findMany({
      where: { antiScraper: { path: ["enabled"], equals: true } },
      select: { id: true, antiScraper: true },
    }),
    prisma.globalConfig.findUnique({ where: { id: "global" }, select: { scraperConfig: true } }),
  ]);

  enabled = new Map(
    guilds.map((guild) => [guild.id, normalizeAntiScraperSettings(guild.antiScraper)]),
  );
  config = normalizeScraperConfig(global?.scraperConfig);
  loadedAt = Date.now();
}

/** Reload now; concurrent callers share one query. */
export function reloadAntiScraperSettings(): Promise<void> {
  if (!loading) {
    loading = load()
      .catch((error) => console.error("[AntiScraper] Failed to load the settings:", error))
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

async function fresh(): Promise<void> {
  if (Date.now() - loadedAt > RELOAD_MS) await reloadAntiScraperSettings();
}

/** Settings of a server, or `null` when the anti-scraper is off there. */
export async function antiScraperSettings(guildId: string): Promise<AntiScraperSettings | null> {
  await fresh();
  return enabled.get(guildId) ?? null;
}

/** Synchronous variant for hot paths: may be up to a minute old. */
export function cachedAntiScraperSettings(guildId: string): AntiScraperSettings | null {
  if (Date.now() - loadedAt > RELOAD_MS) void reloadAntiScraperSettings();
  return enabled.get(guildId) ?? null;
}

export async function enabledAntiScraperGuilds(): Promise<Map<string, AntiScraperSettings>> {
  await fresh();
  return enabled;
}

export async function scraperConfig(): Promise<ScraperConfig> {
  await fresh();
  return config;
}

/** Read the stored settings of any server, enabled or not. */
export async function readAntiScraperSettings(guildId: string): Promise<AntiScraperSettings> {
  const row = await prisma.guild.findUnique({
    where: { id: guildId },
    select: { antiScraper: true },
  });
  return normalizeAntiScraperSettings(row?.antiScraper);
}

export async function writeAntiScraperSettings(
  guildId: string,
  settings: AntiScraperSettings,
): Promise<void> {
  await prisma.guild.upsert({
    where: { id: guildId },
    update: { antiScraper: settings as any },
    create: { id: guildId, antiScraper: settings as any },
  });
  await reloadAntiScraperSettings();
}
