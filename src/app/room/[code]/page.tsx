"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { onValue, push, ref, set, update } from "firebase/database";
import { db } from "@/lib/firebase";
import {
    BatteryLevel,
    Capacity,
    ContextTag,
    DEFAULT_TTL_MS,
    EtaBucket,
    MoodTag,
    computeExpiresAt,
    isExpired,
} from "@/lib/ttl";

type Role = "boy" | "girl";

interface StatusPayload {
    capacity: Capacity;
    battery: BatteryLevel;
    mood: MoodTag;
    context: ContextTag;
    intimateOptIn: boolean;
    etaBucket: EtaBucket;
    reassuranceKey: string;
    note: string;
    ack: string;
    ackAt: number | null;
    setAt: number;
    expiresAt: number;
    defaultTtlMs: number;
    resetMode: "SOFT_CHECKIN" | "HARD_RESET";
    sharing?: {
        battery: boolean;
        mood: boolean;
        context: boolean;
    };
}

interface PrivateLogItem {
    id: string;
    createdAt: number;
    capacity: Capacity;
    triggerTag: string;
    intensity: number;
}

const REASSURANCE_PRESETS: Record<Capacity, string> = {
    OPEN: "Open to chat—no rush at all.",
    LOW_BATTERY: "Low social battery—replies might be slow.",
    PAUSE: "Not about you—low headspace right now.",
};

const TRIGGERS = ["RSD / Text", "Shutdown", "Tone Shift", "Fatigue", "Overthinking"];

function RoomContent() {
    const params = useParams<{ code: string }>();
    const searchParams = useSearchParams();
    const router = useRouter();

    const code = params.code;
    const isSolo = searchParams.get("solo") === "1" || code === "solo";
    const role: Role = searchParams.get("role") === "girl" ? "girl" : "boy";
    const partnerRole: Role = role === "boy" ? "girl" : "boy";
    const uid = `uid_${role}`;

    const [tab, setTab] = useState<"pad" | "partner" | "log" | "bounds">("pad");
    const [now, setNow] = useState(() => Date.now());

    const [capacity, setCapacity] = useState<Capacity>("OPEN");
    const [eta, setEta] = useState<EtaBucket>("");
    const [battery, setBattery] = useState<BatteryLevel>("MEDIUM");
    const [mood, setMood] = useState<MoodTag>("");
    const [context, setContext] = useState<ContextTag>("");
    const [note, setNote] = useState(REASSURANCE_PRESETS.OPEN);
    const [showCustomize, setShowCustomize] = useState(false);

    const [shareBattery, setShareBattery] = useState(true);
    const [shareMood, setShareMood] = useState(true);
    const [shareContext, setShareContext] = useState(true);
    const [intimateOptIn, setIntimateOptIn] = useState(false);
    const [resetMode, setResetMode] = useState<"SOFT_CHECKIN" | "HARD_RESET">(
        "SOFT_CHECKIN"
    );

    const [partnerStatus, setPartnerStatus] = useState<StatusPayload | null>(null);
    const [privateLogs, setPrivateLogs] = useState<PrivateLogItem[]>([]);
    const [triggerTag, setTriggerTag] = useState(TRIGGERS[0]);
    const [intensity, setIntensity] = useState(3);
    const [toast, setToast] = useState("");

    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 5000);
        return () => clearInterval(t);
    }, []);

    useEffect(() => {
        if (isSolo || !db) return;

        const partnerRef = ref(db, `rooms/${code}/status/${partnerRole}`);
        const unsubPartner = onValue(partnerRef, (snap) => {
            setPartnerStatus(snap.val() as StatusPayload | null);
        });

        const logsRef = ref(db, `privateLogs/${uid}`);
        const unsubLogs = onValue(logsRef, (snap) => {
            const val = snap.val() as Record<string, Omit<PrivateLogItem, "id">> | null;
            if (!val) {
                setPrivateLogs([]);
                return;
            }
            const list = Object.entries(val)
                .map(([id, item]) => ({ id, ...item }))
                .sort((a, b) => b.createdAt - a.createdAt);
            setPrivateLogs(list);
        });

        return () => {
            unsubPartner();
            unsubLogs();
        };
    }, [code, isSolo, partnerRole, uid]);

    function notify(msg: string) {
        setToast(msg);
        setTimeout(() => setToast(""), 2500);
    }

    async function sendSignal(nextCapacity: Capacity = capacity) {
        const setAt = Date.now();
        const effectiveMood: MoodTag =
            mood === "INTIMATE_FLIRTY" && !intimateOptIn ? "" : mood;
        const expiresAt = computeExpiresAt(setAt, eta, effectiveMood);

        const payload: StatusPayload = {
            capacity: nextCapacity,
            battery: shareBattery ? battery : "",
            mood: shareMood ? effectiveMood : "",
            context: shareContext ? context : "",
            intimateOptIn,
            etaBucket: eta,
            reassuranceKey: nextCapacity,
            note: note.trim() || REASSURANCE_PRESETS[nextCapacity],
            ack: partnerStatus?.ack ?? "",
            ackAt: partnerStatus?.ackAt ?? null,
            setAt,
            expiresAt,
            defaultTtlMs: DEFAULT_TTL_MS,
            resetMode,
            sharing: {
                battery: shareBattery,
                mood: shareMood,
                context: shareContext,
            },
        };

        setCapacity(nextCapacity);
        setShowCustomize(false);

        if (isSolo || !db) {
            notify(`Saved locally: ${nextCapacity}`);
            return;
        }

        await update(ref(db, `rooms/${code}/meta`), { updatedAt: setAt });
        await set(ref(db, `rooms/${code}/status/${role}`), payload);
        notify(`Sent ${nextCapacity}`);
    }

    async function sendAck(ackValue: string) {
        if (isSolo || !db) {
            notify(`Ack preview: ${ackValue}`);
            return;
        }
        await update(ref(db, `rooms/${code}/status/${partnerRole}`), {
            ack: ackValue,
            ackAt: Date.now(),
        });
        notify(`Sent ${ackValue}`);
    }

    async function savePrivateLog(e: React.FormEvent) {
        e.preventDefault();
        const entry = {
            createdAt: Date.now(),
            capacity,
            triggerTag,
            intensity,
        };

        if (isSolo || !db) {
            setPrivateLogs((prev) => [{ id: String(Date.now()), ...entry }, ...prev]);
            notify("Saved to session log");
            return;
        }

        await push(ref(db, `privateLogs/${uid}`), entry);
        notify("Saved privately");
    }

    const partnerExpired = useMemo(
        () => isExpired(partnerStatus?.expiresAt, now),
        [partnerStatus?.expiresAt, now]
    );

    const partnerCanShowIntimate =
        Boolean(partnerStatus?.intimateOptIn) && intimateOptIn;

    return (
        <main className="min-h-screen bg-[#FAF7F2] text-[#2E2A32] flex justify-center p-4">
            <div className="w-full max-w-md space-y-4">
                <header className="flex items-center justify-between rounded-3xl border border-[#E6DFD5] bg-white px-4 py-3">
                    <div>
                        <p className="text-xs text-[#6B6570]">
                            {isSolo ? "Solo Mode" : `Room ${code}`} · {role.toUpperCase()}
                        </p>
                        <h1 className="text-lg font-serif font-semibold">PulseSignal</h1>
                    </div>
                    <button
                        onClick={() => router.push("/")}
                        className="rounded-full border border-[#E6DFD5] px-3 py-1.5 text-xs hover:bg-[#FAF7F2]"
                    >
                        Leave
                    </button>
                </header>

                {!db && !isSolo && (
                    <div className="rounded-2xl bg-amber-100 border border-amber-300 px-3 py-2 text-xs text-amber-900">
                        Firebase DB URL missing in .env.local — running in local preview.
                    </div>
                )}

                {toast && (
                    <div className="rounded-2xl bg-[#E6E0F0] px-3 py-2 text-xs text-[#2E2A32]">
                        {toast}
                    </div>
                )}

                <nav className="grid grid-cols-4 gap-1.5 rounded-full bg-white p-1.5 border border-[#E6DFD5] text-xs">
                    {[
                        ["pad", "Home"],
                        ["partner", "Partner"],
                        ["log", "My notes"],
                        ["bounds", "Boundaries"],
                    ].map(([key, label]) => (
                        <button
                            key={key}
                            onClick={() => setTab(key as typeof tab)}
                            className={`rounded-full py-2 font-medium ${
                                tab === key
                                    ? "bg-[#5B4B6E] text-white"
                                    : "text-[#6B6570] hover:text-[#2E2A32]"
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </nav>

                {tab === "pad" && (
                    <section className="space-y-4 rounded-3xl border border-[#E6DFD5] bg-white p-4">
                        <div className="space-y-2">
                            <p className="text-xs uppercase tracking-wider text-[#6B6570]">
                                How&apos;s your energy?
                            </p>
                            <div className="grid gap-2">
                                {(
                                    [
                                        ["OPEN", "Happy to talk", "bg-[#DCE6DC]"],
                                        ["LOW_BATTERY", "I may reply slowly", "bg-[#F5E6C8]"],
                                        ["PAUSE", "I can't talk right now", "bg-[#F2D8D5]"],
                                    ] as const
                                ).map(([cap, label, cls]) => (
                                    <button
                                        key={cap}
                                        onClick={() => {
                                            setNote(REASSURANCE_PRESETS[cap]);
                                            sendSignal(cap);
                                        }}
                                        className={`flex items-center justify-between rounded-3xl p-4 text-left ${cls} ${
                                            capacity === cap ? "ring-2 ring-[#5B4B6E]" : ""
                                        }`}
                                    >
                                        <div>
                                            <div className="font-serif font-semibold text-base">
                                                {cap === "OPEN"
                                                    ? "I'm open"
                                                    : cap === "LOW_BATTERY"
                                                        ? "Running low"
                                                        : "Need a pause"}
                                            </div>
                                            <div className="text-xs text-[#4A4450]">{label}</div>
                                        </div>
                                        <span className="text-xs font-medium">Send</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-2">
                            <p className="text-xs text-[#6B6570]">
                                Back around (default 1h auto-reset)
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {(["1h", "2h", "TONIGHT", "TOMORROW", "UNSURE"] as EtaBucket[]).map(
                                    (item) => (
                                        <button
                                            key={item}
                                            type="button"
                                            onClick={() => setEta(eta === item ? "" : item)}
                                            className={`rounded-full px-3 py-1.5 text-xs border ${
                                                eta === item
                                                    ? "bg-[#5B4B6E] text-white border-[#5B4B6E]"
                                                    : "border-[#E6DFD5] text-[#2E2A32]"
                                            }`}
                                        >
                                            {item}
                                        </button>
                                    )
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowCustomize((s) => !s)}
                            className="w-full rounded-full border border-[#E6DFD5] py-2.5 text-xs font-medium hover:bg-[#FAF7F2]"
                        >
                            {showCustomize ? "Hide details" : "Add a little more"}
                        </button>

                        {showCustomize && (
                            <div className="space-y-3 rounded-2xl border border-[#E6DFD5] bg-[#FAF7F2] p-3 text-xs">
                                <div>
                                    <p className="text-[#6B6570] mb-1">Energy</p>
                                    <div className="flex gap-1.5">
                                        {(["LOW", "MEDIUM", "HIGH"] as BatteryLevel[]).map((b) => (
                                            <button
                                                key={b}
                                                type="button"
                                                onClick={() => setBattery(b)}
                                                className={`px-3 py-1 rounded-full border ${
                                                    battery === b
                                                        ? "bg-[#5B4B6E] text-white border-[#5B4B6E]"
                                                        : "bg-white border-[#E6DFD5]"
                                                }`}
                                            >
                                                {b}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <p className="text-[#6B6570] mb-1">Mood</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(["GOOD", "LOVELY", "SAD", "INTIMATE_FLIRTY"] as MoodTag[]).map(
                                            (m) => {
                                                const locked = m === "INTIMATE_FLIRTY" && !intimateOptIn;
                                                return (
                                                    <button
                                                        key={m}
                                                        type="button"
                                                        disabled={locked}
                                                        onClick={() => setMood(mood === m ? "" : m)}
                                                        className={`px-3 py-1 rounded-full border ${
                                                            mood === m
                                                                ? "bg-[#5B4B6E] text-white border-[#5B4B6E]"
                                                                : "bg-white border-[#E6DFD5]"
                                                        } disabled:opacity-40`}
                                                    >
                                                        {m} {locked ? "(Opt-in)" : ""}
                                                    </button>
                                                );
                                            }
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <p className="text-[#6B6570] mb-1">Right now I&apos;m</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(
                                            ["OUT_AWAY", "IN_TRANSIT", "RESTING", "FOCUSED"] as ContextTag[]
                                        ).map((c) => (
                                            <button
                                                key={c}
                                                type="button"
                                                onClick={() => setContext(context === c ? "" : c)}
                                                className={`px-3 py-1 rounded-full border ${
                                                    context === c
                                                        ? "bg-[#5B4B6E] text-white border-[#5B4B6E]"
                                                        : "bg-white border-[#E6DFD5]"
                                                }`}
                                            >
                                                {c}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <input
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    placeholder="Optional reassurance note..."
                                    className="w-full rounded-2xl bg-white border border-[#E6DFD5] px-3 py-2 text-xs"
                                />

                                <button
                                    type="button"
                                    onClick={() => sendSignal(capacity)}
                                    className="w-full rounded-full bg-[#5B4B6E] text-white font-medium py-2.5"
                                >
                                    Send gently
                                </button>
                            </div>
                        )}
                    </section>
                )}

                {tab === "partner" && (
                    <section className="space-y-4 rounded-3xl border border-[#E6DFD5] bg-white p-4">
                        {isSolo ? (
                            <p className="text-sm text-[#6B6570]">
                                Solo Mode active. Join a 6-digit room to view live partner status.
                            </p>
                        ) : !partnerStatus ? (
                            <p className="text-sm text-[#6B6570]">
                                Waiting for {partnerRole.toUpperCase()} to send a signal...
                            </p>
                        ) : partnerExpired && partnerStatus.resetMode !== "HARD_RESET" ? (
                            <div className="rounded-2xl bg-[#E6E0F0] p-4 space-y-1">
                                <p className="text-xs font-medium text-[#5B4B6E]">
                                    Time&apos;s passed
                                </p>
                                <p className="text-sm">
                                    Maybe check in gently?
                                </p>
                            </div>
                        ) : (
                            <div className="rounded-3xl bg-[#F2D8D5]/70 p-4 space-y-3">
                                <div className="flex items-center justify-between">
                  <span className="text-xl font-serif font-semibold">
                    {partnerStatus.capacity === "PAUSE"
                        ? "Needs a pause"
                        : partnerStatus.capacity === "LOW_BATTERY"
                            ? "Running low"
                            : "I'm open"}
                  </span>
                                    {partnerStatus.etaBucket && (
                                        <span className="text-xs text-[#6B6570]">
                      {partnerStatus.etaBucket}
                    </span>
                                    )}
                                </div>
                                <p className="text-sm text-[#2E2A32]">&ldquo;{partnerStatus.note}&rdquo;</p>
                                <div className="flex flex-wrap gap-1.5 text-xs">
                                    {partnerStatus.context && (
                                        <span className="rounded-full bg-white px-3 py-1">
                      {partnerStatus.context}
                    </span>
                                    )}
                                    {partnerStatus.battery &&
                                        !(
                                            partnerStatus.capacity === "LOW_BATTERY" &&
                                            partnerStatus.battery === "HIGH"
                                        ) && (
                                            <span className="rounded-full bg-white px-3 py-1">
                        Energy: {partnerStatus.battery}
                      </span>
                                        )}
                                    {partnerStatus.mood &&
                                        (partnerStatus.mood !== "INTIMATE_FLIRTY" ||
                                            partnerCanShowIntimate) && (
                                            <span className="rounded-full bg-white px-3 py-1">
                        {partnerStatus.capacity === "PAUSE"
                            ? `Still ${partnerStatus.mood.toLowerCase()}—just quiet`
                            : partnerStatus.mood}
                      </span>
                                        )}
                                </div>
                                {partnerStatus.ack && (
                                    <p className="text-xs text-[#5B4B6E] font-medium">
                                        Last reply: {partnerStatus.ack}
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="space-y-2">
                            <p className="text-xs text-[#6B6570]">Send a soft reply</p>
                            <div className="grid grid-cols-3 gap-2">
                                {["Got it", "Take your time", "❤️"].map((ack) => (
                                    <button
                                        key={ack}
                                        onClick={() => sendAck(ack)}
                                        className="rounded-full border border-[#E6DFD5] py-2 text-xs hover:bg-[#FAF7F2]"
                                    >
                                        {ack}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </section>
                )}

                {tab === "log" && (
                    <section className="space-y-4 rounded-3xl border border-[#E6DFD5] bg-white p-4">
                        <div>
                            <h2 className="text-lg font-serif font-semibold">
                                A note to yourself
                            </h2>
                            <p className="text-xs text-[#6B6570]">Only you can see this.</p>
                        </div>
                        <form onSubmit={savePrivateLog} className="space-y-3">
                            <div className="flex flex-wrap gap-1.5">
                                {TRIGGERS.map((t) => (
                                    <button
                                        key={t}
                                        type="button"
                                        onClick={() => setTriggerTag(t)}
                                        className={`rounded-full px-3 py-1.5 text-xs border ${
                                            triggerTag === t
                                                ? "bg-[#5B4B6E] text-white border-[#5B4B6E]"
                                                : "border-[#E6DFD5]"
                                        }`}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            <label className="block text-xs text-[#6B6570]">
                                How strong? (optional): {intensity}/5
                                <input
                                    type="range"
                                    min={1}
                                    max={5}
                                    value={intensity}
                                    onChange={(e) => setIntensity(Number(e.target.value))}
                                    className="w-full mt-1 accent-[#5B4B6E]"
                                />
                            </label>
                            <button
                                type="submit"
                                className="w-full rounded-full bg-[#5B4B6E] text-white font-medium py-2.5 text-xs"
                            >
                                Keep it private
                            </button>
                        </form>

                        <div className="space-y-2">
                            {privateLogs.map((item) => (
                                <div
                                    key={item.id}
                                    className="flex items-center justify-between rounded-2xl bg-[#FAF7F2] border border-[#E6DFD5] px-3 py-2 text-xs"
                                >
                  <span>
                    {item.triggerTag} · {item.capacity.toLowerCase()}
                  </span>
                                    <span className="text-[#6B6570]">{item.intensity}/5</span>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {tab === "bounds" && (
                    <section className="space-y-3 rounded-3xl border border-[#E6DFD5] bg-white p-4 text-xs">
                        <h2 className="text-lg font-serif font-semibold">Your boundaries</h2>
                        {[
                            ["Share my energy", shareBattery, setShareBattery],
                            ["Share my mood", shareMood, setShareMood],
                            ["Share what I'm doing", shareContext, setShareContext],
                            [
                                "Allow a flirty mood (opt-in, 60m cap)",
                                intimateOptIn,
                                setIntimateOptIn,
                            ],
                        ].map(([label, val, setter]) => (
                            <label
                                key={label as string}
                                className="flex items-center justify-between rounded-2xl bg-[#FAF7F2] border border-[#E6DFD5] px-3 py-2.5"
                            >
                                <span>{label as string}</span>
                                <input
                                    type="checkbox"
                                    checked={val as boolean}
                                    onChange={(e) =>
                                        (setter as (v: boolean) => void)(e.target.checked)
                                    }
                                    className="accent-[#5B4B6E]"
                                />
                            </label>
                        ))}

                        <div className="flex items-center justify-between rounded-2xl bg-[#FAF7F2] border border-[#E6DFD5] px-3 py-2.5">
                            <span>When time runs out</span>
                            <select
                                value={resetMode}
                                onChange={(e) =>
                                    setResetMode(e.target.value as "SOFT_CHECKIN" | "HARD_RESET")
                                }
                                className="bg-white border border-[#E6DFD5] rounded-full px-3 py-1"
                            >
                                <option value="SOFT_CHECKIN">Gentle check-in</option>
                                <option value="HARD_RESET">Clear it</option>
                            </select>
                        </div>
                    </section>
                )}
            </div>
        </main>
    );
}

export default function RoomPage() {
    return (
        <Suspense
            fallback={
                <main className="min-h-screen bg-[#FAF7F2] text-[#2E2A32] flex items-center justify-center p-4 text-sm">
                    Loading room...
                </main>
            }
        >
            <RoomContent />
        </Suspense>
    );
}