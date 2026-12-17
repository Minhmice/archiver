import { totalmem } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const MiB = 1024 * 1024;
const small = { jobs: 1, threads: 1, cacheMB: 16, thumbnailBytes: 2 * MiB, batches: 2, reads: 4, pressured: false };
const medium = { jobs: 2, threads: 1, cacheMB: 24, thumbnailBytes: 6 * MiB, batches: 4, reads: 8, pressured: false };
const large = { jobs: 3, threads: 2, cacheMB: 32, thumbnailBytes: 12 * MiB, batches: 6, reads: 12, pressured: false };
const pressure = { ...small, cacheMB: 4, thumbnailBytes: 0, reads: 2, pressured: true };
const configuredMiB = Number(process.env.ARCHIVER_MEMORY_MIB);
const capacity = Math.min(totalmem(), process.constrainedMemory() || Infinity,
  configuredMiB > 0 ? configuredMiB * MiB : Infinity);
let nextSample = 0;
let budget = small;

export function resourceBudget() {
  const now = performance.now();
  if (now >= nextSample) {
    nextSample = now + 1000;
    const headroom = Math.min(process.availableMemory?.() ?? Infinity, capacity - process.memoryUsage.rss());
    // Hysteresis avoids constantly restarting large batches near the pressure threshold.
    budget = headroom < (budget.pressured ? 320 : 192) * MiB ? pressure
      : capacity <= 1280 * MiB ? small : capacity < 4096 * MiB ? medium : large;
  }
  return budget;
}

// Opt-in process counters only: never log request bodies, image paths or session IDs.
export function startMetrics() {
  const delay = monitorEventLoopDelay({ resolution: 5 });
  delay.enable();
  let last = process.resourceUsage();
  const timer = setInterval(() => {
    const current = process.resourceUsage();
    const { rss, heapUsed, external } = process.memoryUsage();
    console.info('[Server::resources]', JSON.stringify({
      rss, heapUsed, external, jobs: resourceBudget().jobs, pressured: resourceBudget().pressured,
      cpuMs: (current.userCPUTime + current.systemCPUTime - last.userCPUTime - last.systemCPUTime) / 1000,
      readBlocks: current.fsRead - last.fsRead, writeBlocks: current.fsWrite - last.fsWrite,
      loopP95Ms: delay.percentile(95) / 1e6, loopMaxMs: delay.max / 1e6,
    }));
    last = current;
    delay.reset();
  }, 10_000).unref();
  return () => { clearInterval(timer); delay.disable(); };
}
