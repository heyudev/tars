import fs from "node:fs";
import path from "node:path";

export class InstanceLockError extends Error {
  readonly lockPath: string;
  readonly holderPid: number | null;

  constructor(message: string, lockPath: string, holderPid: number | null) {
    super(message);
    this.name = "InstanceLockError";
    this.lockPath = lockPath;
    this.holderPid = holderPid;
  }
}

export interface InstanceLockHandle {
  readonly lockPath: string;
  release(): void;
}

interface LockPayload {
  pid: number;
  startedAt: string;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // EPERM means the process exists, owned by another user.
    return code === "EPERM";
  }
}

function readHolderPid(lockPath: string): number | null {
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LockPayload>;
    return typeof parsed.pid === "number" ? parsed.pid : null;
  } catch {
    return null;
  }
}

/**
 * Acquires an exclusive single-instance lock file under `dataDir`.
 * Prevents accidentally starting two SQLite-backed Zilu processes against the same data directory.
 */
export function acquireInstanceLock(
  dataDir: string,
  options?: { readonly lockFileName?: string; readonly pid?: number },
): InstanceLockHandle {
  fs.mkdirSync(dataDir, { recursive: true });
  const lockPath = path.join(dataDir, options?.lockFileName ?? "zilu.lock");
  const pid = options?.pid ?? process.pid;

  const tryCreate = (): void => {
    const fd = fs.openSync(lockPath, "wx", 0o600);
    try {
      const payload: LockPayload = {
        pid,
        startedAt: new Date().toISOString(),
      };
      fs.writeFileSync(fd, `${JSON.stringify(payload)}\n`, "utf8");
    } finally {
      fs.closeSync(fd);
    }
  };

  try {
    tryCreate();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      throw err;
    }
    const holderPid = readHolderPid(lockPath);
    if (holderPid !== null && !isPidAlive(holderPid)) {
      // Stale lock left behind by a crashed process: remove and retry once.
      fs.rmSync(lockPath, { force: true });
      try {
        tryCreate();
      } catch (retryErr) {
        if ((retryErr as NodeJS.ErrnoException).code === "EEXIST") {
          const nextHolder = readHolderPid(lockPath);
          throw new InstanceLockError(
            `Another Zilu instance holds the lock at ${lockPath} (pid=${String(nextHolder)})`,
            lockPath,
            nextHolder,
          );
        }
        throw retryErr;
      }
    } else {
      throw new InstanceLockError(
        `Another Zilu instance holds the lock at ${lockPath} (pid=${String(holderPid)})`,
        lockPath,
        holderPid,
      );
    }
  }

  let released = false;
  return {
    lockPath,
    release(): void {
      if (released) return;
      released = true;
      try {
        if (readHolderPid(lockPath) === pid) {
          fs.rmSync(lockPath, { force: true });
        }
      } catch {
        // Best-effort cleanup on shutdown.
      }
    },
  };
}
