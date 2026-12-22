// The architecture picture on /how-it-works/architecture. Hand-built SVG so it
// stays crisp; colours come from the arch-* classes in global.css. Two layouts:
// wide for desktop, stacked for phones.

function Box({
  x,
  y,
  w,
  h,
  title,
  lines,
  accent,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  lines: string[];
  accent?: boolean;
}) {
  const cx = x + w / 2;
  const top = y + h / 2 - (lines.length * 17) / 2;
  return (
    <g>
      <rect className={accent ? "arch-box arch-box-accent" : "arch-box"} x={x} y={y} width={w} height={h} rx={10} />
      <text className="arch-title" x={cx} y={top + 4} textAnchor="middle">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={l} className="arch-sub" x={cx} y={top + 23 + i * 17} textAnchor="middle">
          {l}
        </text>
      ))}
    </g>
  );
}

function Arrowhead({ id }: { id: string }) {
  return (
    <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path className="arch-arrowhead" d="M0 0 L10 5 L0 10 z" />
    </marker>
  );
}

const LOCAL = [
  { title: "Ollama", lines: ["nomic-embed-text", "embeddings"] },
  { title: "Qdrant", lines: ["dense + sparse", "vectors"] },
  { title: "Postgres", lines: ["Spaces, chats,", "users"] },
  { title: "Reranker", lines: ["bge-reranker-v2-m3", "in the API process"] },
];

const SUMMARY =
  "The browser talks to the local API. The API uses Ollama for embeddings, Qdrant for search, Postgres for Spaces and chats, and a local reranker. For answers it calls the LocalCortex Worker on Cloudflare, which checks the Firebase sign-in, keeps each user's usage ledger and calls Workers AI.";

function Wide() {
  const boxW = 150;
  const gap = 14;
  const xs = LOCAL.map((_, i) => 24 + i * (boxW + gap));
  const apiMid = 24 + (4 * boxW + 3 * gap) / 2;
  return (
    <svg className="arch-svg arch-wide" viewBox="0 0 960 400" role="img" aria-labelledby="arch-wide-title">
      <title id="arch-wide-title">{SUMMARY}</title>
      <defs>
        <Arrowhead id="arch-arrow-w" />
      </defs>
      <rect className="arch-boundary" x={4} y={4} width={680} height={392} rx={14} />
      <text className="arch-boundary-label" x={22} y={30}>
        [ YOUR MACHINE ]
      </text>
      <rect className="arch-boundary" x={700} y={4} width={256} height={392} rx={14} />
      <text className="arch-boundary-label" x={718} y={30}>
        [ CLOUDFLARE ]
      </text>

      <Box x={apiMid - 120} y={46} w={240} h={64} title="Browser" lines={["chat app · port 8080 or 5173"]} />
      <Box x={apiMid - 120} y={160} w={240} h={70} title="Local API" lines={["Express · port 3000"]} accent />

      <line className="arch-line" x1={apiMid} y1={112} x2={apiMid} y2={158} markerEnd="url(#arch-arrow-w)" />
      <text className="arch-edge" x={apiMid + 10} y={140}>
        questions, uploads
      </text>

      <path className="arch-line" d={`M${apiMid} 232 V266`} />
      <path className="arch-line" d={`M${xs[0] + boxW / 2} 266 H${xs[3] + boxW / 2}`} />
      {xs.map((x) => (
        <line key={x} className="arch-line" x1={x + boxW / 2} y1={266} x2={x + boxW / 2} y2={298} markerEnd="url(#arch-arrow-w)" />
      ))}
      {LOCAL.map((s, i) => (
        <Box key={s.title} x={xs[i]} y={300} w={boxW} h={76} title={s.title} lines={s.lines} />
      ))}

      <Box x={718} y={160} w={220} h={70} title="Worker" lines={["sign-in check", "usage ledger"]} accent />
      <Box x={718} y={300} w={220} h={76} title="Workers AI" lines={["Gemma · GLM · Granite"]} />
      <line className="arch-line" x1={apiMid + 122} y1={195} x2={716} y2={195} markerEnd="url(#arch-arrow-w)" />
      <text className="arch-edge" x={(apiMid + 122 + 716) / 2} y={186} textAnchor="middle">
        prompt + ID token
      </text>
      <line className="arch-line" x1={828} y1={232} x2={828} y2={298} markerEnd="url(#arch-arrow-w)" />
    </svg>
  );
}

function Narrow() {
  const boxW = 150;
  const boxH = 72;
  const pos = [
    { x: 20, y: 250 },
    { x: 190, y: 250 },
    { x: 20, y: 340 },
    { x: 190, y: 340 },
  ];
  return (
    <svg className="arch-svg arch-narrow" viewBox="0 0 360 700" role="img" aria-labelledby="arch-narrow-title">
      <title id="arch-narrow-title">{SUMMARY}</title>
      <defs>
        <Arrowhead id="arch-arrow-n" />
      </defs>
      <rect className="arch-boundary" x={4} y={4} width={352} height={428} rx={14} />
      <text className="arch-boundary-label" x={20} y={28}>
        [ YOUR MACHINE ]
      </text>

      <Box x={70} y={44} w={220} h={60} title="Browser" lines={["chat app"]} />
      <Box x={70} y={150} w={220} h={60} title="Local API" lines={["Express · port 3000"]} accent />
      <line className="arch-line" x1={180} y1={106} x2={180} y2={148} markerEnd="url(#arch-arrow-n)" />

      <path className="arch-line" d="M180 212 V236" />
      <path className="arch-line" d={`M${pos[0].x + boxW / 2} 236 H${pos[1].x + boxW / 2}`} />
      <line className="arch-line" x1={pos[0].x + boxW / 2} y1={236} x2={pos[0].x + boxW / 2} y2={248} markerEnd="url(#arch-arrow-n)" />
      <line className="arch-line" x1={pos[1].x + boxW / 2} y1={236} x2={pos[1].x + boxW / 2} y2={248} markerEnd="url(#arch-arrow-n)" />
      {LOCAL.map((s, i) => (
        <Box key={s.title} x={pos[i].x} y={pos[i].y} w={boxW} h={boxH} title={s.title} lines={s.lines} />
      ))}

      <rect className="arch-boundary" x={4} y={448} width={352} height={248} rx={14} />
      <text className="arch-boundary-label" x={20} y={472}>
        [ CLOUDFLARE ]
      </text>
      <path className="arch-line" d="M292 180 H340 V520 H292" markerEnd="url(#arch-arrow-n)" />
      <Box x={70} y={488} w={220} h={64} title="Worker" lines={["sign-in check · usage ledger"]} accent />
      <line className="arch-line" x1={180} y1={554} x2={180} y2={602} markerEnd="url(#arch-arrow-n)" />
      <Box x={70} y={604} w={220} h={64} title="Workers AI" lines={["Gemma · GLM · Granite"]} />
    </svg>
  );
}

export function ArchitectureDiagram() {
  return (
    <figure className="arch-figure">
      <Wide />
      <Narrow />
    </figure>
  );
}
