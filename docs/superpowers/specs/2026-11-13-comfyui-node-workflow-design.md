# Design Vault: AI Node Workflow & ComfyUI Generation Engine — Architecture & Product Design

## 1. Status & Intent

- **Status**: Draft spec for review.
- **Intent**: Tích hợp tính năng Studio tạo ảnh AI dạng nối node (Node-based visual workflow) vào `archiver` (Design Vault), cho phép người dùng tùy biến quy trình tạo ảnh (prompt, seed, model, sampler, image-to-image, mask inpaint, upscale, post-processing) theo ý muốn.
- **Kế thừa từ ComfyUI**:
  - Tách bạch rõ 2 biểu diễn: **UI Graph Workflow** (nodes, edges, widgets, vị trí canvas) và **API Execution DAG** (topological execution graph, node inputs/links).
  - Chuẩn hoá Node Contract (`inputs`, `outputs`, `function/execute`, `validate_inputs`, `is_changed` caching).
  - Hệ thống Event Streaming qua WebSocket (`executing`, `progress`, `preview`, `executed`, `execution_error`).
  - Nhúng metadata workflow + prompt trực tiếp vào ảnh output (PNG chunks `tEXt`/`iTXt` hoặc EXIF) và lưu trữ bền vững vào CAS storage của Archiver.

---

## 2. Các phương án kiến trúc & Lựa chọn

### Phương án A: Chỉ làm Bridge mỏng trỏ tới server ComfyUI độc lập
- **Mô tả**: Archiver chỉ dựng UI canvas nối node, khi chạy thì export JSON gửi thẳng qua API của ComfyUI Python (`POST /prompt`, `/ws`).
- **Ưu điểm**: Tận dụng 100% ecosystem custom nodes và weights của ComfyUI.
- **Nhược điểm**: Bắt buộc máy chủ phải có GPU rời + cài đặt PyTorch, CUDA, ComfyUI Python backend. Nếu người dùng chỉ muốn dùng API Cloud (Flux, OpenAI DALL-E, Gemini Imagen) thì quá nặng nề và phức tạp khi self-host trên laptop/VPS.

### Phương án B: Pure TypeScript DAG Runner trong `@archiver/server`
- **Mô tả**: Tự viết toàn bộ runtime thực thi node bằng TypeScript trên Node.js. Hỗ trợ các node gọi External AI APIs (OpenAI, Gemini, Fal.ai, BFL Flux API) và xử lý ảnh bằng Sharp.
- **Ưu điểm**: Siêu nhẹ, chạy mọi nơi (kể cả laptop không GPU), tích hợp liền mạch với SQLite và CAS của Archiver.
- **Nhược điểm**: Không tự chạy được các checkpoint cục bộ (SD1.5, SDXL, Flux.1-dev safetensors) nếu không có GPU worker.

### Phương án C: Hybrid (Archiver TS DAG Core + Native Cloud Nodes + Optional ComfyUI Worker Bridge) — LỰA CHỌN KHUYẾN NGHỊ
- **Mô tả**:
  - `@archiver/server` sở hữu Execution DAG Runner bằng TypeScript, quản lý workflow lifecycle, queue, state và lưu trữ.
  - Hỗ trợ native các Node: Text Prompt, Prompt Combine/Weight, Image Input (từ Vault), External Cloud AI (OpenAI DALL-E 3, Gemini Imagen, Flux API via fal/replicate), Image Processing (Sharp: Crop, Resize, Mask, Porter-Duff Blend, Color Adjust), và Vault Save Output.
  - Cung cấp **ComfyUI Bridge Worker**: Node đặc biệt `ComfyUIWorkflowBridge` hoặc `ComfyUILocalNode` cho phép trỏ tới instance ComfyUI (nếu có GPU) để delegate các cụm xử lý nặng (Local KSampler, Checkpoint, LoRA, ControlNet).
- **Lý do chọn**: Đáp ứng hoàn hảo triết lý của `archiver` (chạy trên laptop cũ nhẹ nhàng với API cloud, nhưng khi cắm thêm máy bàn GPU có ComfyUI thì mở khóa toàn bộ sức mạnh local diffusion).

---

## 3. Data Boundaries & Contracts (`packages/contracts`)

### 3.1. Node & Edge Data Structures
```typescript
export type NodeId = string & { readonly __brand: "NodeId" };
export type EdgeId = string & { readonly __brand: "EdgeId" };
export type WorkflowId = string & { readonly __brand: "WorkflowId" };

export type SocketDataType =
  | "STRING"
  | "INT"
  | "FLOAT"
  | "BOOLEAN"
  | "IMAGE"
  | "MASK"
  | "MODEL"
  | "CONDITIONING"
  | "LATENT"
  | "COLOR";

export interface NodeSocketDef {
  name: string;
  type: SocketDataType;
  label?: string;
  required?: boolean;
  defaultValue?: unknown;
  options?: string[]; // Dropdown options (combo)
  min?: number;
  max?: number;
  step?: number;
  multiline?: boolean;
}

export interface WorkflowNode {
  id: NodeId;
  type: string; // e.g. "PromptNode", "ExternalFluxNode", "SharpCompositeNode"
  label: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  widgetValues: Record<string, unknown>; // user-typed values (prompt, seed, steps, etc.)
}

export interface WorkflowEdge {
  id: EdgeId;
  fromNode: NodeId;
  fromSlot: string; // output socket name
  toNode: NodeId;
  toSlot: string;   // input socket name
}

export interface WorkflowGraph {
  id: WorkflowId;
  projectId: ProjectId;
  name: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  revision: number;
}
```

### 3.2. Execution Contracts & Messages
```typescript
export type RunStatus = "pending" | "running" | "completed" | "failed" | "canceled";

export interface ExecutionRunState {
  runId: string;
  workflowId: WorkflowId;
  status: RunStatus;
  progress: {
    nodeId?: NodeId;
    currentStep?: number;
    totalSteps?: number;
    percentage: number;
  };
  executingNodeId: NodeId | null;
  executedNodeIds: NodeId[];
  nodeErrors: Record<string, string>;
  outputs: Record<string, { assetId?: AssetId; url?: string; metadata?: Record<string, unknown> }>;
  error?: string;
  startedAt: string;
  completedAt?: string;
}

// WebSocket Realtime Events
export type WorkflowWSEvent =
  | { type: "run:queued"; data: { runId: string; workflowId: WorkflowId } }
  | { type: "run:node_start"; data: { runId: string; nodeId: NodeId } }
  | { type: "run:progress"; data: { runId: string; nodeId: NodeId; step: number; total: number } }
  | { type: "run:node_preview"; data: { runId: string; nodeId: NodeId; previewUrl: string } }
  | { type: "run:node_done"; data: { runId: string; nodeId: NodeId; outputs: Record<string, unknown> } }
  | { type: "run:completed"; data: { runId: string; assetIds: AssetId[] } }
  | { type: "run:error"; data: { runId: string; nodeId?: NodeId; message: string } };
```

---

## 4. SQLite Schema Extension (`apps/server/src/db/schema.ts`)

Bổ sung 3 bảng mới vào SQLite:
1. **`workflows`**:
   - `id` (TEXT PK): UUID workflow.
   - `project_id` (TEXT NOT NULL, FK `projects.id`): Gắn liền với campaign/project.
   - `name` (TEXT NOT NULL): Tên workflow (ví dụ: "Moodboard Portrait Generator").
   - `graph_json` (TEXT NOT NULL): Serialized JSON `{ nodes, edges }`.
   - `revision` (INTEGER NOT NULL DEFAULT 1).
   - `created_at`, `updated_at`.
2. **`workflow_runs`**:
   - `id` (TEXT PK): UUID execution run.
   - `workflow_id` (TEXT NOT NULL, FK `workflows.id`).
   - `status` (TEXT NOT NULL): `pending` | `running` | `completed` | `failed`.
   - `prompt_snapshot` (TEXT NOT NULL): JSON snapshot của DAG lúc submit.
   - `logs` (TEXT): Log thực thi chi tiết.
   - `created_at`, `completed_at`.
3. **`asset_lineage`**:
   - `asset_id` (TEXT NOT NULL, FK `assets.id`).
   - `workflow_id` (TEXT, FK `workflows.id`).
   - `run_id` (TEXT, FK `workflow_runs.id`).
   - `node_id` (TEXT NOT NULL): Node sinh ra asset này.
   - `generation_params` (TEXT NOT NULL): JSON `{ prompt, seed, model, sampler, ... }`.

*Lưu ý bảo toàn PNG Metadata*: Nâng cấp `hydrateAsset` (`apps/server/src/ingest.ts`) để khi sinh variant WebP vẫn bảo toàn text chunk workflow trong file gốc, và lưu `generation_params` vào metadata bảng `assets`.

---

## 5. Execution Engine: Pure TS DAG Runner (`apps/server/src/workflow/`)

1. **Topological Sort & Cycle Detection**:
   - Chuyển `WorkflowGraph` thành Directed Acyclic Graph (DAG).
   - Duyệt ngược từ các Node có thuộc tính `isOutput: true` (ví dụ: `SaveToVaultNode`).
   - Phát hiện vòng lặp vô tận (Cycles) bằng giải thuật Kahn / DFS Topological Sort và báo lỗi sớm trước khi chạy.
2. **Node Signature Cache (lấy cảm hứng từ ComfyUI `CacheKeySetInputSignature`)**:
   - $\text{Signature}(Node) = \text{SHA256}(\text{NodeType} + \text{WidgetValues} + \text{InputsSignature})$.
   - Nếu signature của một Node không đổi (ví dụ: Prompt và Seed giữ nguyên), engine tái sử dụng kết quả đệm mà không cần gọi lại API AI tốn phí/thời gian.
3. **Node Registry & Core Node Catalog**:
   - **Input Nodes**:
     - `PromptNode`: Text input (Positive Prompt, Negative Prompt).
     - `VaultAssetLoaderNode`: Chọn một asset đã có trên moodboard board làm ảnh tham chiếu (Init Image cho Img2Img/ControlNet).
     - `NumberConstantNode` / `SeedNode`: Quản lý random/fixed seed, steps, CFG.
   - **Generation Nodes (Multi-Provider)**:
     - `CloudFluxNode`: Gọi BFL / Fal.ai / Replicate Flux.1 [schnell/dev].
     - `OpenAIImageNode`: Gọi gpt-image / DALL-E 3 API.
     - `GeminiImagenNode`: Gọi Google Gemini Imagen API.
     - `ComfyUIBridgeNode`: Gửi raw API prompt sang local/remote ComfyUI server (`POST /prompt`), stream WebSocket progress và tải kết quả.
   - **Processing Nodes (Sharp Engine)**:
     - `ImageResizeNode`: Resizing, scale to total pixels, aspect ratio constrain.
     - `ImageCropNode`: Crop theo tỉ lệ hoặc toạ độ.
     - `ColorAdjustNode`: Điều chỉnh brightness, contrast, saturation qua Sharp.
     - `ImageCompositeNode`: Ghép lớp alpha/Porter-Duff.
   - **Output Nodes**:
     - `SaveToVaultNode`: Tự động ingest ảnh kết quả vào CAS storage của Archiver, tạo card mới trên moodboard của project và liên kết lineage metadata.
     - `PreviewNode`: Chỉ hiển thị preview tạm trên node UI mà không lưu vĩnh viễn vào vault.

---

## 6. Frontend: Visual Node Studio Canvas (`apps/web`)

### 6.1. Tận dụng Canvas Hạ Tầng Có Sẵn
- Hiện tại `apps/web` đã có hệ toạ độ camera hoàn chỉnh (`canvas/camera.ts`): `worldToScreen`, `cameraToWorld`, `zoomAt`, panning mượt mà, và R-tree spatial index.
- **Studio Mode**: Thêm nút chuyển đổi chế độ xem trên TopBar:
  - **Moodboard View** (hiện tại): Infinite Board sắp xếp ảnh tham khảo, Figma copy.
  - **Studio View** (mới): Infinite Canvas chứa các Node AI và đường nối Edge.

### 6.2. Hiển thị Node & Đường Nối (DOM + SVG Bezier)
- **SVG Edges Layer**:
  - Đặt `<svg className="studio-edges">` tuyệt đối phủ toàn bộ canvas thế giới.
  - Mỗi edge vẽ bằng đường cong Cubic Bezier:
    `d="M ${startX} ${startY} C ${startX + deltaX} ${startY}, ${endX - deltaX} ${endY}, ${endX} ${endY}"`.
  - Màu sắc đường nối đồng bộ theo kiểu dữ liệu socket (ví dụ: `IMAGE` màu xanh lam, `STRING/PROMPT` màu xanh lá, `MODEL` màu tím, `NUMBER` màu cam).
- **Interactive Sockets & Drag Wiring**:
  - Kéo từ socket đầu ra của Node A và thả vào socket đầu vào tương thích của Node B để nối dây.
  - Tự động ngắt nối cũ nếu socket đầu vào chỉ chấp nhận 1 kết nối.
- **Node Card Component**:
  - Header mang tên node và nút xóa/thu nhỏ.
  - Cột trái: Input sockets.
  - Thân giữa: Widgets (textarea cho prompt, slider cho steps/cfg, dropdown chọn model, nút random seed).
  - Cột phải: Output sockets + Khung ảnh kết quả (nếu là output/preview node).
  - Progress bar viền neon hiển thị tiến độ thời gian thực khi node đang chạy.

---

## 7. Kế hoạch Dọn dẹp & Sửa lỗi Hiện trạng (`archiver`)

Trước hoặc song song với việc đưa tính năng Node Studio vào, xử lý triệt để các vấn đề đã phát hiện ở bước khảo sát:
1. **Dọn dẹp mã nguồn thừa (Dead weight)**:
   - Xóa bỏ hoàn toàn thư mục prototype cũ `src/` (chuyển các UI hữu ích như `CommandPalette.tsx` và `AssetLightbox.tsx` sang `apps/web/src/ui/`).
   - Xóa bỏ `next.config.ts`, `eslint.config.mjs`, và dependencies `next` thừa thãi ở root `package.json`.
2. **Sửa Tooling & Test Runner**:
   - Di chuyển `vitest` vào `devDependencies` của `apps/web/package.json`.
   - Cập nhật `scripts/dev.test.ts` để gọi `npm.cmd` trên Windows.
   - Đảm bảo `npm test` pass 100% từ root.
3. **Harden Server & Storage**:
   - Thống nhất module lưu trữ: loại bỏ `cas.ts`/`variants.ts` thừa, chuẩn hóa về `ingest.ts`.
   - Bổ sung TTL cleanup cho `tickets` trong `realtime.ts` và bảng `rate_limits`.
   - Sửa lỗi Windows path regex trong `ops/backup.ts`.
   - Sửa lỗi viewport culling hardcoded trong `apps/web/src/main.tsx`.

---

## 8. Kế hoạch Triển khai (Delivery Slices)

1. **Slice 1: Tooling, Dọn dẹp & Contracts**:
   - Dọn dẹp `src/` cũ và Next.js artifacts.
   - Sửa `npm test` workspace baseline.
   - Bổ sung schemas `WorkflowGraph`, `WorkflowNode`, `WorkflowEdge`, `ExecutionRun` vào `@archiver/contracts`.
2. **Slice 2: Database & Server DAG Engine**:
   - SQLite migration cho `workflows`, `workflow_runs`, `asset_lineage`.
   - Triển khai `WorkflowEngine` (Topological sort, DAG validation, signature cache).
   - Core Executors: PromptNode, OpenAI/Gemini/Flux nodes, Sharp Image Ops, SaveToVaultNode.
3. **Slice 3: Realtime Execution & WebSocket**:
   - Bổ sung WebSocket channels/events cho run queue (`run:node_start`, `run:progress`, `run:node_done`).
   - Tích hợp endpoint `/api/projects/:id/workflows` và `/api/workflows/:id/runs`.
4. **Slice 4: Studio Canvas UI & Node Editor**:
   - Tích hợp Studio View vào `apps/web`.
   - Cài đặt render Node cards + SVG Bezier edges + Socket wiring drag-drop.
   - Command Palette (`Cmd+K`) để tìm và chèn node nhanh.
5. **Slice 5: ComfyUI Worker Bridge (Optional GPU Connector)**:
   - Triển khai `ComfyUIBridgeNode` kết nối API ComfyUI (`/prompt`, `/ws`) cho người dùng có server ComfyUI chuyên dụng.
   - Kiểm thử trích xuất và lưu workflow metadata vào file ảnh PNG thành phẩm.
