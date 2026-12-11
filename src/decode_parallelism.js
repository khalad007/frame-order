import { readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';

const MAX_DEFAULT_WORKERS = 8;

function positiveInteger(text) {
  if (!/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= 1 ? number : undefined;
}

async function readLimitFile(path) {
  try {
    return (await readFile(path, 'utf8')).trim();
  } catch {
    return '';
  }
}

async function cgroupLimit() {
  if (process.platform !== 'linux') return undefined;

  const [v2Quota, v2Period] = (await readLimitFile('/sys/fs/cgroup/cpu.max')).split(/\s+/);
  const period = positiveInteger(v2Period);
  if (period && v2Quota === 'max') return undefined;
  const quota = positiveInteger(v2Quota);
  if (quota && period) return { count: Math.ceil(quota / period), source: 'cgroup v2' };

  const [v1Quota, v1Period] = await Promise.all([
    readLimitFile('/sys/fs/cgroup/cpu/cpu.cfs_quota_us'),
    readLimitFile('/sys/fs/cgroup/cpu/cpu.cfs_period_us'),
  ]);
  const oldQuota = positiveInteger(v1Quota);
  const oldPeriod = positiveInteger(v1Period);
  if (oldQuota && oldPeriod) return { count: Math.ceil(oldQuota / oldPeriod), source: 'cgroup v1' };
  return undefined;
}

export async function selectDecodeWorkers() {
  const override = process.env.DECODE_WORKERS;
  if (override !== undefined) {
    const count = positiveInteger(override.trim());
    if (!count) throw new Error('DECODE_WORKERS must be an integer of at least 1');
    return { count, source: 'DECODE_WORKERS' };
  }

  const limits = [
    { count: availableParallelism(), source: 'os.availableParallelism()' },
    { count: MAX_DEFAULT_WORKERS, source: 'default cap' },
  ];
  const quota = await cgroupLimit();
  if (quota) limits.push(quota);
  const count = Math.min(...limits.map((limit) => limit.count));
  const source = limits.filter((limit) => limit.count === count).map((limit) => limit.source).join(', ');
  return { count, source };
}
