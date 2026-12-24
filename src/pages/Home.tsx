import { useEffect, useRef, useState } from 'react';
import { CodeForm } from '../components/CodeForm.tsx';
import { Avatar, Peek } from '../components/Face.tsx';
import { Gang } from '../components/Gang.tsx';
import { Top } from '../components/Shell.tsx';
import { colourOf } from '../friends.tsx';
import { newCode, pageOf, spoken } from '../lib/codes.ts';

const ROLLS = 9;

/** Eight big numbers that roll when you get to them, and again when you ask for it. */
function Numbers() {
  const [code, setCode] = useState('48271936');
  const [rolls, setRolls] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        setRolls(ROLLS);
      },
      { threshold: 0.6 },
    );
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (!rolls) return;
    const timer = setTimeout(() => {
      setCode(newCode());
      setRolls(rolls - 1);
    }, 75);
    return () => clearTimeout(timer);
  }, [rolls]);

  return (
    <section className="numbers">
      <h2>A number, not an account.</h2>
      <div ref={box} className="digits" role="img" aria-label={`For example ${spoken(code)}`}>
        {[...code].map((digit, i) => (
          <span key={i} data-rolling={rolls > 0}>
            {digit}
          </span>
        ))}
      </div>
      <div className="numbers-say">
        <p>
          Eight numbers for all your notes, and eight for each group. Type them on any phone or computer, or
          scan the square, and everything is there.
        </p>
        <button type="button" className="btn" onClick={() => setRolls(ROLLS)}>
          Roll again
        </button>
      </div>
    </section>
  );
}

/** Only for trying it out here. In an organization the face comes from the code and the name together. */
function idOf(name: string) {
  let id = '';
  for (let part = 0; part < 2; part++) {
    let hash = 0x811c9dc5 + part * 7919;
    for (const letter of name.trim().toLowerCase())
      hash = Math.imul(hash ^ letter.codePointAt(0)!, 0x01000193);
    id += ((hash ^ (hash >>> 15)) >>> 0).toString(16).padStart(8, '0');
  }
  return id;
}

function Faces() {
  const [name, setName] = useState('');
  const you = name.trim() || 'You';
  const lines = [
    ['Nina', 'Who’s in for Saturday?'],
    ['Omar', 'Me! I’ll bring snacks'],
    [you, 'I’m in too'],
  ];
  return (
    <section className="faces">
      <div>
        <h2>See who wrote what.</h2>
        <p>
          In an organization everybody writes on the same page, live. Each line shows the name and the face of
          the person who wrote it.
        </p>
        <label htmlFor="try-name">Try it. What’s your name?</label>
        <input
          id="try-name"
          value={name}
          maxLength={14}
          placeholder="Your name"
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
        <p className="small">You get a different face in every organization.</p>
      </div>
      <ul>
        {lines.map(([who, text], i) => (
          <li key={i}>
            <Avatar id={idOf(who)} />
            <b data-colour={colourOf(idOf(who))}>{who}</b>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const FACTS = [
  ['Make it look right.', 'Titles, bold, colours, lists to tick off and tables. In your own notes and in shared ones.'],
  ['Pin what matters.', 'It stays at the top. In an organization, at the top for everyone.'],
  ['No internet? Keep writing.', 'It’s safe on your device, and goes out when you’re back online.'],
  ['New phone, still you.', 'The same name and your PIN bring you back to your organization.'],
  ['Free.', 'No email, no password, nothing to install.'],
];

export function Home() {
  return (
    <div className="front">
      <Top />
      <main>
        <section className="hero">
          <div className="front-say">
            <h1>
              Your notes. <br />
              Or the whole gang’s.
            </h1>
            <p>Keep notes just for yourself, or write on one page together. No accounts, just a number.</p>
            <div>
              <a href={pageOf('note')}>Write my own</a>
              <a href={pageOf('org')}>Write together</a>
            </div>
          </div>
          <Gang />
        </section>

        <section className="ways">
          <h2>Just you, or all of you.</h2>
          <div>
            <Peek only="Ben" />
            <article>
              <h3>My notes</h3>
              <p>
                Your own notes, on your own device. Get one number, and they are all on your other devices too.
              </p>
              <a className="btn" href={pageOf('note')}>
                Write a note
              </a>
            </article>
          </div>
          <div>
            <Peek />
            <article>
              <h3>Organization</h3>
              <p>
                One number for the whole group. Everyone who joins sees all the notes, and adds their own.
              </p>
              <a className="btn" href={pageOf('org')}>
                Join or start one
              </a>
            </article>
          </div>
        </section>

        <Numbers />
        <Faces />

        <section className="facts-page">
          <h2>Small things we thought of.</h2>
          <dl>
            {FACTS.map(([title, text]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="last">
          <div>
            <h2>Go on, write something.</h2>
            <a className="btn" href={pageOf('note')}>
              Write a note
            </a>
            <CodeForm label="Got a code? It opens the right place." />
          </div>
          <Peek />
        </section>
      </main>
    </div>
  );
}
