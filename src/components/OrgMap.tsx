import { LngLatBounds, Map as LiveMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { colourOf } from '../friends.tsx';
import type { Member, Org } from '../lib/org.ts';
import { ago, distance, inWords, isOver } from '../lib/place.ts';
import type { Person } from '../lib/place.ts';
import { Avatar } from './Face.tsx';

setWorkerUrl(workerUrl);

// Free maps without a key, made from OpenStreetMap. They are drawn on the device, so they
// can have Nava's colours.
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const COLOURS: [RegExp, string][] = [
  [/^background|^road_(area_)?pier/, '#fff6d6'],
  [/^park|wood/, '#c9ecc4'],
  [/^water$|^waterway$/, '#a9cbff'],
  [/residential/, '#fdeebb'],
  [/^building/, '#f8dc92'],
  [/casing/, '#e5b93a'],
  [/^highway_(minor|path)|_inner$/, '#ffffff'],
  [/subtle/, '#f3d679'],
];
const LETTERS = '#1b2150';
const TIMES = [
  [15, '15 minutes'],
  [60, '1 hour'],
  [480, '8 hours'],
] as const;
const CLOSEST = 16;

function inOurColours(style: StyleSpecification): StyleSpecification {
  // Without the signs with road numbers, which is one thing less to look past.
  const layers = style.layers.filter(({ id }) => !id.includes('shield')).map((layer) => {
    const colour = COLOURS.find(([name]) => name.test(layer.id))?.[1];
    if (layer.type === 'symbol') return { ...layer, paint: { ...layer.paint, 'text-color': LETTERS } };
    if (!colour) return layer;
    if (layer.type === 'background') return { ...layer, paint: { 'background-color': colour } };
    if (layer.type === 'line') return { ...layer, paint: { ...layer.paint, 'line-color': colour } };
    if (layer.type === 'fill') {
      const paint = { ...layer.paint, 'fill-color': colour };
      delete paint['fill-outline-color'];
      return { ...layer, paint };
    }
    return layer;
  });
  return { ...style, layers };
}

const hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

interface PinProps {
  map: LiveMap;
  person: Person;
  name: string;
  isOld: boolean;
}

/** A face on the map. */
function Pin({ map, person, name, isOld }: PinProps) {
  const [place] = useState(() => document.createElement('div'));
  const marker = useRef<Marker | null>(null);
  const { lng, lat } = person;
  useEffect(() => {
    marker.current ??= new Marker({ element: place, anchor: 'bottom' });
    marker.current.setLngLat([lng, lat]).addTo(map);
  }, [map, place, lng, lat]);
  useEffect(
    () => () => {
      marker.current?.remove();
      marker.current = null;
    },
    [map],
  );
  return createPortal(
    <div className="pin-face" data-colour={colourOf(person.id)} data-old={isOld}>
      <b>{name}</b>
      <Avatar id={person.id} />
    </div>,
    place,
  );
}

interface OrgMapProps {
  org: Org;
  members: Member[];
  me: Member;
}

/** Where everyone is who wants to be seen. */
export default function OrgMap({ org, members, me }: OrgMapProps) {
  const sharing = useSyncExternalStore(org.sharing.subscribe, org.sharing.state, org.sharing.state);
  const [seen, setSeen] = useState<Person[] | null>(null);
  const [problem, setProblem] = useState('');
  const [map, setMap] = useState<LiveMap | null>(null);
  const [noMap, setNoMap] = useState(false);
  const [now, setNow] = useState(Date.now);
  const box = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      org.watchPlaces((people) => {
        setSeen(people);
        setNow(Date.now());
        setProblem('');
      }, setProblem),
    [org],
  );
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let made: LiveMap | undefined;
    const stop = new AbortController();
    fetch(STYLE, { signal: stop.signal })
      .then((answer) => {
        if (!answer.ok) throw new Error(`The map answered ${answer.status}`);
        return answer.json();
      })
      .then((style: StyleSpecification) => {
        if (stop.signal.aborted) return;
        made = new LiveMap({
          container: box.current!,
          style: inOurColours(style),
          center: [10, 20],
          zoom: 0.8,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          attributionControl: { compact: false },
        });
        made.touchZoomRotate.disableRotation();
        made.addControl(new NavigationControl({ showCompass: false }), 'top-right');
        setMap(made);
      })
      .catch((error) => {
        if (stop.signal.aborted) return;
        console.error(error);
        setNoMap(true);
      });
    return () => {
      stop.abort();
      setMap(null);
      made?.remove();
    };
  }, []);

  // Your own place comes from this device, without the way around.
  const { here, until } = sharing;
  const names = new Map(members.map(({ id, name }) => [id, name]));
  const people = (seen ?? [])
    .filter((person) => person.id !== me.id && names.has(person.id) && !isOver(person, now))
    .sort((a, b) => names.get(a.id)!.localeCompare(names.get(b.id)!));
  if (here && until) people.unshift({ ...here, id: me.id });

  const showAll = useCallback((map: LiveMap, people: Person[], animate = true) => {
    const bounds = new LngLatBounds();
    for (const { lng, lat } of people) bounds.extend([lng, lat]);
    // More room at the top, because that is where the faces are.
    map.fitBounds(bounds, { padding: { top: 84, bottom: 36, left: 50, right: 50 }, maxZoom: CLOSEST, animate });
  }, []);

  // The first time there is somebody to see, go there. After that the map is yours to move.
  const wasShown = useRef<LiveMap | null>(null);
  const ids = people.length;
  useEffect(() => {
    if (!map || !seen || !ids || wasShown.current === map) return;
    wasShown.current = map;
    showAll(map, people, false);
  });
  // And when you share, to you as well.
  const isHere = !!here;
  const wasHere = useRef(isHere);
  useEffect(() => {
    if (map && isHere && !wasHere.current) showAll(map, people);
    wasHere.current = isHere;
  });

  return (
    <div className="map-in">
      {until ? (
        <div className="sharing" data-on="true">
          <p role="status">
            {here
              ? `Everyone here can see where you are until ${hour.format(until)}. If you close Nava, they see your last place for up to an hour.`
              : 'Finding out where you are. Your browser may ask you if that’s OK.'}
          </p>
          <button type="button" className="chip" onClick={() => void org.sharing.stop()}>
            {here ? 'Stop sharing' : 'Cancel'}
          </button>
        </div>
      ) : (
        <div className="sharing">
          <p>
            Nobody can see where you are. If you share it, everyone with this organization’s code can.
          </p>
          <div className="row" role="group" aria-label="Share where I am">
            <span>Share for</span>
            {TIMES.map(([minutes, words]) => (
              <button key={minutes} type="button" className="chip" onClick={() => org.sharing.start(minutes)}>
                {words}
              </button>
            ))}
          </div>
        </div>
      )}
      <p role="alert">{sharing.problem || problem}</p>

      <div className="map">
        <div ref={box} />
        {noMap && <p>The map didn’t load. Check your connection and open this page again.</p>}
        {map && people.length > 0 && (
          <button type="button" className="chip" onClick={() => showAll(map, people)}>
            Show everyone
          </button>
        )}
        {map &&
          people.map((person) => (
            <Pin
              key={person.id}
              map={map}
              person={person}
              name={person.id === me.id ? 'You' : names.get(person.id)!}
              isOld={ago(person.at, now) !== 'now'}
            />
          ))}
      </div>

      {people.length === 0 ? (
        <p className="soft">{seen || problem ? 'Nobody is on the map right now.' : 'Looking…'}</p>
      ) : (
        <ul className="where">
          {people.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                disabled={!map}
                onClick={() => {
                  map!.flyTo({ center: [person.lng, person.lat], zoom: Math.max(map!.getZoom(), 15) });
                  box.current!.scrollIntoView({ block: 'center' });
                }}
              >
                <Avatar id={person.id} />
                <b>{person.id === me.id ? 'You' : names.get(person.id)}</b>
                <span>
                  {[
                    person.id === me.id ? 'here now' : `seen ${ago(person.at, now)}`,
                    here && person.id !== me.id && `${inWords(distance(here, person))} from you`,
                    person.accuracy > 100 && `can be ${inWords(person.accuracy)} off`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
