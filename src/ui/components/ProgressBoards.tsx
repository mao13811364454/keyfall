import { SPEED_CORE_CODES, type CheckInCell, type HeatmapLevel } from '../../contracts';
import { copy } from '../copy';
export interface BoardsProps {
  heatmap: Readonly<Record<string, HeatmapLevel>>;
  checkIns: readonly CheckInCell[];
}
const rows = [SPEED_CORE_CODES.slice(0, 10), SPEED_CORE_CODES.slice(10, 19), SPEED_CORE_CODES.slice(19)];
export function HeatmapBoard({ heatmap }: Pick<BoardsProps, 'heatmap'>) {
  return (
    <section className="kf-board">
      <h3>{copy.heat}</h3>
      {rows.map((row) => (
        <div className="kf-heat-row" key={row[0]}>
          {row.map((code) => {
            const level = heatmap[code] ?? 'unseen';
            const label = code.slice(-1) + '：' + copy.heatLevels[level];
            return (
              <span key={code} data-level={level} role="img" aria-label={label} title={label}>
                {code.slice(-1)}
              </span>
            );
          })}
        </div>
      ))}
      <div className="kf-heat-legend">
        {(Object.keys(copy.heatLevels) as HeatmapLevel[]).map((level) => (
          <span key={level}>
            <i data-level={level} />
            {copy.heatLevels[level]}
          </span>
        ))}
      </div>
    </section>
  );
}
export function CheckInStrip({ checkIns }: Pick<BoardsProps, 'checkIns'>) {
  return (
    <section className="kf-checkins">
      <h3>{copy.days}</h3>
      <div>
        {checkIns.map((cell) => (
          <i
            key={cell.date}
            role="img"
            data-done={cell.done}
            data-today={cell.isToday}
            aria-label={copy.date(cell.date, cell.done)}
            title={copy.date(cell.date, cell.done)}
          />
        ))}
      </div>
      <p>{copy.checkIns(checkIns.filter((c) => c.done).length)}</p>
    </section>
  );
}
