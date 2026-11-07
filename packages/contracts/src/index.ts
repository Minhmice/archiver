export type Role = "lead" | "designer" | "task-giver" | "client";
export type ProjectId = string & { readonly __brand: "ProjectId" };
export type AssetId = string & { readonly __brand: "AssetId" };
export type BoardItemId = string & { readonly __brand: "BoardItemId" };
export type IngestMode = "normal" | "optimize";

export interface CommandEnvelope<TType extends string = string, TPayload = unknown> {
  commandId: string;
  projectId: ProjectId;
  type: TType;
  payload: TPayload;
}
