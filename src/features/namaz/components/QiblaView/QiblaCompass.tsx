import { compassPoint } from '../../utils/qiblaDirection';

const cardinals = [0, 90, 180, 270];
const ticks = Array.from({ length: 72 }, (_, i) => 5 * i);

/**
 * With a heading, the dial turns so that its north stays on real north and the marker stays on the Qibla,
 * while the fixed pointer shows where the phone faces. Without one, it is a north-up diagram.
 */
export default function QiblaCompass({ bearing, labels, heading = null, facing = false }: {
  bearing: number;
  labels: readonly string[];
  heading?: number | null;
  facing?: boolean;
}) {
  const tip = compassPoint(bearing, 83);
  const kaaba = compassPoint(bearing, 94);
  const turn = heading ?? 0;
  const upright = { transform: `rotate(${turn}deg)` };

  return (
    <svg className="qp-dial" viewBox="-140 -140 280 280" aria-hidden="true" focusable="false"
      data-live={heading !== null || undefined} data-facing={facing || undefined}>
      <circle className="qp-dial-glow" r="130" />
      <g className="qp-dial-rose" style={{ transform: `rotate(${-turn}deg)` }}>
        <circle className="qp-dial-face" r="126" />
        <circle className="qp-dial-ring" r="66" />
        {ticks.map(degrees => {
          const major = degrees % 30 === 0;
          const start = compassPoint(degrees, major ? 114 : 118);
          const end = compassPoint(degrees, 122);
          return (
            <line key={degrees} className={major ? 'qp-dial-major' : 'qp-dial-tick'}
              x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
          );
        })}
        {cardinals.map((degrees, index) => {
          const label = compassPoint(degrees, 100);
          return (
            <g key={degrees} className="qp-dial-upright" style={upright} data-north={degrees === 0 || undefined}>
              <text className="qp-dial-label" x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central">
                {labels[index]}
              </text>
            </g>
          );
        })}
        <line className="qp-dial-ray" x1="0" y1="0" x2={tip.x} y2={tip.y} />
        <g transform={`translate(${kaaba.x} ${kaaba.y})`}>
          <g className="qp-dial-kaaba" style={upright}>
            <circle r="19" />
            <rect x="-9" y="-9" width="18" height="18" rx="2" />
            <path d="M -9 -3.5 H 9" />
          </g>
        </g>
      </g>
      <circle className="qp-dial-hub" r="5" />
      {heading !== null && <path className="qp-dial-pointer" d="M 0 -139 L 9 -122 L -9 -122 Z" />}
    </svg>
  );
}
