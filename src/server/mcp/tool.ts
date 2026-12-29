import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";

import type { Actor, Ctx } from "../domain/context";
import { isDomainError } from "../domain/errors";
import { can, type Action } from "../domain/policy";
import type { ServiceFn } from "../domain/service";
import { withUrls } from "./links";

/** A domain context plus what tools need to link humans back to the web app. */
export interface ToolContext extends Ctx {
  /** Absolute URL for an in-app path, on the origin the agent connected to. */
  url: (path: string) => string;
  /** When the calling agent's access lapses; null for a key. */
  accessEndsAt: Date | null;
}

export interface PheanTool {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  annotations: ToolAnnotations;
  adminOnly?: boolean;
  needs?: Action;
  execute: (ctx: ToolContext, input: unknown) => Promise<CallToolResult>;
}

/**
 * Whether an actor is offered a tool: management tools need `agent:manage`, one that `needs` an
 * action needs that, anything else that is not read-only needs `task:write`, and read-only tools are open to every level.
 */
export function toolAllowed(tool: PheanTool, actor: Actor): boolean {
  if (tool.adminOnly) return can(actor, "agent:manage");
  if (tool.needs) return can(actor, tool.needs);
  return tool.annotations.readOnlyHint === true || can(actor, "task:write");
}

interface ToolMeta {
  name: string;
  title: string;
  description: string;
  /** Read-only tools never change workspace state. */
  readOnly?: boolean;
  /** Agent management: only agents with `agent:manage` (Admin access) are offered or may call it. */
  adminOnly?: boolean;
  /** What it takes, when that is not `task:write`: a change every level may make about itself. */
  needs?: Action;
  /** Destructive tools remove information (as opposed to adding or updating it). */
  destructive?: boolean;
}

interface ToolSpec<S extends z.ZodObject, O extends object> extends ToolMeta {
  input: S;
  run: (ctx: ToolContext, input: z.output<S>) => Promise<O>;
  /** Text shown to the model; defaults to the JSON of the result. */
  format?: (output: O) => string;
}

/** Declares an MCP tool. Input arrives already validated against `input` by the SDK. */
export function defineTool<S extends z.ZodObject, O extends object>(spec: ToolSpec<S, O>): PheanTool {
  return {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    inputSchema: spec.input,
    ...(spec.adminOnly && { adminOnly: true }),
    ...(spec.needs && { needs: spec.needs }),
    annotations: {
      title: spec.title,
      readOnlyHint: spec.readOnly ?? false,
      destructiveHint: spec.destructive ?? false,
      openWorldHint: false,
    },
    execute: async (ctx, input) => {
      try {
        // Everything a person can open carries its link, so agents can share the exact thing.
        const output = withUrls(await spec.run(ctx, input as z.output<S>), ctx.tenant.slug, ctx.url);
        return toolResult(output, spec.format?.(output));
      } catch (error) {
        return toolError(error);
      }
    },
  };
}

/**
 * A tool that is one domain service: its input is the service's schema. With `key`, the output
 * arrives named (`{ task }`, `{ goals }`), so an agent reads what it got; without, the service's
 * own result object is the tool result.
 */
export function serviceTool<S extends z.ZodObject, O>(spec: ToolMeta & { service: ServiceFn<S, O>; key: string }): PheanTool;
export function serviceTool<S extends z.ZodObject, O extends object>(spec: ToolMeta & { service: ServiceFn<S, O> }): PheanTool;
export function serviceTool<S extends z.ZodObject, O>({ service, key, ...meta }: ToolMeta & { service: ServiceFn<S, O>; key?: string }): PheanTool {
  return defineTool({
    ...meta,
    input: service.schema,
    run: async (ctx, input) => {
      // Already-parsed input parses to itself, so handing it to the (self-validating) service is safe.
      const output = await service(ctx, input as z.input<S>);
      return key ? { [key]: output } : (output as object);
    },
  });
}

export function toolResult(output: object, text = JSON.stringify(output)): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: output as Record<string, unknown>,
  };
}

/** Expected failures carry an actionable message; anything else is logged and kept opaque. */
export function toolError(error: unknown): CallToolResult {
  if (isDomainError(error)) {
    return { isError: true, content: [{ type: "text", text: `${error.code}: ${error.message}` }] };
  }
  console.error("Phean MCP tool failed", error);
  return { isError: true, content: [{ type: "text", text: "internal_error: Phean could not complete this request." }] };
}
