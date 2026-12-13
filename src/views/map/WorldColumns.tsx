import { EventLink } from '../../components/EventLink';
import type { HistoryEvent } from '../../history';
import { MILES_PEAK_YEAR, milesIn, RAILS } from '../../railroads';
import { PLANES, type shipArrivals } from '../../crossings';

interface Props {
  year: number;
  showRails: boolean;
  showCross: boolean;
  arrivals: ReturnType<typeof shipArrivals>;
  worldNew: HistoryEvent[];
  worldOngoing: HistoryEvent[];
  openEv: Set<string>;
  toggleEv: (name: string) => void;
}

/** The three "In the world" columns under the map: transportation, this year's headlines, and what was still going on. */
export function WorldColumns({ year, showRails, showCross, arrivals, worldNew, worldOngoing, openEv, toggleEv }: Props) {
  return (
  <div className="mv-world-cols">
    <div className="mv-wcol">
        <div className="mv-transport">
          <h4>Transportation</h4>
          <p className="mv-modes" aria-label="Ways to travel in this year">
            <span title="Boats">{'\u26F5'}</span>
            {year >= 1830 && <span title="Trains, from 1830 in the United States">{'\u{1F682}'}</span>}
            {year >= 1769 && year < 1886 && <span title="Cugnot's steam-powered road vehicle, France, 1769: the first self-propelled road vehicle, built to haul army artillery">{'\u{1F69A}'}</span>}
            {year >= 1886 && <span title="Cars, from Karl Benz's patent in 1886 (Ford's Model T, 1908, put them on ordinary roads)">{'\u{1F697}'}</span>}
            {year >= 1904 && <span title="New York subway, from 27 October 1904">{'\u{1F687}'}</span>}
            {year >= 1903 && <span title="Aeroplanes, from the Wright brothers' first flight in 1903">{'\u2708\uFE0F'}</span>}
            {year >= 1932 && <span title="Amelia Earhart flies solo across the Atlantic, May 1932">{'\u{1F469}\u200D\u2708\uFE0F'}</span>}
            {year >= 1939 && <span title="Commercial passenger flights across the Atlantic: Pan Am, from 28 June 1939">{'\u{1F6EB}'}</span>}
          </p>
        </div>
        {(showRails || showCross) && (
          <div className="mv-transport">
            {showRails && (
              <>
                {milesIn(year) === undefined ? (
                  <p className="muted">No railroad yet in the United States.</p>
                ) : (
                  <p className="mv-miles" title="Approximate: figures from several sources, joined between census years. The 1916 peak is exact.">
                    <b>{year >= MILES_PEAK_YEAR ? `${milesIn(year)!.toLocaleString('en-US')} miles at the 1916 peak` : `about ${milesIn(year)!.toLocaleString('en-US')} miles`}</b> of railroad in the United States
                  </p>
                )}
                {RAILS.filter((r) => r.year === year).map((r) => (
                  <p key={r.name} className="mv-rail-note">
                    <b>{r.name}.</b> {r.note}
                  </p>
                ))}
              </>
            )}
            {showCross &&
              [...arrivals, ...PLANES]
                .filter((c) => c.year === year)
                .map((c) => (
                  <p key={c.id} className="mv-rail-note">
                    {c.kind === 'ship' ? (
                      <>
                        <b>{c.who}</b>, from {c.fromName}. {c.note}
                      </>
                    ) : (
                      <>
                        <b>{c.who}</b> flies from {c.fromName}. {c.note}
                      </>
                    )}
                  </p>
                ))}
          </div>
        )}
    </div>
    <div className="mv-wcol">
      <h4>Headlines</h4>
      {worldNew.length === 0 ? (
        <p className="muted">Nothing new this year.</p>
      ) : (
        <ul>
          {worldNew.map((e) => (
            <li key={e.name}>
              {e.long ?? e.name}
              <EventLink e={e} />
            </li>
          ))}
        </ul>
      )}
    </div>
    <div className="mv-wcol">
      <h4>Still going on</h4>
      {worldOngoing.length === 0 ? (
        <p className="muted">Nothing else listed.</p>
      ) : (
        <>
          <div className="mv-going-list">
            {worldOngoing.map((e) => (
              <button key={e.name} className={`chip${openEv.has(e.name) ? ' on' : ''}`} onClick={() => toggleEv(e.name)}>
                {e.name}
                <small> {e.start}{'\u2013'}{e.end}</small>
              </button>
            ))}
          </div>
          {worldOngoing.filter((e) => openEv.has(e.name)).map((e) => (
            <p key={e.name} className="mv-going-open">
              {e.long ?? e.name}
              <EventLink e={e} />
            </p>
          ))}
        </>
      )}
    </div>
  </div>
  );
}
