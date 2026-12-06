import { Guild as PrismaGuild } from "@prisma/client";
import { Guild as DiscordGuild } from "discord.js";
import { prisma } from "./prisma";
import { Client } from "discord.js";
import { DBUser } from "./DBUser";
import { DBHistory } from "./DBHistory";
import { GuildPathMap, GuildFieldMap } from "./mappings/GuildMapping";

/**
 * Type-safe paths for Guild data access
 */
type GuildPath =
  | "settings.prefix"
  | "settings.language"
  | "utils.join_to_create.enabled"
  | "utils.join_to_create.channel"
  | "utils.join_to_create.category"
  | "utils.join_to_create.default_name"
  | "utils.join_to_create.mode"
  | "utils.counter.enabled"
  | "utils.counter.category"
  | "utils.counter.channels"
  | "utils.levels.enabled"
  | "utils.levels.ignore_channels"
  | "utils.levels.ignore_roles"
  | "utils.levels.level_roles"
  | "utils.components.modals"
  | "utils.components.embed"
  | "utils.components.buttons"
  | "utils.components.selectMenus"
  | "utils.components.scenarios"
  | "economy.currency.emoji"
  | "economy.currency.id"
  | "moderation.moderation_roles"
  | "moderation.sequences.case"
  | "permissions.commands"
  | string; // Allow any string for flexibility

/**
 * Type inference for Guild paths
 */
type PathValue<T extends GuildPath> = T extends "settings.prefix"
  ? string
  : T extends "settings.language"
    ? string
    : T extends "utils.join_to_create.enabled"
      ? boolean
      : T extends "utils.join_to_create.channel"
        ? string | null
        : T extends "utils.join_to_create.category"
          ? string | null
          : T extends "utils.join_to_create.default_name"
            ? string
            : T extends "utils.counter.enabled"
              ? boolean
              : T extends "utils.counter.channels"
                ? any
                : T extends "utils.levels.enabled"
                  ? boolean
                  : T extends "utils.levels.ignore_channels"
                    ? string[]
                    : T extends "utils.levels.ignore_roles"
                      ? string[]
                      : T extends "utils.components.modals"
                        ? any[]
                        : T extends "moderation.moderation_roles"
                          ? string[]
                          : T extends "moderation.sequences.case"
                            ? number
                            : T extends "permissions.commands"
                              ? any
                              : any;

/**
 * Database Guild wrapper with type-safe access.
 * All schema paths live in PostgreSQL; only temp.* paths are served by TempCache (Redis).
 */
export class DBGuild {
  public client: Client;
  public guild: DiscordGuild;
  public history: DBHistory;
  private data: PrismaGuild | null = null;

  constructor(client: Client, guild: DiscordGuild) {
    this.client = client;
    this.guild = guild;
    this.history = new DBHistory(client, guild);
  }

  /**
   * Initialize and ensure guild exists in database
   */
  private async ensureGuild(): Promise<PrismaGuild> {
    if (this.data) return this.data;

    this.data = await prisma.guild.upsert({
      where: { id: this.guild.id },
      update: {},
      create: {
        id: this.guild.id,
      },
    });

    return this.data;
  }

  /**
   * Read only the columns a path needs. One SELECT, no upsert: the row is created
   * lazily (`ensureGuild`) only when it does not exist yet.
   */
  private async readColumns(fields: string[]): Promise<Record<string, any> | null> {
    if (fields.length === 0) return {};
    const select = Object.fromEntries(fields.map((field) => [field, true]));
    const where = { id: this.guild.id };

    const row = (await prisma.guild.findUnique({ where, select })) as Record<string, any> | null;
    if (row) return row;

    // First visit of a guild the bot has not stored yet: create it with defaults, then read.
    await this.ensureGuild();
    return (await prisma.guild.findUnique({ where, select })) as Record<string, any> | null;
  }

  /** Every column a (possibly nested) parent path resolves to. */
  private collectFields(parentPath: string, children: string[], out: Set<string>): void {
    for (const childKey of children) {
      const childPath = `${parentPath}.${childKey}`;
      const childInfo = GuildPathMap[childPath];
      if (!childInfo) continue;

      if (childInfo.children && childInfo.children.length > 0) {
        this.collectFields(childPath, childInfo.children, out);
      } else if (childInfo.field) {
        out.add(childInfo.field);
      }
    }
  }

  /** For a path: the columns it needs and how to pull its value out of a row holding them. */
  private planRead(path: string): {
    fields: string[];
    pick: (data: Record<string, any>) => any;
  } {
    const pathInfo = GuildPathMap[path];

    if (pathInfo && pathInfo.children) {
      // Parent path: only the child columns, not the whole (very wide) row.
      const fields = new Set<string>();
      this.collectFields(path, pathInfo.children, fields);
      return {
        fields: [...fields],
        pick: (data) => this.collectChildValues(path, pathInfo.children!, data),
      };
    }

    // Leaf path, or a dynamic path inside a JSON column.
    const { field, remainingKeys } = this.resolveWritePath(path);
    return {
      fields: [field],
      pick: (data) =>
        remainingKeys.length > 0 ? this.extractValue(data[field], remainingKeys) : data[field],
    };
  }

  /**
   * Get value by path with type inference
   * Supports parent paths (e.g., "utils.join_to_create" returns all JTC fields)
   */
  public async get<T extends GuildPath>(path: T): Promise<PathValue<T>> {
    const { fields, pick } = this.planRead(path);
    const data = await this.readColumns(fields);
    if (!data) return null as any;
    return pick(data) as PathValue<T>;
  }

  /**
   * Get several paths with ONE query. Code that needs a handful of settings for one event
   * uses this instead of awaiting `get` per path. Values come back in the order of `paths`.
   */
  public async getMany(paths: string[]): Promise<any[]> {
    const plans = paths.map((path) => this.planRead(path));
    const fields = [...new Set(plans.flatMap((plan) => plan.fields))];
    const data = await this.readColumns(fields);
    if (!data) return paths.map(() => null);
    return plans.map((plan) => plan.pick(data));
  }

  /**
   * Write columns in ONE statement. `upsert` covers the first save of a guild the bot has not
   * stored yet, so there is no separate "make sure the row exists" round trip.
   */
  private async writeColumns(data: Record<string, any>): Promise<void> {
    if (Object.keys(data).length === 0) return;
    await prisma.guild.upsert({
      where: { id: this.guild.id },
      update: data,
      create: { id: this.guild.id, ...data },
    });
    this.data = null;
  }

  /** Resolve a path to its column and the keys left inside that (JSON) column. */
  private resolveWritePath(path: string): { field: string; remainingKeys: string[] } {
    const directField = GuildFieldMap[path];
    if (directField) return { field: directField, remainingKeys: [] };

    const keys = path.split(".");
    for (let i = keys.length - 1; i > 0; i--) {
      const parentField = GuildFieldMap[keys.slice(0, i).join(".")];
      if (parentField) return { field: parentField, remainingKeys: keys.slice(i) };
    }

    throw new Error(
      `Unknown guild path: ${path}. Please regenerate mappings with 'npm run generate:schema'`,
    );
  }

  /**
   * Turn path/value pairs into one column update. Several paths that land in the same JSON
   * column are merged, and a column is read only when a nested key is written.
   */
  private async buildUpdate(entries: Array<[string, any]>): Promise<Record<string, any>> {
    const updateData: Record<string, any> = {};
    const nested: Array<{ field: string; keys: string[]; value: any }> = [];

    for (const [path, value] of entries) {
      const pathInfo = GuildPathMap[path];
      if (pathInfo && pathInfo.children && pathInfo.children.length > 0) {
        // Parent path: every child column goes into the same update.
        if (value && typeof value === "object") {
          this.collectFieldUpdates(path, pathInfo.children, value, updateData);
        }
        continue;
      }

      const { field, remainingKeys } = this.resolveWritePath(path);
      if (remainingKeys.length === 0) updateData[field] = value;
      else nested.push({ field, keys: remainingKeys, value });
    }

    if (nested.length > 0) {
      const fields = [...new Set(nested.map((item) => item.field))].filter(
        (field) => !(field in updateData),
      );
      const current = fields.length > 0 ? ((await this.readColumns(fields)) ?? {}) : {};
      for (const { field, keys, value } of nested) {
        const base = field in updateData ? updateData[field] : current[field];
        updateData[field] = this.setNestedValue(base || {}, keys, value);
      }
    }

    return updateData;
  }

  /**
   * Set value by path with type safety
   */
  public async set<T extends GuildPath>(path: T, value: PathValue<T>): Promise<void> {
    await this.writeColumns(await this.buildUpdate([[path, value]]));
  }

  /**
   * Set several paths with a single statement. Several changes of one event or one settings
   * form use this instead of awaiting one `set` after another.
   */
  public async setMany(entries: Array<[string, any]>): Promise<void> {
    await this.writeColumns(await this.buildUpdate(entries));
  }

  /**
   * Set nested value in object (immutable)
   */
  private setNestedValue(obj: any, keys: string[], value: any): any {
    if (keys.length === 0) return value;

    const result = typeof obj === "object" && obj !== null ? { ...obj } : {};
    const [currentKey, ...restKeys] = keys;

    if (restKeys.length === 0) {
      result[currentKey] = value;
    } else {
      result[currentKey] = this.setNestedValue(result[currentKey], restKeys, value);
    }

    return result;
  }

  /**
   * Atomically increment a numeric column and return the new value.
   * Used for counters that must never collide (e.g. moderation case numbers).
   */
  public async increment(path: string, by = 1): Promise<number> {
    const field = this.mapPathToField(path);

    const row = await this.updateExisting(() =>
      prisma.guild.update({
        where: { id: this.guild.id },
        data: { [field]: { increment: by } } as any,
        select: { [field]: true } as any,
      }),
    );

    this.data = null;
    return (row as any)[field] as number;
  }

  /**
   * Atomic add for direct numeric columns, returns false for composite paths
   */
  private async tryIncrement(path: string, value: number): Promise<boolean> {
    const field = GuildFieldMap[path];
    if (!field) return false;

    await this.updateExisting(() =>
      prisma.guild.update({
        where: { id: this.guild.id },
        data: { [field]: { increment: value } } as any,
      }),
    );

    this.data = null;
    return true;
  }

  /**
   * Run an UPDATE of the guild row. It almost always exists, so there is no round trip to make
   * sure of it first; only when Prisma reports that there is no such row (P2025) it is created
   * and the update runs again.
   */
  private async updateExisting<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error: any) {
      if (error?.code !== "P2025") throw error;
      await prisma.guild.upsert({
        where: { id: this.guild.id },
        update: {},
        create: { id: this.guild.id },
      });
      return await run();
    }
  }

  /**
   * Add to numeric value
   */
  public async add(path: string, value: number): Promise<void> {
    if (!(await this.tryIncrement(path, value))) {
      const current = await this.get(path as any);
      await this.set(path as any, (current as number) + value);
    }
  }

  /**
   * Subtract from numeric value
   */
  public async sub(path: string, value: number): Promise<void> {
    if (!(await this.tryIncrement(path, -value))) {
      const current = await this.get(path as any);
      await this.set(path as any, (current as number) - value);
    }
  }

  /**
   * Push to array
   */
  public async push(path: string, value: any): Promise<void> {
    const current = await this.get(path as any);
    if (Array.isArray(current)) {
      await this.set(path as any, [...current, value]);
    }
  }

  /**
   * Delete field
   */
  public async delete(path: string): Promise<void> {
    await this.set(path as any, null as any);
  }

  /**
   * Check if path exists
   */
  public async has(path: string): Promise<boolean> {
    const value = await this.get(path as any);
    return value !== null && value !== undefined;
  }

  /**
   * Get all guild data
   */
  public async all(): Promise<PrismaGuild> {
    return await this.ensureGuild();
  }

  /**
   * Get user instance
   */
  public getUser(userId: string): DBUser {
    const member = this.guild.members.cache.get(userId);
    if (!member?.user) {
      throw new Error(`Member with ID ${userId} not found in guild ${this.guild.name}.`);
    }
    return new DBUser(this.client, member.user, this.guild);
  }

  /**
   * Recursively collect child values for a parent path
   */
  private collectChildValues(parentPath: string, children: string[], data: any): any {
    const result: any = {};

    for (const childKey of children) {
      const childPath = `${parentPath}.${childKey}`;
      const childInfo = GuildPathMap[childPath];

      if (!childInfo) continue;

      if (childInfo.children && childInfo.children.length > 0) {
        // This child is also a parent, recurse
        result[childKey] = this.collectChildValues(childPath, childInfo.children, data);
      } else if (childInfo.field) {
        // This is a leaf node with a direct field mapping
        result[childKey] = data[childInfo.field as keyof typeof data];
      }
    }

    return result;
  }

  /**
   * Recursively collect field updates from nested value object
   */
  private collectFieldUpdates(
    parentPath: string,
    children: string[],
    value: any,
    updateData: Record<string, any>,
  ): void {
    for (const childKey of children) {
      const childPath = `${parentPath}.${childKey}`;
      const childInfo = GuildPathMap[childPath];
      const childValue = value[childKey];

      if (childValue === undefined) continue;

      if (!childInfo) continue;

      if (childInfo.children && childInfo.children.length > 0) {
        // This child is also a parent, recurse
        this.collectFieldUpdates(childPath, childInfo.children, childValue, updateData);
      } else if (childInfo.field) {
        // This is a leaf node with a direct field mapping
        updateData[childInfo.field] = childValue;
      }
    }
  }

  /**
   * Map dot-notation path to Prisma field using auto-generated mapping
   */
  private mapPathToField(path: string): string {
    const field = GuildFieldMap[path];

    if (!field) {
      throw new Error(
        `Unknown guild path: ${path}. Please regenerate mappings with 'npm run generate:schema'`,
      );
    }

    return field;
  }

  /**
   * Extract nested value from object
   */
  private extractValue(obj: any, keys: string[]): any {
    if (keys.length === 0 || !obj) return obj;

    // For JSON fields
    if (typeof obj === "object" && keys.length > 0) {
      return keys.reduce((acc, key) => acc?.[key], obj);
    }

    return obj;
  }
}
