"use client";

/**
 * Session orchestrator (Option C, MVP) + six-chat block machine.
 *
 * Wires: ephemeral-token connect → GeminiLiveClient (WSS) ⇄ AudioCapture ⇄
 * AudioPlayer, SuggestionEngine (tool → fallback → canned), transcript/journal
 * posting, HALF-DUPLEX ECHO GATE (mic uplink muted while Ava speaks — prevents
 * speaker→mic self-conversation loops), manual interrupt, and 15-min renewal
 * (safety net only: chats hard-end at chatMinutes < RENEW_AT_MS < API cap).
 *
 * Block mode (TALK_BLOCK_PLAN.md): chatsPerBlock × chatMinutes chats, micro-
 * breaks after breakAfterChats, grand break at the end; every chat is a fresh
 * Live session primed with a scenario brief from the selected deck pack
 * through the existing `topic` param. Mic is hard-off during breaks.
 * Keys: T clocks (chat countdown · block total · wall) · Enter/Space skip a
 * break · Esc chain chat → startup → menu.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";
import { useRouter } from "next/navigation";
import { GeminiLiveClient } from "@/lib/client/gemini-live-client";
import { startCapture, type AudioCapture } from "@/lib/client/audio-capture";
import { createPlayer, type AudioPlayer } from "@/lib/client/audio-player";
import { SuggestionEngine } from "@/lib/client/suggestions";
import { BreakRing } from "@/components/break-ring";
import { KeyHelp, KeyHint } from "@/components/KeyHelp";
import { clock, hhmmss, mmss } from "@/lib/shared/time";
import {
  DEFAULT_LEVEL,
  DEFAULT_VOICE,
  LIVE_MODEL,
  RENEW_AT_MS,
  RENEW_SUMMARY_TURNS,
  VOICES,
} from "@/lib/shared/config";
import { CLOCK_FONT_PX } from "@/lib/shared/defaults";
import { CEFR_LEVELS, type ChatEndedBy, type CefrLevel, type DeckPack, type FunctionCall, type HistorySummary, type PackMeta, type ScenarioStat, type SuggestionSet, type TalkShape } from "@/lib/shared/types";
import { SuggestionChips } from "./SuggestionChips";
import { TranscriptPanel, type TranscriptLine } from "./TranscriptPanel";

type Phase = "idle" | "connecting" | "live" | "renewing" | "error" | "break" | "grand";
type Slot = { id: string; title: string; text?: string; tier?: number };

const GRAY = "#969696";

function newSessionId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const slotLabel = (sl: Slot) =>
  sl.id === "free" ? "free talk" : sl.id === "custom" ? "custom brief" : `${sl.id} · ${sl.title}`;

/** The pack's slot skeleton, cycled to chatsPerBlock; no pack → neutral free-talk slot. */
const slotAt = (p: DeckPack | null, i: number) => (p?.slots.length ? p.slots[i % p.slots.length] : null);

/** D-T1: the brief text plus the single block-goal line are the only strings that reach the model. */
const slotTopic = (brief: string | undefined, goal: string) =>
  [brief, goal ? `Learner's focus for this block: ${goal}` : ""].filter(Boolean).join("\n\n") || undefined;

export function PracticeRoom() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<CefrLevel>(DEFAULT_LEVEL);
  const [voice, setVoice] = useState<string>(DEFAULT_VOICE);
  const [chips, setChips] = useState<SuggestionSet | null>(null);
  const [chipsStale, setChipsStale] = useState(false);
  const [rated, setRated] = useState(false);
  const [debriefState, setDebriefState] = useState<"" | "wait" | "ok" | "fail">("");
  const [goalPick, setGoalPick] = useState(""); // "" none · "custom" · a pack goal id
  const [goalText, setGoalText] = useState("");
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [avaSpeaking, setAvaSpeaking] = useState(false);
  const [hud, setHud] = useState({ ttfaMs: null as number | null, chipsSrc: "-", fallbacks: 0 });
  const [packs, setPacks] = useState<PackMeta[] | null>(null);
  const [pack, setPack] = useState<DeckPack | null>(null);
  const [packId, setPackId] = useState("");
  const [stats, setStats] = useState<HistorySummary | null>(null);
  const [scnStats, setScnStats] = useState<Record<string, ScenarioStat> | null>(null);
  const [lineup, setLineup] = useState<Slot[]>([]);
  const [showTime, setShowTime] = useState(false);
  const [, setTick] = useState(0); // 1 Hz render clock for countdowns (drill/read pattern)

  const sessionIdRef = useRef(newSessionId());
  const clientRef = useRef<GeminiLiveClient | null>(null);
  const captureRef = useRef<AudioCapture | null>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const engineRef = useRef<SuggestionEngine | null>(null);
  const startedAtRef = useRef(0); // chat start — countdown origin (set before connect)
  const renewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEndpointTsRef = useRef(0); // proxy: last "finished" input transcription
  const userTurnBufRef = useRef("");
  const asstTurnBufRef = useRef("");
  /** Latest renewal fn (avoids stale closure capture inside buildClient). */
  const renewRef = useRef<((immediate?: boolean) => Promise<void>) | null>(null);
  /** Block machine state (refs + tick, no stale closures — house pattern). */
  const blockRef = useRef<{
    lineup: Slot[];
    slot: number;
    blockStart: number;
    breakStart: number;
    nudged: { ten: boolean; half: boolean };
  } | null>(null);
  const cfgRef = useRef<TalkShape>({
    chatMinutes: 12,
    breakMinutes: 3,
    chatsPerBlock: 6,
    grandBreakMinutes: 6,
    breakAfterChats: [2, 4],
  });
  const phaseRef = useRef<Phase>("idle");
  const endChatRef = useRef<((endedBy: ChatEndedBy) => void) | null>(null);
  const endBreakRef = useRef<(() => void) | null>(null);

  /** HALF-DUPLEX ECHO GATE: when true, mic chunks are dropped (never sent up). */
  const gateRef = useRef(false);
  /** When true, incoming assistant audio is discarded (user pressed Interrupt). */
  const suppressRef = useRef(false);
  /** One engine.audioStart() per turn (first audio delta only). */
  const turnAudioStartedRef = useRef(false);
  /** History-record snapshot for the running chat (set when live; consumed exactly once). */
  const chatRef = useRef<{
    packId: string;
    slot: number;
    role: string;
    scenarioId: string;
    tier?: number;
    level: CefrLevel;
    voice: string;
  } | null>(null);
  /** Per-chat counters for the history record (reset at chat start). */
  const statsRef = useRef({ tool: 0, fallback: 0, canned: 0, interrupts: 0 });

  phaseRef.current = phase;

  const goalLine =
    goalPick === "custom" ? goalText.trim().slice(0, 200) : ((pack?.goals ?? []).find((g) => g.id === goalPick)?.line ?? "");

  const post = useCallback((body: Record<string, unknown>) => {
    fetch("/api/turns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: sessionIdRef.current, ...body }),
    }).catch(() => {});
  }, []);

  /** Load one pack: full scenario deck + effective shape (global config + pack override, clamped). */
  const loadPack = useCallback(async (id: string) => {
    try {
      const r = await fetch(`/api/packs/${encodeURIComponent(id)}`).then((x) => x.json());
      if (r.config) cfgRef.current = r.config;
      setPack(r.pack ?? null);
      setScnStats(r.scenarioStats ?? null);
    } catch {
      setPack(null);
      setScnStats(null);
    }
  }, []);

  // Pack list + block config (degrades to Free-talk slots on failure).
  // Startup is always pack = none (free talk): the pick is session-scoped,
  // nothing is remembered or seeded — the user chooses, and it holds until
  // they change it (including back to none).
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/packs").then((x) => x.json());
        if (r.config) cfgRef.current = r.config;
        if (r.error) setError(r.error);
        setPacks(Array.isArray(r.packs) ? r.packs : []);
      } catch {
        setPacks([]);
      }
    })();
  }, []);

  const switchPack = useCallback(
    (id: string) => {
      setPackId(id);
      setGoalPick(""); // pack goal presets don't carry across packs
      if (!id) {
        setPack(null); // back to free talk — no request needed
        setScnStats(null);
        return;
      }
      void loadPack(id);
    },
    [loadPack],
  );

  // History summary feeds the weakness-weighted scenario draw (band + weakTags);
  // refetched on every return to startup. Deliberately invisible in the UI.
  useEffect(() => {
    if (phase !== "idle" && phase !== "error") return;
    (async () => {
      try {
        const r = await fetch("/api/history").then((x) => x.json());
        if (r.summary) setStats(r.summary as HistorySummary);
      } catch {
        /* strip stays hidden */
      }
    })();
  }, [phase]);

  /**
   * Weighted draw per pack-slot category, without replacement; empty pool →
   * Free talk. w = recency × weakness × tierFit × tagFit (TALK_FLEXIBILITY_PLAN
   * §3.5): spaced re-surfacing, low-rated scenarios return after a 3-day
   * cooldown, tiers at band/band+1 preferred, latest-debrief weakness tags
   * boost matching scenario tags. Recommendations only — the slot <select>
   * stays authoritative.
   */
  const drawLineup = useCallback(
    (p: DeckPack | null, n: number, hist: Record<string, ScenarioStat> | null, band: number, weakTags: string[]): Slot[] => {
      const scn = p?.scenarios ?? [];
      const used = new Set<string>();
      const now = Date.now();
      return Array.from({ length: n }, (_, i) => {
        const cat = slotAt(p, i)?.cat ?? "";
        const pool = scn.filter((s) => s.cat === cat && !used.has(s.id));
        if (!pool.length) return { id: "free", title: "Free talk" };
        const w = pool.map((s) => {
          const h = hist?.[s.id];
          const days = h ? (now - h.lastTs) / 86_400_000 : 7; // unpracticed → full novelty
          const recency = Math.min(1, days / 7);
          const weakness = h?.avgRating !== undefined && h.avgRating <= 2 && days >= 3 ? 1.8 : 1;
          const tierFit = s.tier === band || s.tier === band + 1 ? 1.5 : s.tier < band ? 0.6 : 0.8;
          const tagFit = s.tags?.some((t) => weakTags.includes(t)) ? 1.3 : 1;
          return recency * weakness * tierFit * tagFit;
        });
        let r = Math.random() * w.reduce((a, b) => a + b, 0);
        let pick = pool[pool.length - 1];
        for (let j = 0; j < pool.length; j++) {
          r -= w[j];
          if (r <= 0) {
            pick = pool[j];
            break;
          }
        }
        used.add(pick.id);
        return { id: pick.id, title: pick.title, text: pick.text, tier: pick.tier };
      });
    },
    [],
  );

  const redraw = useCallback(
    () => setLineup(drawLineup(pack, cfgRef.current.chatsPerBlock, scnStats, stats?.band ?? 2, stats?.weakTags ?? [])),
    [pack, scnStats, stats, drawLineup],
  );

  useEffect(() => {
    if (packs !== null) redraw();
  }, [packs, redraw]);

  const makeEngine = useCallback(
    (sid: string, lvl: CefrLevel) =>
      new SuggestionEngine(sid, lvl, {
        onRender: (set) => {
          statsRef.current[set.source]++;
          setChips(set);
          setChipsStale(false);
          setHud((h) => ({ ...h, chipsSrc: set.source, fallbacks: h.fallbacks + (set.source === "tool" ? 0 : 1) }));
        },
        onMetric: (m) => post({ kind: m.kind, valueMs: m.valueMs, detail: m.detail }),
      }),
    [post],
  );

  const buildClient = useCallback(
    (lvl: CefrLevel, voiceName: string, topic?: string) => {
      const client = new GeminiLiveClient({
        model: LIVE_MODEL,
        voiceName,
        level: lvl,
        topic,
        callbacks: {
          onReady: () => setPhase("live"),
          onAudio: (b64) => {
            if (suppressRef.current) return; // user interrupted: drop this turn's audio
            playerRef.current?.enqueue(b64);
            if (!turnAudioStartedRef.current) {
              turnAudioStartedRef.current = true;
              engineRef.current?.audioStart((call: FunctionCall, ok: boolean) => {
                clientRef.current?.sendToolResponse(call, { rendered: ok });
              });
              // TTFA proxy: first audio after last detected endpoint.
              if (lastEndpointTsRef.current) {
                const ttfa = Math.round(performance.now() - lastEndpointTsRef.current);
                setHud((h) => (h.ttfaMs == null ? { ...h, ttfaMs: ttfa } : h));
                post({ kind: "ttfa", valueMs: ttfa });
                lastEndpointTsRef.current = 0;
              }
            }
          },
          onTranscript: (dir, text, finished) => {
            // While suppressed (post-interrupt), ignore the rest of Ava's transcript.
            if (dir === "out" && suppressRef.current) return;
            setLines((prev) => {
              const role = dir === "in" ? "user" : "assistant";
              const last = prev[prev.length - 1];
              if (last && last.role === role && !last.final) {
                const next = [...prev];
                next[next.length - 1] = { role, text, final: finished };
                return next;
              }
              return [...prev, { role, text, final: finished }];
            });
            if (dir === "in") {
              userTurnBufRef.current = text;
              if (finished) {
                lastEndpointTsRef.current = performance.now();
                post({ role: "user", text });
                engineRef.current?.newTurn();
                turnAudioStartedRef.current = false;
                setHud((h) => ({ ...h, ttfaMs: null }));
              }
            } else {
              asstTurnBufRef.current = text;
              if (finished) post({ role: "assistant", text });
            }
            engineRef.current?.setTranscripts(userTurnBufRef.current, asstTurnBufRef.current);
          },
          onToolCall: (calls) => {
            if (suppressRef.current) {
              // Ack without rendering so session state stays clean.
              for (const c of calls) clientRef.current?.sendToolResponse(c, { rendered: false });
              return;
            }
            for (const c of calls) engineRef.current?.handleToolCall(c);
          },
          onInterrupted: () => {
            suppressRef.current = false;
            playerRef.current?.flush(); // also opens the gate via onStateChange(false)
            setChipsStale(true);
          },
          onTurnComplete: () => {
            suppressRef.current = false;
            turnAudioStartedRef.current = false;
          },
          onGoAway: () => void renewRef.current?.(true),
          onError: (e) => {
            console.error("[live]", e);
            setError(e.message);
          },
          onClose: () => {
            // Identity check: our own closes (stop/renewal-swap) already nulled or
            // replaced clientRef — only an unexpected server close lands here.
            if (clientRef.current !== client) return;
            setAvaSpeaking(false);
            gateRef.current = false;
            if (blockRef.current && phaseRef.current === "live") endChatRef.current?.("drop");
            else setPhase((p) => (p === "renewing" ? p : "idle"));
          },
        },
      });
      return client;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [post],
  );

  /** 15-min cap renewal (safety net): new token → new WS → context + topic → swap. */
  const renewSession = useCallback(
    async (immediate = false) => {
      if (!immediate && phase !== "live") return;
      setPhase("renewing");
      try {
        const b = blockRef.current;
        const next = buildClient(level, voice, b ? slotTopic(b.lineup[b.slot].text, goalLine) : undefined);
        await next.connect();
        const ctx = lines
          .filter((l) => l.final && l.role !== "system")
          .slice(-RENEW_SUMMARY_TURNS)
          .map((l) => `${l.role === "user" ? "Learner" : "Coach"}: ${l.text}`)
          .join("\n");
        next.sendTextTurn(`[Session context carried over]\n${ctx}`, false);
        clientRef.current?.close();
        clientRef.current = next;
        suppressRef.current = false;
        turnAudioStartedRef.current = false;
        setPhase("live");
        post({ kind: "renewal", detail: { ok: true } });
        scheduleRenewal();
      } catch (err) {
        console.error("[renewal] failed, staying on current session:", err);
        setPhase("live");
        renewTimerRef.current = setTimeout(() => void renewSession(true), 30_000);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase, level, voice, goalLine, lines, post],
  );

  const scheduleRenewal = useCallback(() => {
    if (renewTimerRef.current) clearTimeout(renewTimerRef.current);
    renewTimerRef.current = setTimeout(() => void renewSession(true), RENEW_AT_MS);
  }, [renewSession]);

  // Keep the refs fresh so long-lived client closures always call the latest fns.
  renewRef.current = renewSession;

  const stop = useCallback((updateState = true) => {
    captureRef.current?.stop();
    captureRef.current = null;
    playerRef.current?.close();
    playerRef.current = null;
    clientRef.current?.close();
    clientRef.current = null;
    if (renewTimerRef.current) clearTimeout(renewTimerRef.current);
    gateRef.current = false;
    suppressRef.current = false;
    turnAudioStartedRef.current = false;
    setAvaSpeaking(false);
    if (updateState) setPhase("idle");
  }, []);

  /** One history line per completed chat — exactly-once via chatRef consumption. */
  const recordChat = useCallback((endedBy: ChatEndedBy) => {
    const c = chatRef.current;
    chatRef.current = null;
    if (!c) return;
    fetch("/api/history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "chat",
        ...c,
        minutes: Math.round((Date.now() - startedAtRef.current) / 6000) / 10,
        endedBy,
        metrics: statsRef.current,
      }),
    }).catch(() => {});
  }, []);

  /** Start one chat: fresh session id, scenario topic, mic, greeting nudge, journal. */
  const startChat = useCallback(
    async (slot: number) => {
      const blk = blockRef.current;
      if (!blk) return;
      blk.slot = slot;
      blk.nudged = { ten: false, half: false };
      const sc = blk.lineup[slot];
      setError(null);
      setLines([]);
      setChips(null);
      setChipsStale(false);
      setRated(false);
      setDebriefState("");
      setAvaSpeaking(false);
      setHud({ ttfaMs: null, chipsSrc: "-", fallbacks: 0 });
      sessionIdRef.current = newSessionId();
      userTurnBufRef.current = "";
      asstTurnBufRef.current = "";
      gateRef.current = false;
      suppressRef.current = false;
      turnAudioStartedRef.current = false;
      chatRef.current = null;
      statsRef.current = { tool: 0, fallback: 0, canned: 0, interrupts: 0 };
      setPhase("connecting");
      startedAtRef.current = Date.now();

      try {
        engineRef.current = makeEngine(sessionIdRef.current, level);
        playerRef.current = createPlayer(undefined, (playing) => {
          // Echo gate follows playback state (player debounce covers chunk gaps + speaker decay).
          gateRef.current = playing;
          setAvaSpeaking(playing);
        });
        clientRef.current = buildClient(level, voice, slotTopic(sc.text, goalLine));
        await clientRef.current.connect(); // opens WS, sends setup, waits setupComplete
        captureRef.current = await startCapture((b64) => {
          if (!gateRef.current) clientRef.current?.sendAudio(b64); // drop while Ava speaks
        });
        if (!blockRef.current) {
          stop(false); // Esc landed during connect — tear down silently
          return;
        }
        setPhase("live");
        chatRef.current = {
          packId: pack?.id ?? "",
          slot,
          role: slotAt(pack, slot)?.role ?? "chat",
          scenarioId: sc.id,
          ...(typeof sc.tier === "number" ? { tier: sc.tier } : {}),
          level,
          voice,
        };
        scheduleRenewal();

        // Open nudge: scenario slots start in character; free slots keep the lesson greeting.
        clientRef.current.sendTextTurn(
          sc.text
            ? "Start the scene now: you are already in character — open with ONE short in-character line, then stop and wait."
            : "Start the lesson now: greet the learner with one short sentence and ask ONE easy warm-up question about their day. Then stop and wait.",
        );
        post({ role: "system", text: `chat ${slot + 1}/${blk.lineup.length} · ${sc.id} · level ${level} · voice ${voice}` });
      } catch (err) {
        if (!blockRef.current) return; // Esc during connect — stop() already went to idle
        console.error(err);
        const e = err as { name?: string; message?: string };
        const friendly =
          e?.name === "NotAllowedError" || e?.name === "PermissionDeniedError"
            ? "Microphone access denied — allow mic permission for this site, then press Start again."
            : e?.name === "NotFoundError"
              ? "No microphone found — connect one and press Start again."
              : (e?.message ?? "Failed to start session");
        setError(friendly);
        setPhase("error");
        blockRef.current = null; // D3: a failed chat ends the block
        stop(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [level, voice, pack, goalLine, makeEngine, buildClient, post, scheduleRenewal, stop],
  );

  /** 12:00 hard stop (or unexpected close): record, tear down, then break or next chat. */
  const endChat = useCallback(
    (endedBy: ChatEndedBy) => {
      recordChat(endedBy);
      const b = blockRef.current;
      if (!b) return;
      stop(false);
      const chatNum = b.slot + 1;
      if (chatNum >= b.lineup.length) {
        b.breakStart = Date.now();
        setPhase("grand");
      } else if (cfgRef.current.breakAfterChats.includes(chatNum)) {
        b.breakStart = Date.now();
        setPhase("break");
      } else {
        void startChat(chatNum);
      }
    },
    [stop, startChat, recordChat],
  );

  /** Break expiry or Enter/Space skip: next chat, or finish after the grand break. */
  const endBreak = useCallback(() => {
    const b = blockRef.current;
    if (!b) return;
    if (b.slot + 1 >= b.lineup.length) {
      blockRef.current = null;
      setPhase("idle");
    } else {
      void startChat(b.slot + 1);
    }
  }, [startChat]);

  const endBlock = useCallback(() => {
    recordChat("user");
    blockRef.current = null;
    stop();
  }, [stop, recordChat]);

  endChatRef.current = endChat;
  endBreakRef.current = endBreak;

  const startBlock = useCallback(() => {
    blockRef.current = { lineup, slot: 0, blockStart: Date.now(), breakStart: 0, nudged: { ten: false, half: false } };
    void startChat(0);
  }, [lineup, startChat]);

  /** Local interrupt: stop audio now, discard the rest of this turn, reopen mic. */
  const interrupt = useCallback(() => {
    statsRef.current.interrupts++;
    suppressRef.current = true;
    turnAudioStartedRef.current = false;
    playerRef.current?.flush(); // triggers onStateChange(false) → gate opens
    setChipsStale(true);
    setAvaSpeaking(false);
    post({ kind: "error", detail: { event: "user_interrupt" } });
  }, [post]);

  /** 1–5 self-rating for the chat that just ended (server binds it to that record). */
  const rateChat = useCallback((value: number) => {
    setRated(true);
    fetch("/api/history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "rating", value }),
    }).catch(() => {});
  }, []);

  /** Opt-in coaching readout for the chat that just ended (D key; one Flash-Lite call over its journal). */
  const runDebrief = useCallback(() => {
    setDebriefState("wait");
    fetch("/api/debrief", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: sessionIdRef.current }),
    })
      .then((r) => r.json())
      .then((d) => setDebriefState(d?.debrief ? "ok" : "fail"))
      .catch(() => setDebriefState("fail"));
  }, []);

  const onChipPick = useCallback(
    (text: string) => {
      setLines((prev) => [...prev, { role: "user", text, final: true }]);
      setChipsStale(true);
      clientRef.current?.sendTextTurn(text);
      post({ role: "user", text, meta: { viaChip: true } });
    },
    [post],
  );

  const pickSlot = (i: number, id: string) =>
    setLineup((l) =>
      l.map((sl, j) => {
        if (j !== i) return sl;
        if (id === "free") return { id, title: "Free talk" };
        if (id === "custom") return { id, title: "Custom brief", text: sl.id === "custom" ? sl.text : "" };
        const s = (pack?.scenarios ?? []).find((x) => x.id === id);
        return s ? { id: s.id, title: s.title, text: s.text, tier: s.tier } : sl;
      }),
    );

  /** 📖 — book-club prefill: builds a custom brief from recent READ activity
   * (read-only reuse of the READ routes; the brief rides the existing custom-slot
   * path — block machine, packs, draw, wire contract and invariants untouched). */
  const prefillBookClub = useCallback(async (slotIdx: number) => {
    try {
      const [log, vocabRes] = await Promise.all([
        fetch("/api/readlog").then((x) => x.json()),
        fetch("/api/vocab").then((x) => x.json()),
      ]);
      const books = (log?.summary?.books ?? {}) as Record<string, { ts: number }>;
      const recent = Object.entries(books).sort((a, b) => b[1].ts - a[1].ts)[0];
      if (!recent || Date.now() - recent[1].ts > 7 * 86_400_000) {
        setError("no reading in the last 7 days — open a book in READ first");
        return;
      }
      const words = Object.entries((vocabRes?.vocab ?? {}) as Record<string, { st: number; last: number }>)
        .filter(([, r]) => r.st === 1)
        .sort((a, b) => b[1].last - a[1].last)
        .slice(0, 5)
        .map(([w]) => w);
      const brief =
        `Book club: discuss what the learner has been reading ("${recent[0].replace(/\.pdf$/i, "")}"). ` +
        "Ask what happened recently and their opinion of it" +
        (words.length ? `, and work these words in naturally when relevant: ${words.join(", ")}` : "") +
        ".";
      setLineup((l) =>
        l.map((sl, j) => (j === slotIdx ? { ...sl, id: "custom", title: "Custom brief", text: brief.slice(0, 400) } : sl)),
      );
      setError(null);
    } catch {
      setError("book-club prefill failed");
    }
  }, []);

  // Block tick (1 Hz): countdown render + timestamp-threshold transitions (no
  // setTimeout chains → immune to drift and background-tab throttling).
  useEffect(() => {
    if (phase === "idle" || phase === "error") return;
    const iv = setInterval(() => {
      const b = blockRef.current;
      if (b) {
        const cfg = cfgRef.current;
        const now = Date.now();
        if (phase === "live") {
          const elapsed = now - startedAtRef.current;
          const chatMs = cfg.chatMinutes * 60_000;
          if (b.lineup[b.slot].text) {
            if (!b.nudged.ten && cfg.chatMinutes > 2 && elapsed >= chatMs - 120_000) {
              b.nudged.ten = true;
              clientRef.current?.sendTextTurn(
                "[Time check: about two minutes remain in this scene. Begin wrapping up naturally.]",
                false,
              );
            }
            if (!b.nudged.half && cfg.chatMinutes > 0.5 && elapsed >= chatMs - 30_000) {
              b.nudged.half = true;
              clientRef.current?.sendTextTurn(
                "[Time check: close the scene now with one short in-character line.]",
                false,
              );
            }
          }
          if (elapsed >= chatMs) {
            endChatRef.current?.("timer");
            return;
          }
        } else if (
          (phase === "break" || phase === "grand") &&
          now - b.breakStart >= (phase === "grand" ? cfg.grandBreakMinutes : cfg.breakMinutes) * 60_000
        ) {
          endBreakRef.current?.();
          return;
        }
      }
      setTick((t) => t + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [phase]);

  useEffect(() => () => stop(false), [stop]); // unmount cleanup

  // Esc chain (READ parity): in a block → end block to startup; at startup → menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Escape") return;
      if (blockRef.current) endBlock();
      else {
        stop();
        router.push("/");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, stop, endBlock]);

  // T clocks + break keys (1–5 rate · Enter/Space skip), block phases only.
  // Capture phase (READ pattern); the input guard keeps keys out of any focused
  // form control.
  useEffect(() => {
    if (phase === "idle" || phase === "error") return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
      if (e.code === "KeyT") setShowTime((v) => !v);
      else if (phase === "break" || phase === "grand") {
        const digit = /^(?:Digit|Numpad)([1-5])$/.exec(e.code)?.[1];
        if (digit) rateChat(Number(digit));
        else if (e.code === "KeyD") runDebrief();
        else if (e.code === "Enter" || e.code === "Space") {
          e.preventDefault();
          endBreakRef.current?.();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [phase, rateChat, runDebrief]);

  const statusLabel =
    phase === "connecting"
      ? "Connecting…"
      : avaSpeaking
        ? "Ava is speaking — mic muted (echo gate)"
        : phase === "renewing"
          ? "Renewing session…"
          : "Listening — speak or tap a suggestion";

  // Break screen: fullscreen ring (shared component) + next-chat line + legend.
  if (phase === "break" || phase === "grand") {
    const b = blockRef.current!;
    const total = (phase === "grand" ? cfgRef.current.grandBreakMinutes : cfgRef.current.breakMinutes) * 60_000;
    const remaining = Math.max(0, total - (Date.now() - b.breakStart));
    return (
      <main className="drill" style={{ cursor: "none" }}>
        <BreakRing remaining={remaining} total={total} fontSize={96} />
        <div
          style={{
            position: "absolute",
            top: "calc(50% + 84px)",
            left: 0,
            right: 0,
            textAlign: "center",
            fontSize: 14,
            color: GRAY,
          }}
        >
          {phase === "grand"
            ? "block complete"
            : `next: chat ${b.slot + 2}/${b.lineup.length} · ${slotLabel(b.lineup[b.slot + 1])}`}
        </div>
        <div
          style={{ position: "absolute", bottom: 20, left: 0, right: 0, textAlign: "center", fontSize: 12, color: GRAY }}
        >
          {rated ? "rated ✓ · " : "rate 1–5 · "}
          {debriefState === ""
            ? "D debrief"
            : debriefState === "wait"
              ? "debrief…"
              : debriefState === "ok"
                ? "debrief ✓"
                : "debrief ✗"}{" "}
          · ? keys
        </div>
        {showTime && (
          <div className="drill-br" style={{ fontSize: CLOCK_FONT_PX, color: GRAY }}>
            <div>{hhmmss(Date.now() - b.blockStart)}</div>
            <div>{clock()}</div>
          </div>
        )}
        <KeyHelp screen="talk" button={false} />
      </main>
    );
  }

  const selectDisabled = phase === "connecting" || phase === "live" || phase === "renewing";
  const selectors = (
    <>
      <label
        style={s.label}
        title={
          "CEFR level (A2 elementary → C1 advanced). Controls three things:\n" +
          "1) Ava's vocabulary & grammar complexity,\n" +
          "2) suggestion difficulty (the 'Level up' chip targets one band higher),\n" +
          "3) how long Ava waits before treating your pause as end-of-turn (A2 = 850ms … C1 = 600ms), so beginners are never cut off mid-thought."
        }
      >
        Level{" "}
        <select
          className="sf-select"
          value={level}
          disabled={selectDisabled}
          onChange={(e) => setLevel(e.target.value as CefrLevel)}
        >
          {CEFR_LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      <label
        style={s.label}
        title={
          "Ava's voice persona — Google's prebuilt native-audio voices (the full TTS voice library is supported). " +
          "Purely presentation: timbre, gender and accent character. No effect on latency or cost. Preview all voices in Google AI Studio."
        }
      >
        Voice{" "}
        <select className="sf-select" value={voice} disabled={selectDisabled} onChange={(e) => setVoice(e.target.value)}>
          {VOICES.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    </>
  );

  // Startup screen (same pattern as DRILL/READ): title → settings → lineup → action → menu.
  if (phase === "idle" || phase === "error") {
    return (
      <main className="screen">
        <h1 style={{ fontSize: 40, letterSpacing: 6, margin: 0 }}>TALK</h1>
        <p style={{ color: GRAY, fontSize: 13, marginTop: 6 }}>
          live conversation with Ava · {LIVE_MODEL}
        </p>
        <div style={{ display: "flex", gap: 12, marginTop: 24 }}>{selectors}</div>
        {(packs ?? []).length > 1 && (
          <label style={{ ...s.label, marginTop: 16 }} title="Deck pack — slot skeleton + scenario deck">
            Pack{" "}
            <select className="sf-select" value={packId} onChange={(e) => switchPack(e.target.value)}>
              <option value="">free talk</option>
              {(packs ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.scenarioCount}
                </option>
              ))}
            </select>
          </label>
        )}
        <label
          style={{ ...s.label, marginTop: 10 }}
          title="Optional one-line focus — appended to every brief in this block (the single documented topic extension, D-T1)"
        >
          Goal{" "}
          <select className="sf-select" value={goalPick} onChange={(e) => setGoalPick(e.target.value)}>
            <option value="">none</option>
            {(pack?.goals ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
            <option value="custom">Custom…</option>
          </select>
        </label>
        {goalPick === "custom" && (
          <input
            className="book-search"
            style={{ marginTop: 6, width: "min(620px, 92vw)" }}
            value={goalText}
            maxLength={200}
            placeholder="one-line focus for this block…"
            aria-label="Block goal"
            onChange={(e) => setGoalText(e.target.value)}
          />
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 20, width: "min(620px, 92vw)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12.5, color: GRAY }}>
              lineup — {cfgRef.current.chatsPerBlock} × {cfgRef.current.chatMinutes} min · breaks after{" "}
              {cfgRef.current.breakAfterChats.join(" & ")}
            </span>
            <button className="sf-btn sf-btn-outline sf-nav" title="Re-draw all slots" onClick={redraw}>
              ↻
            </button>
          </div>
          {lineup.map((sl, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: GRAY, width: 96, textAlign: "right", flexShrink: 0 }}>
                {i + 1} {slotAt(pack, i)?.role ?? "chat"}
              </span>
              <select
                className="sf-select"
                style={{ flex: 1 }}
                value={sl.id}
                onChange={(e) => pickSlot(i, e.target.value)}
              >
                <option value="free">Free talk</option>
                {(pack?.scenarios ?? [])
                  .filter((x) => x.cat === (slotAt(pack, i)?.cat ?? ""))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id} · {x.title} — t{x.tier}
                    </option>
                  ))}
                <option value="custom">Custom…</option>
              </select>
              {sl.id === "custom" && (
                <>
                  <input
                    className="book-search"
                    style={{ flex: 2, minWidth: 220 }}
                    value={sl.text ?? ""}
                    maxLength={400}
                    placeholder="one-line scenario brief…"
                    aria-label={`Custom scenario for chat ${i + 1}`}
                    onChange={(e) =>
                      setLineup((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))
                    }
                  />
                  <button
                    className="sf-btn sf-btn-outline sf-nav"
                    title="Prefill from recent READ activity (latest book + learning words)"
                    onClick={() => void prefillBookClub(i)}
                  >
                    📖
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
        <button
          className="sf-btn"
          style={{ marginTop: 14 }}
          onClick={startBlock}
          disabled={lineup.length === 0}
        >
          Start block
        </button>
        <KeyHint />
        {error && <div style={{ ...s.error, marginTop: 8 }}>! {error}</div>}
        <a href="/" className="menu-link">← menu</a>
        <KeyHelp screen="talk" />
      </main>
    );
  }

  // Live screen — also renders during connecting/renewing inside a block.
  const b = blockRef.current;
  return (
    <main style={s.main}>
      <header style={s.header}>
        <div>
          <h1 style={s.h1}>Loop · Talk</h1>
          <div style={s.sub}>
            {b ? `chat ${b.slot + 1}/${b.lineup.length} · ${slotLabel(b.lineup[b.slot])}` : "Live conversation"} ·{" "}
            {LIVE_MODEL}
          </div>
        </div>
        <div style={s.controls}>
          {selectors}
          <KeyHelp screen="talk" inline />
        </div>
      </header>

      <section className="sf-card" style={s.transcriptCard}>
        <TranscriptPanel lines={lines} />
      </section>

      <section className="sf-card" style={s.chipsCard}>
        <div style={s.chipsHint}>
          Say one of these — or ignore them and speak naturally. Tap to send as your line.
        </div>
        <SuggestionChips set={chips} stale={chipsStale} disabled={false} onPick={onChipPick} />
      </section>

      <footer style={s.footer}>
        <div style={s.btnRow}>
          <button className="sf-btn sf-btn-outline" onClick={endBlock}>
            End block
          </button>
          {avaSpeaking && phase === "live" && (
            <button className="sf-btn sf-btn-outline" onClick={interrupt} title="Stop Ava immediately and take the floor">
              Interrupt
            </button>
          )}
        </div>
        <div style={s.hud}>
          <span style={statusDot(phase === "live")} /> {statusLabel}
          {" · chips: "}
          <b style={{ color: hud.chipsSrc === "tool" ? "#ffffff" : hud.chipsSrc === "fallback" ? "#aaaaaa" : "#666666" }}>
            {hud.chipsSrc}
          </b>
          {hud.ttfaMs != null ? ` · TTFA ≈ ${hud.ttfaMs}ms` : ""}
          {hud.fallbacks > 0 ? ` · fallbacks: ${hud.fallbacks}` : ""}
        </div>
      </footer>

      {showTime && b && (
        <div className="drill-br" style={{ fontSize: CLOCK_FONT_PX, color: GRAY }}>
          <div>{mmss(Math.max(0, cfgRef.current.chatMinutes * 60_000 - (Date.now() - startedAtRef.current)))}</div>
          <div>{hhmmss(Date.now() - b.blockStart)}</div>
          <div>{clock()}</div>
        </div>
      )}
      {error && <div style={s.error}>! {error}</div>}
    </main>
  );
}

const statusDot = (live: boolean): React.CSSProperties => ({
  width: 8,
  height: 8,
  borderRadius: 99,
  display: "inline-block",
  background: live ? "#ffffff" : "#333333",
  boxShadow: live ? "0 0 6px #ffffff" : "none",
  border: "1px solid #ffffff55",
});

const s: Record<string, React.CSSProperties> = {
  main: { position: "relative", maxWidth: 860, margin: "0 auto", padding: 24, display: "flex", flexDirection: "column", gap: 16, minHeight: "100dvh" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" },
  h1: { margin: 0, fontSize: 26, letterSpacing: -0.5, color: "#ffffff" },
  sub: { fontSize: 12.5, color: "#999999" },
  controls: { display: "flex", gap: 12 },
  label: { fontSize: 13, color: "#cccccc", display: "flex", alignItems: "center", gap: 6, cursor: "help" },
  transcriptCard: { flex: 1, minHeight: 240, padding: 12, display: "flex" },
  chipsCard: { padding: 16, display: "flex", flexDirection: "column", gap: 12 },
  chipsHint: { fontSize: 12.5, color: "#999999", textAlign: "center" },
  footer: { display: "flex", flexDirection: "column", alignItems: "center", gap: 10, paddingBottom: 12 },
  btnRow: { display: "flex", gap: 10 },
  hud: { fontSize: 12, color: "#bbbbbb", display: "flex", alignItems: "center", gap: 6 },
  error: { color: "#ffffff", fontWeight: 600, fontSize: 13, textAlign: "center", border: "1px solid #ffffff44", borderRadius: 10, padding: "8px 14px" },
};
