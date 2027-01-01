export type Capacity = "OPEN" | "LOW_BATTERY" | "PAUSE";
export type BatteryLevel = "LOW" | "MEDIUM" | "HIGH" | "";
export type MoodTag = "GOOD" | "LOVELY" | "SAD" | "INTIMATE_FLIRTY" | "";
export type ContextTag = "OUT_AWAY" | "IN_TRANSIT" | "RESTING" | "FOCUSED" | "";
export type EtaBucket = "" | "1h" | "2h" | "TONIGHT" | "TOMORROW" | "UNSURE";

export const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour
export const INTIMATE_MAX_TTL_MS = 60 * 60 * 1000; // 60 min cap

export function etaToMs(eta: EtaBucket, now = Date.now()): number {
    switch (eta) {
        case "1h":
            return 60 * 60 * 1000;
        case "2h":
            return 2 * 60 * 60 * 1000;
        case "TONIGHT": {
            const endOfDay = new Date(now);
            endOfDay.setHours(23, 59, 0, 0);
            return Math.max(30 * 60 * 1000, endOfDay.getTime() - now);
        }
        case "TOMORROW":
            return 24 * 60 * 60 * 1000;
        case "UNSURE":
        case "":
        default:
            return DEFAULT_TTL_MS;
    }
}

export function computeExpiresAt(
    setAt: number,
    eta: EtaBucket,
    mood: MoodTag
): number {
    let expiresAt = setAt + etaToMs(eta, setAt);
    if (mood === "INTIMATE_FLIRTY") {
        expiresAt = Math.min(expiresAt, setAt + INTIMATE_MAX_TTL_MS);
    }
    return expiresAt;
}

export function isExpired(expiresAt?: number, now = Date.now()): boolean {
    if (!expiresAt) return false;
    return now >= expiresAt;
}