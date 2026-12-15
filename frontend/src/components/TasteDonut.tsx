/**
 * Share of each taste, drawn as a donut in shades of the brand yellow with a legend that names every slice.
 * One hue keeps the chart in the page's palette, so the shade carries magnitude: the largest share is darkest
 * and comes first, clockwise from the top. Order follows the saved weights, so a slice only grows or shrinks
 * in place while a slider is dragged; the ring re-sorts once the change is saved. Custom tastes fold into a
 * neutral “其他”, always last.
 */
// One hue (--brand #ffd43b), evenly spaced in OKLab lightness; neighbours differ by ΔE ≥ 8.
const SHADES = ['#7e6605', '#9a7d08', '#b79401', '#d4ad04', '#f1c624', '#ffe38b'];
const OTHER = '其他';
const OTHER_SHADE = '#c9c9d0';

const SIZE = 136;
const STROKE = 22;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 2;

/** weight sizes the slice (it follows the slider live); saved decides its place and shade. */
export type TasteShare = { name: string; weight: number; saved: number };
type Slice = { name: string; weight: number; color: string };

function percent(part: number, total: number) {
  return Math.round((part / total) * 100);
}

export function TasteDonut({ tastes, presets }: { tastes: TasteShare[]; presets: readonly string[] }) {
  const listed = tastes.filter((taste) => presets.includes(taste.name));
  // Array.prototype.sort is stable, so equal saved weights keep the preset order.
  const ranked = [...listed].sort((a, b) => b.saved - a.saved);
  const slices: Slice[] = ranked.map((taste, index) => ({ name: taste.name, weight: taste.weight,
    color: SHADES[Math.min(index, SHADES.length - 1)]! }));
  const other = tastes.filter((taste) => !presets.includes(taste.name)).reduce((sum, taste) => sum + taste.weight, 0);
  if (other > 0) slices.push({ name: OTHER, weight: other, color: OTHER_SHADE });

  const visible = slices.filter((slice) => slice.weight > 0);
  const total = visible.reduce((sum, slice) => sum + slice.weight, 0);
  const top = visible.reduce<Slice | null>((best, slice) => !best || slice.weight > best.weight ? slice : best, null);
  const balanced = visible.length > 1 && visible.every((slice) => slice.weight === visible[0]!.weight);
  const summary = total === 0
    ? '所有口味都调到了最低'
    : visible.map((slice) => `${slice.name} ${percent(slice.weight, total)}%`).join('，');

  let offset = 0;
  const arcs = visible.map((slice) => {
    const length = (slice.weight / total) * CIRCUMFERENCE;
    const arc = { ...slice, length, offset };
    offset += length;
    return arc;
  });

  return (
    <div className="taste-donut">
      <figure className="taste-donut-figure">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`口味偏好分布：${summary}`}>
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
            <circle className="taste-donut-track" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} strokeWidth={STROKE} fill="none" />
            {arcs.map((arc) => {
              // A 2px surface gap separates neighbouring slices; a lone slice needs none.
              const drawn = Math.max(arc.length - (arcs.length > 1 ? GAP : 0), 0.5);
              return (
                <circle
                  key={arc.name}
                  className="taste-donut-slice"
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={STROKE}
                  strokeDasharray={`${drawn} ${CIRCUMFERENCE - drawn}`}
                  strokeDashoffset={-arc.offset}
                >
                  <title>{`${arc.name} ${percent(arc.weight, total)}%`}</title>
                </circle>
              );
            })}
          </g>
        </svg>
        <figcaption className="taste-donut-center" aria-hidden="true">
          {total === 0 ? <span>都调低了</span>
            : balanced ? <><span>口味</span><b>均衡</b></>
              : <><span>{top!.name}</span><b>{percent(top!.weight, total)}%</b></>}
        </figcaption>
      </figure>
      <ul className="taste-legend" aria-label="各口味占比">
        {slices.map((slice) => (
          <li key={slice.name} data-empty={slice.weight === 0 || undefined}>
            <span className="taste-swatch" style={{ background: slice.color }} aria-hidden="true" />
            <span className="taste-legend-name">{slice.name}</span>
            <span className="taste-legend-value">{total === 0 ? 0 : percent(slice.weight, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
