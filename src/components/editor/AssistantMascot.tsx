"use client";

/** "Clappy", the assistant's mascot: a round purple buddy wearing a clapper
 * cap, with big glossy eyes and brows that change with its mood.
 * Its mood follows what the assistant is doing - it watches the pointer
 * while idle, leans in while you type, looks around while thinking, claps
 * away while working, jumps when an edit is done, sweats when something
 * fails and dozes off when left alone. Click it for a reaction.
 * Pure SVG and CSS; still for people who prefer reduced motion. */
import { useEffect, useId, useRef, useState } from "react";

export type MascotMood = "idle" | "listening" | "thinking" | "working" | "happy" | "oops" | "sleepy" | "walking" | "waving";

const QUIPS = [
  "Cut! …no wait, keep rolling.",
  "I only clap for good edits.",
  "Ready for my close-up.",
  "Have you tried turning the pauses off?",
  "I'm a clapperboard. Applause is my job.",
  "Take 47. Still fabulous.",
  "Psst: ask me to remove the ums.",
  "I'd blink less if you edited faster.",
  "Plot twist: you're the director.",
];

const CSS = `
.wcm { overflow: visible; }
.wcm * { transform-box: fill-box; }
.wcm .m-all { transform-origin: 50% 100%; animation: wcm-bob 3.2s ease-in-out infinite; }
.wcm .m-eyes { transform-origin: center; animation: wcm-blink 4.6s infinite; }
.wcm .m-clap { transform-origin: 6% 100%; }
.wcm .m-arm-l { transform-origin: 100% 0%; }
.wcm .m-arm-r { transform-origin: 0% 0%; }
.wcm .m-extra { opacity: 0; }
.wcm .m-brows { transition: transform .2s ease; }

.wcm.listening .m-all { animation: wcm-lean 1.6s ease-in-out infinite; }
.wcm.listening .m-clap { animation: wcm-clap-slow 2.4s ease-in-out infinite; }

.wcm.thinking .m-look { animation: wcm-look 2.4s ease-in-out infinite; }
.wcm.thinking .m-dots { opacity: 1; }
.wcm.thinking .m-dots circle { animation: wcm-dot 1.2s ease-in-out infinite; }
.wcm.thinking .m-dots circle:nth-child(2) { animation-delay: .2s; }
.wcm.thinking .m-dots circle:nth-child(3) { animation-delay: .4s; }
.wcm.thinking .m-arm-r { animation: wcm-chin 2.4s ease-in-out infinite; }

.wcm.working .m-all { animation: wcm-wiggle .5s ease-in-out infinite; }
.wcm.working .m-clap { animation: wcm-clap .35s ease-in-out infinite; }
.wcm.working .m-sweat { opacity: 1; animation: wcm-drip 1.2s ease-in infinite; }
.wcm.working .m-arm-l { animation: wcm-pump .35s ease-in-out infinite; }
.wcm.working .m-arm-r { animation: wcm-pump .35s ease-in-out infinite reverse; }

.wcm.happy .m-all { animation: wcm-jump .7s cubic-bezier(.3,1.6,.5,1) infinite; }
.wcm.happy .m-clap { animation: wcm-clap .7s ease-in-out infinite; }
.wcm.happy .m-sparks { opacity: 1; }
.wcm.happy .m-sparks path { animation: wcm-spark .7s ease-out infinite; transform-origin: center; }
.wcm.happy .m-sparks path:nth-child(2) { animation-delay: .15s; }
.wcm.happy .m-sparks path:nth-child(3) { animation-delay: .3s; }
.wcm.happy .m-arm-l { animation: wcm-wave-l .35s ease-in-out infinite alternate; }
.wcm.happy .m-arm-r { animation: wcm-wave-r .35s ease-in-out infinite alternate; }

.wcm.oops .m-all { animation: wcm-shake .45s ease-in-out 3; }
.wcm.oops .m-sweat { opacity: 1; }
.wcm.oops .m-brows { opacity: 1; }

.wcm.sleepy .m-all { animation: wcm-breathe 4s ease-in-out infinite; }
.wcm.sleepy .m-eyes { animation: none; }
.wcm.sleepy .m-zzz { opacity: 1; }
.wcm.sleepy .m-zzz text { animation: wcm-z 3s ease-in-out infinite; }
.wcm.sleepy .m-zzz text:nth-child(2) { animation-delay: 1s; }
.wcm.sleepy .m-zzz text:nth-child(3) { animation-delay: 2s; }

.wcm .m-foot-l, .wcm .m-foot-r { transform-origin: center; }
.wcm.walking .m-all { animation: wcm-walkbob .45s ease-in-out infinite; }
.wcm.walking .m-foot-l { animation: wcm-step .45s ease-in-out infinite; }
.wcm.walking .m-foot-r { animation: wcm-step .45s ease-in-out infinite -.225s; }
.wcm.walking .m-arm-l { animation: wcm-swing .45s ease-in-out infinite; }
.wcm.walking .m-arm-r { animation: wcm-swing .45s ease-in-out infinite reverse; }
.wcm.walking .m-clap { animation: wcm-clap-slow .9s ease-in-out infinite; }

.wcm.waving .m-all { animation: wcm-bob 1.6s ease-in-out infinite; }
.wcm.waving .m-arm-r { animation: wcm-wave-r .3s ease-in-out infinite alternate; }

.wcm.poked .m-all { animation: wcm-boing .6s cubic-bezier(.3,1.8,.5,1) 1; }
@keyframes wcm-walkbob { 0%,100% { transform: translateY(0) rotate(-2deg) } 50% { transform: translateY(-3px) rotate(2deg) } }
@keyframes wcm-step { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-5px) } }
@keyframes wcm-swing { 0%,100% { transform: rotate(-18deg) } 50% { transform: rotate(18deg) } }

@keyframes wcm-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-2.5px) } }
@keyframes wcm-breathe { 0%,100% { transform: scale(1,1) } 50% { transform: scale(1.03,.97) } }
@keyframes wcm-lean { 0%,100% { transform: rotate(-4deg) } 50% { transform: rotate(-7deg) translateY(-1px) } }
@keyframes wcm-blink { 0%,92%,100% { transform: scaleY(1) } 95% { transform: scaleY(.08) } }
@keyframes wcm-look { 0%,100% { transform: translate(0,0) } 25% { transform: translate(-3px,-3px) } 55% { transform: translate(3px,-3px) } 80% { transform: translate(0,-1px) } }
@keyframes wcm-dot { 0%,100% { transform: translateY(0); opacity: .4 } 50% { transform: translateY(-3px); opacity: 1 } }
@keyframes wcm-chin { 0%,100% { transform: rotate(-60deg) } 50% { transform: rotate(-70deg) } }
@keyframes wcm-wiggle { 0%,100% { transform: rotate(-3deg) } 50% { transform: rotate(3deg) } }
@keyframes wcm-clap { 0%,100% { transform: rotate(0) } 50% { transform: rotate(-28deg) } }
@keyframes wcm-clap-slow { 0%,70%,100% { transform: rotate(0) } 85% { transform: rotate(-14deg) } }
@keyframes wcm-pump { 0%,100% { transform: rotate(-10deg) } 50% { transform: rotate(25deg) } }
@keyframes wcm-drip { 0% { transform: translateY(0); opacity: 1 } 100% { transform: translateY(10px); opacity: 0 } }
@keyframes wcm-jump { 0%,100% { transform: translateY(0) scale(1,1) } 15% { transform: translateY(0) scale(1.08,.9) } 50% { transform: translateY(-12px) scale(.96,1.05) } }
@keyframes wcm-spark { 0% { transform: scale(.2); opacity: 0 } 40% { opacity: 1 } 100% { transform: scale(1.3); opacity: 0 } }
@keyframes wcm-wave-l { from { transform: rotate(40deg) } to { transform: rotate(80deg) } }
@keyframes wcm-wave-r { from { transform: rotate(-40deg) } to { transform: rotate(-80deg) } }
@keyframes wcm-shake { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-4px) rotate(-3deg) } 75% { transform: translateX(4px) rotate(3deg) } }
@keyframes wcm-z { 0% { transform: translate(0,0); opacity: 0 } 30% { opacity: 1 } 100% { transform: translate(8px,-14px); opacity: 0 } }
@keyframes wcm-boing { 0% { transform: scale(1,1) } 30% { transform: scale(1.15,.82) } 60% { transform: scale(.92,1.1) translateY(-6px) } 100% { transform: scale(1,1) } }
@media (prefers-reduced-motion: reduce) { .wcm, .wcm * { animation: none !important; } }
`;

/** The face for each mood: mouth and eyebrows (left, right). */
const MOUTHS: Record<MascotMood, string> = {
  idle: "M53 83 Q60 89 67 83",
  listening: "M55 84 Q60 87.5 65 84",
  thinking: "M55 86 Q60 84 66 85",
  working: "M53 82 Q60 91 67 82 Q60 85 53 82 Z",
  happy: "M50 80 Q60 95 70 80 Q60 84.5 50 80 Z",
  oops: "M53 87 Q56.5 83 60 87 Q63.5 91 67 87",
  sleepy: "M57 85 Q60 87 63 85",
  walking: "M54 83 Q60 88.5 66 83",
  waving: "M51 81 Q60 93 69 81 Q60 85 51 81 Z",
};

const BROWS: Record<MascotMood, [string, string]> = {
  idle: ["M39 49 Q45.5 46 52 48.5", "M68 48.5 Q74.5 46 81 49"],
  listening: ["M39 47 Q45.5 44 52 46.5", "M68 46.5 Q74.5 44 81 47"],
  thinking: ["M39 46 Q45.5 41.5 52 45", "M68 50 Q74.5 49.5 81 50.5"],
  working: ["M39 46.5 L52 50", "M68 50 L81 46.5"],
  happy: ["M39 47.5 Q45.5 42.5 52 46.5", "M68 46.5 Q74.5 42.5 81 47.5"],
  oops: ["M39 50.5 L52 45.5", "M68 45.5 L81 50.5"],
  sleepy: ["M40 52 Q45.5 51 51 52", "M69 52 Q74.5 51 80 52"],
  walking: ["M39 48.5 Q45.5 45.5 52 48", "M68 48 Q74.5 45.5 81 48.5"],
  waving: ["M39 47.5 Q45.5 42.5 52 46.5", "M68 46.5 Q74.5 42.5 81 47.5"],
};

const INK = "#21164f";

export default function AssistantMascot({
  mood = "idle",
  size = 96,
  still = false,
  talk = true,
  onActivate,
  look: lookAt,
}: {
  mood?: MascotMood;
  size?: number;
  still?: boolean;
  talk?: boolean;
  /** Called on click, after its little reaction. */
  onActivate?: () => void;
  /** Where the pupils point (-1..1 each way), instead of following the pointer. */
  look?: { x: number; y: number };
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [poked, setPoked] = useState(false);
  const [quip, setQuip] = useState<string | null>(null);
  const follows = !still && !lookAt && (mood === "idle" || mood === "listening" || mood === "waving");

  // The pupils follow the pointer while idle.
  useEffect(() => {
    if (!follows) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = svg.current?.getBoundingClientRect();
        if (!r) return;
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height * 0.55);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 200);
        setLook({ x: (dx / d) * 3.2 * k, y: (dy / d) * 3 * k });
      });
    };
    window.addEventListener("pointermove", move);
    return () => {
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, [follows]);

  useEffect(() => {
    if (!quip) return;
    const t = setTimeout(() => setQuip(null), 3200);
    return () => clearTimeout(t);
  }, [quip]);

  const poke = () => {
    if (still) return;
    setPoked(true);
    setTimeout(() => setPoked(false), 650);
    if (talk) setQuip(QUIPS[Math.floor(Math.random() * QUIPS.length)]);
    onActivate?.();
  };

  const pupil = lookAt ? { x: lookAt.x * 3.2, y: lookAt.y * 3 } : follows ? look : { x: 0, y: 0 };
  const closed = mood === "sleepy";
  const squint = mood === "happy" || mood === "waving";
  const face: MascotMood = still ? "idle" : mood;
  const uid = `wcm${useId().replace(/:/g, "")}`;

  return (
    <div className="relative inline-flex flex-col items-center" style={{ width: size }}>
      {quip && (
        <div
          className="absolute bottom-full left-1/2 z-10 mb-1 w-max max-w-[180px] -translate-x-1/2 rounded-xl border border-border bg-surface px-2 py-1 text-center text-[11px] text-foreground shadow"
          role="status"
        >
          {quip}
        </div>
      )}
      <style>{CSS}</style>
      <svg
        ref={svg}
        viewBox="0 0 120 120"
        width={size}
        height={size}
        className={`wcm ${still ? "" : mood} ${poked ? "poked" : ""}`}
        onClick={poke}
        role={still ? "img" : "button"}
        aria-label={still ? "Assistant" : "The assistant's mascot. Click it."}
        style={{ cursor: still ? "default" : "pointer" }}
      >
        <defs>
          <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#9c82ff" />
            <stop offset=".55" stopColor="#7c5cff" />
            <stop offset="1" stopColor="#5a3bd9" />
          </linearGradient>
          <linearGradient id={`${uid}-cap`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e6e1ff" />
          </linearGradient>
          <radialGradient id={`${uid}-eye`} cx=".4" cy=".35" r=".75">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#e9e6fb" />
          </radialGradient>
          <radialGradient id={`${uid}-iris`} cx=".45" cy=".4" r=".7">
            <stop offset="0" stopColor="#3a2c86" />
            <stop offset="1" stopColor="#140c38" />
          </radialGradient>
        </defs>
        <ellipse cx="60" cy="114" rx="27" ry="3.6" fill="currentColor" opacity=".16" />
        <g className="m-all">
          {/* Shoes */}
          <g className="m-foot-l">
            <ellipse cx="46" cy="108.5" rx="9.5" ry="4.8" fill="#f6f4ff" stroke={INK} strokeOpacity=".3" strokeWidth="1.2" />
            <path d="M37 109.5 Q46 113.5 55 109.5" stroke={INK} strokeOpacity=".35" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          </g>
          <g className="m-foot-r">
            <ellipse cx="74" cy="108.5" rx="9.5" ry="4.8" fill="#f6f4ff" stroke={INK} strokeOpacity=".3" strokeWidth="1.2" />
            <path d="M65 109.5 Q74 113.5 83 109.5" stroke={INK} strokeOpacity=".35" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          </g>
          {/* Arms with mitten hands */}
          <g className="m-arm-l">
            <path d="M27 72 Q17 76 16 86" stroke="#5a3bd9" strokeWidth="6.5" strokeLinecap="round" fill="none" />
            <circle cx="16" cy="88" r="5.5" fill="#f6f4ff" stroke={INK} strokeOpacity=".3" strokeWidth="1.2" />
          </g>
          <g className="m-arm-r">
            <path d="M93 72 Q103 76 104 86" stroke="#5a3bd9" strokeWidth="6.5" strokeLinecap="round" fill="none" />
            <circle cx="104" cy="88" r="5.5" fill="#f6f4ff" stroke={INK} strokeOpacity=".3" strokeWidth="1.2" />
          </g>
          {/* Body */}
          <rect x="23" y="39" width="74" height="66" rx="27" fill={`url(#${uid}-body)`} />
          <path d="M34 50 Q42 43 56 42" stroke="#fff" strokeOpacity=".35" strokeWidth="4" strokeLinecap="round" fill="none" />
          {/* Tummy with a play button */}
          <ellipse cx="60" cy="94" rx="15" ry="8" fill="#fff" opacity=".14" />
          <path d="M57 90.5 L64.5 94 L57 97.5 Z" fill="#fff" opacity=".85" />
          {/* Slate band under the cap */}
          <rect x="29" y="36" width="62" height="7" rx="3.5" fill={INK} />
          <path d="M35 36 L41 36 L38 43 L32 43 Z M50 36 L56 36 L53 43 L47 43 Z M65 36 L71 36 L68 43 L62 43 Z M80 36 L86 36 L83 43 L77 43 Z" fill="#f6f4ff" opacity=".9" />
          {/* Clapper cap, hinged at the left */}
          <g className="m-clap">
            <rect x="26" y="24" width="68" height="12" rx="5" fill={`url(#${uid}-cap)`} stroke={INK} strokeOpacity=".3" strokeWidth="1.2" />
            <path d="M36 24 L43 24 L37 36 L30 36 Z M52 24 L59 24 L53 36 L46 36 Z M68 24 L75 24 L69 36 L62 36 Z M84 24 L91 24 L85 36 L78 36 Z" fill="#22d3ee" />
            <circle cx="30" cy="33" r="2" fill={INK} />
          </g>
          {/* Eyebrows */}
          <g className="m-brows" stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
            <path d={BROWS[face][0]} style={{ transition: "d .2s ease" }} />
            <path d={BROWS[face][1]} style={{ transition: "d .2s ease" }} />
          </g>
          {/* Eyes */}
          <g className="m-eyes">
            {closed ? (
              <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
                <path d="M39 64 Q46 69 53 64" />
                <path d="M67 64 Q74 69 81 64" />
              </g>
            ) : squint ? (
              <g stroke={INK} strokeWidth="3.4" strokeLinecap="round" fill="none">
                <path d="M39 66 Q46 57 53 66" />
                <path d="M67 66 Q74 57 81 66" />
              </g>
            ) : (
              <>
                <ellipse cx="46" cy="63" rx="10" ry="11.5" fill={`url(#${uid}-eye)`} />
                <ellipse cx="74" cy="63" rx="10" ry="11.5" fill={`url(#${uid}-eye)`} />
                <g
                  style={{
                    transform: `translate(${pupil.x}px, ${pupil.y}px)`,
                    transition: "transform .12s ease-out",
                  }}
                >
                  <g className="m-look">
                    <circle cx="46" cy="64" r={mood === "oops" ? 3.6 : 5.6} fill={`url(#${uid}-iris)`} />
                    <circle cx="74" cy="64" r={mood === "oops" ? 3.6 : 5.6} fill={`url(#${uid}-iris)`} />
                    <circle cx="48" cy="61.6" r="2" fill="#fff" />
                    <circle cx="76" cy="61.6" r="2" fill="#fff" />
                    <circle cx="44.6" cy="66.4" r=".9" fill="#fff" opacity=".8" />
                    <circle cx="72.6" cy="66.4" r=".9" fill="#fff" opacity=".8" />
                  </g>
                </g>
              </>
            )}
          </g>
          {/* Cheeks and mouth */}
          <ellipse cx="36" cy="78" rx="5" ry="3.2" fill="#ff8fb3" opacity=".6" />
          <ellipse cx="84" cy="78" rx="5" ry="3.2" fill="#ff8fb3" opacity=".6" />
          <path
            d={MOUTHS[face]}
            stroke={INK}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={face === "happy" || face === "working" || face === "waving" ? "#ff5f86" : "none"}
          />
          {/* Sweat drop */}
          <path className="m-sweat m-extra" d="M97 47 Q101.5 54.5 97 58 Q92.5 54.5 97 47 Z" fill="#7cd8ff" />
        </g>
        {/* Thought dots */}
        <g className="m-dots m-extra" fill="#b9acff">
          <circle cx="94" cy="18" r="3" />
          <circle cx="103" cy="12" r="3.5" />
          <circle cx="112" cy="5" r="4" />
        </g>
        {/* Sparkles */}
        <g className="m-sparks m-extra" fill="#ffd166">
          <path d="M10 30 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" />
          <path d="M108 24 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" />
          <path d="M60 4 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 z" />
        </g>
        {/* Zzz */}
        <g className="m-zzz m-extra" fill="#b9acff" fontWeight="700" fontFamily="sans-serif">
          <text x="94" y="28" fontSize="10">
            z
          </text>
          <text x="99" y="20" fontSize="12">
            z
          </text>
          <text x="105" y="11" fontSize="14">
            Z
          </text>
        </g>
      </svg>
    </div>
  );
}
