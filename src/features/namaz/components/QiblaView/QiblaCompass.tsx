import { compassPoint } from '../../utils/qiblaDirection';

const cardinals = [0, 90, 180, 270];
const ticks = Array.from({ length: 24 }, (_, i) => 15 * i);

export default function QiblaCompass({ bearing, labels }: { bearing: number; labels: readonly string[] }) {
  const tip = compassPoint(bearing, 83);
  const left = compassPoint(bearing - 5, 72);
  const right = compassPoint(bearing + 5, 72);

  return (
    <svg className="qp-dial" viewBox="-132 -132 264 264" aria-hidden="true" focusable="false">
      <circle className="qp-dial-face" r="126" />
      <g className="qp-dial-rings">
        <circle r="113" />
        <circle r="74" />
        <circle r="40" />
      </g>
      {ticks.map(degrees => {
        const major = degrees % 90 === 0;
        const start = compassPoint(degrees, major ? 113 : 118);
        const end = compassPoint(degrees, 122);
        return (
          <line key={degrees} className={major ? 'qp-dial-major' : 'qp-dial-tick'}
            x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
        );
      })}
      {cardinals.map((degrees, index) => {
        const axis = compassPoint(degrees, 87);
        const label = compassPoint(degrees, 100);
        return (
          <g key={degrees}>
            <line className="qp-dial-axis" x1="0" y1="0" x2={axis.x} y2={axis.y} />
            <text className="qp-dial-label" x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central">
              {labels[index]}
            </text>
          </g>
        );
      })}
      <line className="qp-dial-ray" x1="0" y1="0" x2={tip.x} y2={tip.y} />
      <path className="qp-dial-tip" d={`M ${tip.x} ${tip.y} L ${left.x} ${left.y} L ${right.x} ${right.y} Z`} />
      <circle className="qp-dial-tip" r="4" />
    </svg>
  );
}
