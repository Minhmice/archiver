import { useState } from "react";
import type { StudioEvent, StudioPreview, StudioRun } from "../api";

export interface PreviewGalleryProps {
  previews: StudioPreview[];
  runs: StudioRun[];
  events: StudioEvent[];
  names: Record<string, string>;
  mediaUrl: (previewId: string) => string;
  canSave: boolean;
  /** Saves each id; resolves to a map of failed ids to messages. */
  onSave: (ids: string[]) => Promise<Record<string, string>>;
}

const KIND_LABEL = { observation: "Observation", inference: "Inference", recommendation: "Recommendation" } as const;

export function PreviewGallery({ previews, runs, events, names, mediaUrl, canSave, onSave }: PreviewGalleryProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");

  const iterationOf = new Map(runs.map(run => [run.id, run.iteration]));
  const groups = new Map<number, StudioPreview[]>();
  for (const preview of previews) {
    const iteration = iterationOf.get(preview.runId) ?? 0;
    groups.set(iteration, [...(groups.get(iteration) ?? []), preview]);
  }
  const reviews = new Map<string, Extract<StudioEvent["event"], { kind: "review_created" }>["review"]>();
  for (const { event } of events) if (event.kind === "review_created") reviews.set(event.review.previewId, event.review);

  const live = selected.filter(id => previews.some(preview => preview.id === id && !preview.savedAssetId));
  const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);

  const save = async () => {
    const ids = [...live];
    setSaving(true); setMessage(""); setFailure("");
    try {
      const failed = await onSave(ids);
      const failedIds = Object.keys(failed);
      setSelected(failedIds);
      if (failedIds.length < ids.length) setMessage(`Saved ${ids.length - failedIds.length} to Moodboard.`);
      if (failedIds.length) setFailure(`Not saved: ${[...new Set(Object.values(failed))].join("; ")}`);
    } finally { setSaving(false); }
  };

  return (
    <section className="studio-gallery" aria-label="Preview gallery">
      <header className="studio-gallery-head">
        <h2>Previews</h2>
        <button className="btn btn-primary btn-sm" type="button" disabled={!canSave || saving || live.length === 0} onClick={() => void save()}>Save to Moodboard</button>
      </header>
      <p className="studio-status" role="status" aria-live="polite">{message || `${live.length} selected`}</p>
      {failure && <p className="studio-error" role="alert">{failure}</p>}
      {previews.length === 0 && <p className="studio-empty">Previews appear here once the approved plan starts producing images. Nothing is saved until you select it.</p>}
      {[...groups].sort(([a], [b]) => a - b).map(([iteration, list]) => (
        <section className="studio-group" data-testid="preview-group" key={iteration} aria-labelledby={`studio-iter-${iteration}`}>
          <h3 id={`studio-iter-${iteration}`}>{iteration === 0 ? "Unassigned" : `Iteration ${iteration}`}</h3>
          <ul className="studio-grid">
            {list.map(preview => {
              const review = reviews.get(preview.id);
              const saved = !!preview.savedAssetId;
              return (
                <li className="studio-preview" key={preview.id}>
                  <label className="studio-preview-pick">
                    <input type="checkbox" aria-label={`Select preview ${preview.id}`} checked={live.includes(preview.id)} disabled={saved || !canSave} onChange={() => toggle(preview.id)} />
                    <img src={mediaUrl(preview.id)} alt={`Preview ${preview.id}, ${preview.width} by ${preview.height}`} loading="lazy" />
                  </label>
                  <p className="studio-meta">{preview.branchId ? `Branch ${preview.branchId} · ` : ""}{preview.width}×{preview.height}{saved ? " · Saved" : ""}</p>
                  {preview.inputAssetIds.length > 0 && <p className="studio-meta">Inputs: {preview.inputAssetIds.map(id => names[id] ?? id).join(", ")}</p>}
                  {review && (
                    <div className="studio-review">
                      {review.findings.map((finding, index) => (
                        <p key={index}><strong>{KIND_LABEL[finding.kind]}</strong> {finding.text}{finding.evidenceAssetIds.length > 0 && <span className="studio-meta"> ({finding.evidenceAssetIds.map(id => names[id] ?? id).join(", ")})</span>}</p>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
