import { describe, expect, it } from "vitest";
import type { AssetId, BoardItemId, CommandEnvelope, IngestMode, ProjectId, Role } from "./index.js";

describe("shared contracts", () => {
  it("exposes expected domain aliases and command envelope shape", () => {
    const role: Role = "client";
    const mode: IngestMode = "copy";
    const command: CommandEnvelope<"asset.add", { assetId: AssetId; boardItemId: BoardItemId }> = {
      commandId: "command-1",
      projectId: "project-1" as ProjectId,
      type: "asset.add",
      payload: { assetId: "asset-1" as AssetId, boardItemId: "item-1" as BoardItemId },
    };

    expect([role, mode, command.type]).toEqual(["client", "copy", "asset.add"]);
  });
});
