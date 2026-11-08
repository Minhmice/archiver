export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Camera extends Point {
  zoom: number;
}

export type BoardItem = BoundsFields & {
  id: string;
  assetId?: string;
  name?: string;
  sourceUrl?: string | null;
  status?: "source_only" | "fetching" | "media_ready" | "failed";
  error?: string | null;
  revision?: number;
  mediaUrl?: string | null;
  thumbnailUrl?: string | null;
  colors?: string[];
  tags?: string[];
  uploaderName?: string;
  createdAt?: string;
  hearts?: number;
  votes?: number;
  hearted?: boolean;
  voted?: boolean;
  pendingDelete?: boolean;
  deletedAt?: string | null;
  format?: string | null;
  fileSize?: number;
};

type BoundsFields = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export interface SpatialIndex {
  search(bounds: Bounds): BoardItem[];
}

export interface Viewport extends Point, Size { }
