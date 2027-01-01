"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function HomePage() {
  const router = useRouter();
  const [code, setCode] = useState("482910");
  const [role, setRole] = useState<"boy" | "girl">("boy");

  function generateCode() {
    const next = Math.floor(100000 + Math.random() * 900000).toString();
    setCode(next);
  }

  function joinRoom(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.trim();
    if (!clean) return;
    router.push(`/room/${clean}?role=${role}`);
  }

  return (
      <main className="min-h-screen bg-[#FAF7F2] text-[#2E2A32] flex items-center justify-center p-4">
        <form
            onSubmit={joinRoom}
            className="w-full max-w-sm rounded-3xl border border-[#E6DFD5] bg-white p-6 space-y-5 shadow-sm"
        >
          <div>
            <h1 className="text-2xl font-serif font-semibold">PulseSignal</h1>
            <p className="text-sm text-[#6B6570]">
              A quiet way to say how you are.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-xs uppercase tracking-wider text-[#6B6570]">
              Your shared code
            </label>
            <div className="flex gap-2">
              <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={6}
                  className="flex-1 rounded-2xl bg-[#FAF7F2] border border-[#E6DFD5] px-3 py-2.5 text-center tracking-widest text-lg"
              />
              <button
                  type="button"
                  onClick={generateCode}
                  className="rounded-2xl border border-[#E6DFD5] px-3 py-2 text-xs text-[#2E2A32] hover:bg-[#FAF7F2]"
              >
                Make new
              </button>
            </div>
          </div>

          <div className="space-y-2">
          <span className="text-xs uppercase tracking-wider text-[#6B6570]">
            I mostly
          </span>
            <div className="grid grid-cols-2 gap-2">
              {(["boy", "girl"] as const).map((r) => (
                  <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`rounded-full py-2 text-sm font-medium border ${
                          role === r
                              ? "bg-[#5B4B6E] text-white border-[#5B4B6E]"
                              : "bg-[#FAF7F2] text-[#2E2A32] border-[#E6DFD5]"
                      }`}
                  >
                    {r === "boy" ? "Share (Boy)" : "Receive (Girl)"}
                  </button>
              ))}
            </div>
          </div>

          <p className="text-xs text-[#6B6570] bg-[#FAF7F2] rounded-2xl p-3 border border-[#E6DFD5]">
            Your private notes stay with you.
          </p>

          <button
              type="submit"
              className="w-full rounded-full bg-[#5B4B6E] text-white font-medium py-3 hover:opacity-95"
          >
            Come in
          </button>

          <button
              type="button"
              onClick={() => router.push("/room/solo?role=boy&solo=1")}
              className="w-full text-xs text-[#6B6570] hover:text-[#2E2A32] underline"
          >
            Continue in Solo Mode
          </button>
        </form>
      </main>
  );
}