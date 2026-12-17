import { NodeGraph } from "./NodeGraph";
import type { GraphAsset } from "./NodeGraph";
import type { WorkflowController } from "./useWorkflow";

export interface WorkflowPanelProps {
  controller: WorkflowController;
  assets: GraphAsset[];
  archived: boolean;
  onAttachAsset: (assetId: string) => void;
}

export function WorkflowPanel({ controller, assets, archived, onAttachAsset }: WorkflowPanelProps) {
  const { workflow, graph, definitions, dirty, stale, branches, currentBranchId, loading, busy, error, notice } = controller;
  const frozen = archived || busy;
  const statusLine = dirty ? "Unsaved changes." : notice || (workflow ? `Revision ${workflow.revision}` : "");

  return (
    <section className="studio-workflow" aria-label="Workflow">
      <header className="studio-gallery-head">
        <h2>Workflow</h2>
        <div className="studio-actions">
          <button className="btn btn-primary btn-sm" type="button" disabled={frozen || !dirty || stale} onClick={() => void controller.save()}>Save workflow</button>
          <button className="btn btn-ghost btn-sm" type="button" disabled={busy || !dirty} onClick={controller.discard}>Discard changes</button>
        </div>
      </header>
      {archived && <p className="studio-status">This campaign is archived. The workflow is read-only.</p>}
      <p className="studio-status" role="status" aria-live="polite">{statusLine}</p>
      {error && <p className="studio-error" role="alert">{error}</p>}
      {stale && <p className="studio-error" role="alert">The workflow changed on the server after you started editing, so saving would overwrite it. Discard your changes to continue from the latest revision.</p>}
      {workflow && (
        <div className="studio-branches">
          <div className="field studio-branch-select">
            <label htmlFor="studio-branch">Branch</label>
            <select id="studio-branch" value={currentBranchId ?? ""} disabled={frozen || dirty || branches.length === 0} onChange={event => void controller.switchBranch(event.target.value)}>
              {currentBranchId === null && <option value="">No branch selected</option>}
              {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </div>
          <button className="btn btn-secondary btn-sm" type="button" disabled={frozen || dirty} onClick={() => void controller.createBranch()}>Create branch</button>
          <button className="btn btn-ghost btn-sm" type="button" disabled={busy} onClick={() => void controller.reload()}>Reload latest</button>
        </div>
      )}
      {dirty && <p className="studio-hint">Save or discard your changes before creating or switching branches.</p>}
      {loading && <p className="studio-status" role="status">Loading workflow…</p>}
      {!loading && !workflow && !error && <p className="studio-empty">No workflow yet. Creating the first task adds one.</p>}
      {workflow && graph && (
        <div className="studio-graph">
          <NodeGraph
            key={workflow.id}
            graph={graph}
            definitions={definitions}
            assets={assets}
            readOnly={frozen}
            onChange={controller.change}
            onAttachAsset={onAttachAsset}
            onBranch={nodeId => void controller.createBranch(nodeId)}
          />
        </div>
      )}
    </section>
  );
}
